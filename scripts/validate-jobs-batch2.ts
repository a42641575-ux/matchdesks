import fs from 'node:fs';
import { isIP } from 'node:net';
import { TextDecoder } from 'node:util';
import { parse } from 'csv-parse/sync';

const HEADERS = [
  'title',
  'companyName',
  'companyWebsite',
  'description',
  'category',
  'employmentType',
  'workArrangement',
  'city',
  'province',
  'salaryMin',
  'salaryMax',
  'salaryPeriod',
  'applyUrl',
  'applyEmail',
  'sourceUrl',
] as const;

type Header = (typeof HEADERS)[number];
type CsvRow = Record<Header, string>;

const MIN_ROWS = 2_000;
const MIN_COMPANIES = 800;
const MIN_DOMAINS = 800;
const MAX_POSTINGS_PER_EMPLOYER = 3;
const MAX_SAMPLES = 24;

const VALID_CATEGORIES: ReadonlySet<string> = new Set([
  'technology',
  'healthcare',
  'skilled-trades',
  'sales',
  'customer-service',
  'finance-accounting',
  'marketing',
  'administrative',
  'hospitality-food-service',
  'education',
  'warehouse-logistics',
  'engineering',
]);
const VALID_EMPLOYMENT_TYPES: ReadonlySet<string> = new Set([
  'FULL_TIME',
  'PART_TIME',
  'CONTRACT',
  'INTERNSHIP',
]);
const VALID_WORK_ARRANGEMENTS: ReadonlySet<string> = new Set(['ONSITE', 'HYBRID', 'REMOTE']);
const VALID_PROVINCES: ReadonlySet<string> = new Set([
  'AB', 'BC', 'MB', 'NB', 'NL', 'NS', 'NT', 'NU', 'ON', 'PE', 'QC', 'SK', 'YT',
]);
const VALID_SALARY_PERIODS: ReadonlySet<string> = new Set(['HOURLY', 'MONTHLY', 'YEARLY']);

const BANNED_HOSTS = [
  'indeed.com',
  'jobbank.gc.ca',
  'glassdoor.com',
  'monster.ca',
  'workopolis.com',
  'ziprecruiter.com',
];
const PLACEHOLDER_DOMAIN_TOKENS = new Set([
  'example',
  'test',
  'demo',
  'sample',
  'placeholder',
  'fake',
  'dummy',
]);
const PLACEHOLDER_NAME = /\b(?:example|test|demo|sample|placeholder|fake|dummy)(?:\s+(?:company|employer|business|inc\.?|ltd\.?))?\b/i;
const PLACEHOLDER_DESCRIPTION = /\b(?:lorem ipsum|see (?:the )?website|description (?:to come|unavailable)|to be determined|tbd)\b/i;
const DECIMAL_NUMBER = /^(?:0|[1-9]\d*)(?:\.\d+)?$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const HTML_TAG = /<\s*\/?\s*[a-z][^>]*>/i;
const HTML_ENTITY = /&(?:nbsp|amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);/i;

interface ViolationSample {
  code: string;
  message: string;
  record?: number;
}

const violationCounts = new Map<string, number>();
const violationSamples: ViolationSample[] = [];

function addViolation(code: string, message: string, record?: number, occurrences = 1): void {
  violationCounts.set(code, (violationCounts.get(code) ?? 0) + occurrences);
  if (violationSamples.length < MAX_SAMPLES) violationSamples.push({ code, message, record });
}

function hostMatches(host: string, blocked: string): boolean {
  return host === blocked || host.endsWith(`.${blocked}`);
}

function isPlaceholderHost(host: string): boolean {
  const unbracketedHost = host.replace(/^\[|\]$/g, '');
  if (
    host === 'localhost'
    || host === '0.0.0.0'
    || host === '127.0.0.1'
    || isIP(unbracketedHost) !== 0
    || !host.includes('.')
    || host.endsWith('.local')
    || host.endsWith('.invalid')
    || host.endsWith('.example')
    || host.endsWith('.test')
  ) {
    return true;
  }

  return host
    .split('.')
    .flatMap((label) => label.split(/[-_]/))
    .some((token) => PLACEHOLDER_DOMAIN_TOKENS.has(token));
}

function parseHttpsUrl(value: string, field: Header, record: number): URL | null {
  if (value !== value.trim()) {
    addViolation('url_whitespace', `${field} has leading or trailing whitespace`, record);
    return null;
  }

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    addViolation('url_invalid', `${field} is not a valid URL`, record);
    return null;
  }

  if (url.protocol !== 'https:') {
    addViolation('url_not_https', `${field} must use HTTPS`, record);
  }
  if (!url.hostname || url.username || url.password) {
    addViolation('url_invalid_authority', `${field} has an invalid host or credentials`, record);
  }

  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (BANNED_HOSTS.some((blocked) => hostMatches(host, blocked))) {
    addViolation('url_banned_domain', `${field} uses banned domain ${host}`, record);
  }
  if (hostMatches(host, 'linkedin.com') && /^\/jobs(?:\/|$)/i.test(url.pathname)) {
    addViolation('url_banned_linkedin_jobs', `${field} points to LinkedIn Jobs`, record);
  }
  if (isPlaceholderHost(host)) {
    addViolation('url_placeholder_domain', `${field} uses placeholder domain ${host}`, record);
  }

  return url;
}

function normalizedCompanyName(value: string): string {
  return value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('en-CA');
}

function normalizedWebsiteDomain(url: URL): string {
  return url.hostname.toLowerCase().replace(/\.$/, '').replace(/^www\./, '');
}

function canonicalSourceUrl(url: URL): string {
  const canonical = new URL(url.toString());
  canonical.hash = '';
  for (const key of [...canonical.searchParams.keys()]) {
    if (/^(?:utm_.+|fbclid|gclid|gh_src|lever-source|ref|referrer|tracking)$/i.test(key)) {
      canonical.searchParams.delete(key);
    }
  }
  canonical.searchParams.sort();
  if (canonical.pathname !== '/') canonical.pathname = canonical.pathname.replace(/\/+$/, '');
  return canonical.toString().replace(/\?$/, '');
}

function plainTextWordCount(value: string): number {
  return value.match(/[A-Za-zÀ-ž0-9]+(?:['’.-][A-Za-zÀ-ž0-9]+)*/g)?.length ?? 0;
}

function parseSalary(value: string, field: 'salaryMin' | 'salaryMax', record: number): number | null {
  if (!value) return null;
  if (!DECIMAL_NUMBER.test(value)) {
    addViolation('salary_not_numeric', `${field} must contain a plain non-negative number`, record);
    return null;
  }

  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    addViolation('salary_not_positive', `${field} must be greater than zero`, record);
    return null;
  }
  return parsed;
}

function toRow(record: string[]): CsvRow {
  return Object.fromEntries(HEADERS.map((header, index) => [header, record[index] ?? ''])) as CsvRow;
}

function validateRow(
  row: CsvRow,
  record: number,
  companyCounts: Map<string, number>,
  domainCounts: Map<string, number>,
  sourceCounts: Map<string, number>,
): void {
  const required: Header[] = [
    'title', 'companyName', 'companyWebsite', 'description', 'category', 'employmentType',
    'workArrangement', 'city', 'province', 'sourceUrl',
  ];
  for (const field of required) {
    if (!row[field].trim()) addViolation('required_field', `${field} is required`, record);
  }

  if (row.title.trim().length > 120) addViolation('title_too_long', 'title exceeds 120 characters', record);
  if (row.companyName.trim().length > 120) {
    addViolation('company_name_too_long', 'companyName exceeds 120 characters', record);
  }
  if (PLACEHOLDER_NAME.test(row.companyName)) {
    addViolation('company_placeholder', 'companyName appears to be placeholder data', record);
  }
  if (PLACEHOLDER_NAME.test(row.city)) {
    addViolation('city_placeholder', 'city appears to be placeholder data', record);
  }

  const companyKey = normalizedCompanyName(row.companyName);
  if (companyKey) companyCounts.set(companyKey, (companyCounts.get(companyKey) ?? 0) + 1);

  if (HTML_TAG.test(row.description) || HTML_ENTITY.test(row.description)) {
    addViolation('description_not_plain_text', 'description contains HTML markup or entities', record);
  }
  if (/[^\t\n\r\x20-\uFFFF]/.test(row.description)) {
    addViolation('description_control_character', 'description contains a control character', record);
  }
  const words = plainTextWordCount(row.description);
  if (words < 100) {
    addViolation('description_too_short', `description has ${words} words; minimum is 100`, record);
  }
  if (PLACEHOLDER_DESCRIPTION.test(row.description)) {
    addViolation('description_placeholder', 'description contains placeholder text', record);
  }

  if (!VALID_CATEGORIES.has(row.category)) {
    addViolation('category_invalid', `invalid category "${row.category}"`, record);
  }
  if (!VALID_EMPLOYMENT_TYPES.has(row.employmentType)) {
    addViolation('employment_type_invalid', `invalid employmentType "${row.employmentType}"`, record);
  }
  if (!VALID_WORK_ARRANGEMENTS.has(row.workArrangement)) {
    addViolation('work_arrangement_invalid', `invalid workArrangement "${row.workArrangement}"`, record);
  }
  if (!VALID_PROVINCES.has(row.province)) {
    addViolation('province_invalid', `invalid province "${row.province}"`, record);
  }

  const companyWebsite = row.companyWebsite
    ? parseHttpsUrl(row.companyWebsite, 'companyWebsite', record)
    : null;
  if (companyWebsite) {
    const domain = normalizedWebsiteDomain(companyWebsite);
    domainCounts.set(domain, (domainCounts.get(domain) ?? 0) + 1);
  }

  const hasApplyUrl = Boolean(row.applyUrl.trim());
  const hasApplyEmail = Boolean(row.applyEmail.trim());
  if (!hasApplyUrl && !hasApplyEmail) {
    addViolation('apply_method_missing', 'either applyUrl or applyEmail is required', record);
  }
  if (hasApplyUrl && hasApplyEmail) {
    addViolation('apply_method_conflict', 'applyEmail must be blank when applyUrl is present', record);
  }
  if (hasApplyUrl) parseHttpsUrl(row.applyUrl, 'applyUrl', record);
  if (hasApplyEmail) {
    if (row.applyEmail !== row.applyEmail.trim() || !EMAIL.test(row.applyEmail)) {
      addViolation('apply_email_invalid', 'applyEmail is not a valid email address', record);
    } else {
      const emailHost = row.applyEmail.slice(row.applyEmail.lastIndexOf('@') + 1).toLowerCase();
      if (isPlaceholderHost(emailHost)) {
        addViolation('apply_email_placeholder_domain', `applyEmail uses placeholder domain ${emailHost}`, record);
      }
      if (BANNED_HOSTS.some((blocked) => hostMatches(emailHost, blocked))) {
        addViolation('apply_email_banned_domain', `applyEmail uses banned domain ${emailHost}`, record);
      }
    }
  }

  const sourceUrl = row.sourceUrl ? parseHttpsUrl(row.sourceUrl, 'sourceUrl', record) : null;
  if (sourceUrl) {
    const sourceKey = canonicalSourceUrl(sourceUrl);
    sourceCounts.set(sourceKey, (sourceCounts.get(sourceKey) ?? 0) + 1);
  }

  const salaryMin = parseSalary(row.salaryMin, 'salaryMin', record);
  const salaryMax = parseSalary(row.salaryMax, 'salaryMax', record);
  const hasSalaryMin = Boolean(row.salaryMin);
  const hasSalaryMax = Boolean(row.salaryMax);
  const hasSalaryPeriod = Boolean(row.salaryPeriod);

  if (hasSalaryMax && !hasSalaryMin) {
    addViolation('salary_max_without_min', 'salaryMax cannot be set without salaryMin', record);
  }
  if ((hasSalaryMin || hasSalaryMax) && !hasSalaryPeriod) {
    addViolation('salary_period_missing', 'salaryPeriod is required when salary is disclosed', record);
  }
  if (!hasSalaryMin && !hasSalaryMax && hasSalaryPeriod) {
    addViolation('salary_period_without_salary', 'salaryPeriod must be blank when salary is blank', record);
  }
  if (hasSalaryPeriod && !VALID_SALARY_PERIODS.has(row.salaryPeriod)) {
    addViolation('salary_period_invalid', `invalid salaryPeriod "${row.salaryPeriod}"`, record);
  }
  if (salaryMin !== null && salaryMax !== null && salaryMax < salaryMin) {
    addViolation('salary_range_inverted', 'salaryMax must be greater than or equal to salaryMin', record);
  }
}

function printSummary(rows: number, companies: number, domains: number, sources: number): void {
  const totalViolations = [...violationCounts.values()].reduce((sum, count) => sum + count, 0);
  const status = totalViolations === 0 ? 'PASS' : 'FAIL';
  console.log(`Preflight ${status}: rows=${rows} companies=${companies} domains=${domains} sources=${sources} violations=${totalViolations}`);

  if (totalViolations === 0) return;

  const counts = [...violationCounts.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([code, count]) => `${code}=${count}`)
    .join(' ');
  console.error(`Violation counts: ${counts}`);
  for (const sample of violationSamples) {
    const location = sample.record === undefined ? 'file' : `record ${sample.record}`;
    console.error(`- ${location} [${sample.code}] ${sample.message}`);
  }
  if (totalViolations > violationSamples.length) {
    console.error(`- ${totalViolations - violationSamples.length} additional violation(s) omitted`);
  }
}

function main(): void {
  const csvPath = process.argv[2];
  if (!csvPath) {
    console.error('Usage: npx tsx scripts/validate-jobs-batch2.ts /path/to/matchdesks-jobs-batch2-YYYYMMDD.csv');
    process.exitCode = 1;
    return;
  }

  let bytes: Buffer;
  try {
    bytes = fs.readFileSync(csvPath);
  } catch (error) {
    console.error(`Preflight FAIL: unable to read ${csvPath}: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
    return;
  }

  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    addViolation('utf8_bom', 'UTF-8 BOM is not allowed');
  }

  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    addViolation('utf8_invalid', 'file is not valid UTF-8');
    printSummary(0, 0, 0, 0);
    process.exitCode = 1;
    return;
  }

  let records: string[][];
  try {
    records = parse(text, {
      bom: false,
      relax_column_count: true,
      skip_empty_lines: true,
    });
  } catch (error) {
    addViolation('csv_parse_error', error instanceof Error ? error.message : String(error));
    printSummary(0, 0, 0, 0);
    process.exitCode = 1;
    return;
  }

  const header = records[0];
  if (!header) {
    addViolation('header_missing', 'CSV is empty; expected the 15-column header');
  } else if (header.length !== HEADERS.length || HEADERS.some((expected, index) => header[index] !== expected)) {
    addViolation(
      'header_mismatch',
      `expected exactly "${HEADERS.join(',')}"; received "${header.join(',')}"`,
    );
  }

  const dataRecords = records.slice(1);
  const companyCounts = new Map<string, number>();
  const domainCounts = new Map<string, number>();
  const sourceCounts = new Map<string, number>();

  for (const [index, fields] of dataRecords.entries()) {
    const record = index + 2;
    if (fields.length !== HEADERS.length) {
      addViolation(
        fields.length > HEADERS.length ? 'extra_columns' : 'missing_columns',
        `expected ${HEADERS.length} columns; received ${fields.length}`,
        record,
      );
    }
    validateRow(toRow(fields), record, companyCounts, domainCounts, sourceCounts);
  }

  if (dataRecords.length < MIN_ROWS) {
    addViolation('row_count_too_low', `requires at least ${MIN_ROWS} rows; received ${dataRecords.length}`);
  }
  if (companyCounts.size < MIN_COMPANIES) {
    addViolation('company_count_too_low', `requires at least ${MIN_COMPANIES} unique company names; received ${companyCounts.size}`);
  }
  if (domainCounts.size < MIN_DOMAINS) {
    addViolation('domain_count_too_low', `requires at least ${MIN_DOMAINS} unique company website domains; received ${domainCounts.size}`);
  }

  for (const [company, count] of companyCounts) {
    if (count > MAX_POSTINGS_PER_EMPLOYER) {
      addViolation(
        'company_posting_cap',
        `company "${company}" has ${count} postings; maximum is ${MAX_POSTINGS_PER_EMPLOYER}`,
        undefined,
        count - MAX_POSTINGS_PER_EMPLOYER,
      );
    }
  }
  for (const [domain, count] of domainCounts) {
    if (count > MAX_POSTINGS_PER_EMPLOYER) {
      addViolation(
        'domain_posting_cap',
        `company website domain ${domain} has ${count} postings; maximum is ${MAX_POSTINGS_PER_EMPLOYER}`,
        undefined,
        count - MAX_POSTINGS_PER_EMPLOYER,
      );
    }
  }
  for (const [source, count] of sourceCounts) {
    if (count > 1) {
      addViolation(
        'source_url_duplicate',
        `sourceUrl appears ${count} times after canonicalization: ${source}`,
        undefined,
        count - 1,
      );
    }
  }

  printSummary(dataRecords.length, companyCounts.size, domainCounts.size, sourceCounts.size);
  if (violationCounts.size > 0) process.exitCode = 1;
}

main();
