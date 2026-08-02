import fs from 'node:fs/promises';
import path from 'node:path';
import { isIP } from 'node:net';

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
type ExportValue = string | number;
type ExportRow = Record<Header, ExportValue>;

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
  'example', 'test', 'demo', 'sample', 'placeholder', 'fake', 'dummy',
]);
const HTML_TAG = /<\s*\/?\s*[a-z][^>]*>/i;
const HTML_ENTITY = /&(?:nbsp|amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PLAIN_DECIMAL = /^(?:0|[1-9]\d*)(?:\.\d+)?$/;
const PLACEHOLDER_NAME = /\b(?:example|test|demo|sample|placeholder|fake|dummy)(?:\s+(?:company|employer|business|inc\.?|ltd\.?))?\b/i;
const PLACEHOLDER_DESCRIPTION = /\b(?:lorem ipsum|see (?:the )?website|description (?:to come|unavailable)|to be determined|tbd)\b/i;
const MINIMUM_ROWS = 2_000;
const MINIMUM_COMPANIES = 800;
const MAX_POSTINGS_PER_EMPLOYER = 3;
const MAX_ERROR_SAMPLES = 30;

interface GateResult {
  rows: ExportRow[];
  companies: number;
  domains: number;
  sources: number;
}

function readPositiveInteger(name: string, fallback: number): number {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive integer; received ${process.env[name] ?? fallback}`);
  }
  return value;
}

function hostMatches(host: string, blocked: string): boolean {
  return host === blocked || host.endsWith(`.${blocked}`);
}

function isPlaceholderHost(host: string): boolean {
  const unbracketed = host.replace(/^\[|\]$/g, '');
  if (
    host === 'localhost'
    || host === '0.0.0.0'
    || host === '127.0.0.1'
    || isIP(unbracketed) !== 0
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

function parseRequiredHttpsUrl(value: string, field: Header, rowNumber: number): URL {
  if (value !== value.trim()) throw new Error(`row ${rowNumber}: ${field} has surrounding whitespace`);
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`row ${rowNumber}: ${field} is not a valid URL`);
  }
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (url.protocol !== 'https:' || !host || url.username || url.password) {
    throw new Error(`row ${rowNumber}: ${field} must be a credential-free HTTPS URL`);
  }
  if (BANNED_HOSTS.some((blocked) => hostMatches(host, blocked))) {
    throw new Error(`row ${rowNumber}: ${field} uses banned host ${host}`);
  }
  if (hostMatches(host, 'linkedin.com') && /^\/jobs(?:\/|$)/i.test(url.pathname)) {
    throw new Error(`row ${rowNumber}: ${field} points to LinkedIn Jobs`);
  }
  if (isPlaceholderHost(host)) throw new Error(`row ${rowNumber}: ${field} uses placeholder host ${host}`);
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

function wordCount(value: string): number {
  return value.match(/[A-Za-zÀ-ž0-9]+(?:['’.-][A-Za-zÀ-ž0-9]+)*/g)?.length ?? 0;
}

function exactRow(value: unknown, rowNumber: number): ExportRow {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`row ${rowNumber}: expected an object with exactly ${HEADERS.length} fields`);
  }
  const object = value as Record<string, unknown>;
  const keys = Object.keys(object);
  const missing = HEADERS.filter((header) => !(header in object));
  const extra = keys.filter((key) => !HEADERS.includes(key as Header));
  if (keys.length !== HEADERS.length || missing.length || extra.length) {
    throw new Error(
      `row ${rowNumber}: schema mismatch (missing: ${missing.join(',') || 'none'}; extra: ${extra.join(',') || 'none'})`,
    );
  }

  for (const header of HEADERS) {
    const field = object[header];
    const isSalary = header === 'salaryMin' || header === 'salaryMax';
    if (typeof field !== 'string' && !(isSalary && typeof field === 'number')) {
      throw new Error(`row ${rowNumber}: ${header} must be ${isSalary ? 'a number or blank string' : 'a string'}`);
    }
  }
  return object as ExportRow;
}

function validateBasicFields(row: ExportRow, rowNumber: number): { company: string; domain: string; source: string } {
  for (const field of HEADERS) {
    const value = row[field];
    if (typeof value === 'string' && value.includes('\0')) {
      throw new Error(`row ${rowNumber}: ${field} contains a NUL character`);
    }
  }

  const required: Header[] = [
    'title', 'companyName', 'companyWebsite', 'description', 'category', 'employmentType',
    'workArrangement', 'city', 'province', 'sourceUrl',
  ];
  for (const field of required) {
    if (typeof row[field] !== 'string' || !String(row[field]).trim()) {
      throw new Error(`row ${rowNumber}: ${field} is required`);
    }
  }

  const stringFields = HEADERS.filter((header) => header !== 'salaryMin' && header !== 'salaryMax');
  for (const field of stringFields) {
    const value = row[field] as string;
    if (value !== value.trim()) throw new Error(`row ${rowNumber}: ${field} has surrounding whitespace`);
  }

  const title = row.title as string;
  const companyName = row.companyName as string;
  const description = row.description as string;
  if (title.length > 120) throw new Error(`row ${rowNumber}: title exceeds 120 characters`);
  if (companyName.length > 120) throw new Error(`row ${rowNumber}: companyName exceeds 120 characters`);
  if (PLACEHOLDER_NAME.test(companyName)) throw new Error(`row ${rowNumber}: companyName looks like placeholder data`);
  if (PLACEHOLDER_NAME.test(row.city as string)) throw new Error(`row ${rowNumber}: city looks like placeholder data`);
  if (HTML_TAG.test(description) || HTML_ENTITY.test(description)) {
    throw new Error(`row ${rowNumber}: description is not plain text`);
  }
  if (/[^\t\n\r\x20-\uFFFF]/.test(description)) {
    throw new Error(`row ${rowNumber}: description contains a control character`);
  }
  if (PLACEHOLDER_DESCRIPTION.test(description)) {
    throw new Error(`row ${rowNumber}: description contains placeholder text`);
  }
  const words = wordCount(description);
  if (words < 100) throw new Error(`row ${rowNumber}: description has ${words} words; minimum is 100`);

  if (!VALID_CATEGORIES.has(row.category as string)) throw new Error(`row ${rowNumber}: invalid category`);
  if (!VALID_EMPLOYMENT_TYPES.has(row.employmentType as string)) {
    throw new Error(`row ${rowNumber}: invalid employmentType`);
  }
  if (!VALID_WORK_ARRANGEMENTS.has(row.workArrangement as string)) {
    throw new Error(`row ${rowNumber}: invalid workArrangement`);
  }
  if (!VALID_PROVINCES.has(row.province as string)) throw new Error(`row ${rowNumber}: invalid province`);

  const companyUrl = parseRequiredHttpsUrl(row.companyWebsite as string, 'companyWebsite', rowNumber);
  const sourceUrl = parseRequiredHttpsUrl(row.sourceUrl as string, 'sourceUrl', rowNumber);
  const applyUrl = row.applyUrl as string;
  const applyEmail = row.applyEmail as string;
  if (!applyUrl && !applyEmail) throw new Error(`row ${rowNumber}: an apply method is required`);
  if (applyUrl && applyEmail) throw new Error(`row ${rowNumber}: applyUrl and applyEmail cannot both be set`);
  if (applyUrl) parseRequiredHttpsUrl(applyUrl, 'applyUrl', rowNumber);
  if (applyEmail) {
    if (!EMAIL.test(applyEmail)) throw new Error(`row ${rowNumber}: applyEmail is invalid`);
    const emailHost = applyEmail.slice(applyEmail.lastIndexOf('@') + 1).toLowerCase();
    if (isPlaceholderHost(emailHost)) throw new Error(`row ${rowNumber}: applyEmail uses placeholder host ${emailHost}`);
    if (BANNED_HOSTS.some((blocked) => hostMatches(emailHost, blocked))) {
      throw new Error(`row ${rowNumber}: applyEmail uses banned host ${emailHost}`);
    }
  }

  const salaryMin = row.salaryMin;
  const salaryMax = row.salaryMax;
  const salaryPeriod = row.salaryPeriod as string;
  const hasMin = salaryMin !== '';
  const hasMax = salaryMax !== '';
  if (hasMax && !hasMin) throw new Error(`row ${rowNumber}: salaryMax requires salaryMin`);
  if ((hasMin || hasMax) && !salaryPeriod) throw new Error(`row ${rowNumber}: salaryPeriod is required with salary`);
  if (!hasMin && !hasMax && salaryPeriod) throw new Error(`row ${rowNumber}: salaryPeriod requires salary`);
  if (salaryPeriod && !VALID_SALARY_PERIODS.has(salaryPeriod)) {
    throw new Error(`row ${rowNumber}: invalid salaryPeriod`);
  }
  for (const [field, value] of [['salaryMin', salaryMin], ['salaryMax', salaryMax]] as const) {
    if (
      value !== ''
      && (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || !PLAIN_DECIMAL.test(String(value)))
    ) {
      throw new Error(`row ${rowNumber}: ${field} must be a positive plain decimal number`);
    }
  }
  if (typeof salaryMin === 'number' && typeof salaryMax === 'number' && salaryMax < salaryMin) {
    throw new Error(`row ${rowNumber}: salary range is inverted`);
  }

  return {
    company: normalizedCompanyName(companyName),
    domain: normalizedWebsiteDomain(companyUrl),
    source: canonicalSourceUrl(sourceUrl),
  };
}

function increment(counts: Map<string, number>, key: string): void {
  counts.set(key, (counts.get(key) ?? 0) + 1);
}

function validateHardGates(input: unknown, minimumRows: number, minimumCompanies: number): GateResult {
  if (!Array.isArray(input)) throw new Error('final-rows JSON must contain a top-level array');

  const rows: ExportRow[] = [];
  const companies = new Map<string, number>();
  const domains = new Map<string, number>();
  const sources = new Map<string, number>();
  let invalidRows = 0;
  const samples: string[] = [];

  for (const [index, value] of input.entries()) {
    try {
      const row = exactRow(value, index + 1);
      const keys = validateBasicFields(row, index + 1);
      rows.push(row);
      increment(companies, keys.company);
      increment(domains, keys.domain);
      increment(sources, keys.source);
    } catch (error) {
      invalidRows++;
      if (samples.length < MAX_ERROR_SAMPLES) {
        samples.push(error instanceof Error ? error.message : String(error));
      }
    }
  }

  const gateErrors: string[] = [];
  if (invalidRows) gateErrors.push(`${invalidRows} row(s) failed field/schema validation`);
  if (input.length < minimumRows) gateErrors.push(`requires at least ${minimumRows} rows; received ${input.length}`);
  if (companies.size < minimumCompanies) {
    gateErrors.push(`requires at least ${minimumCompanies} unique company names; received ${companies.size}`);
  }
  if (domains.size < minimumCompanies) {
    gateErrors.push(`requires at least ${minimumCompanies} unique company domains; received ${domains.size}`);
  }
  for (const [company, count] of companies) {
    if (count > MAX_POSTINGS_PER_EMPLOYER) gateErrors.push(`company "${company}" has ${count} rows (max 3)`);
  }
  for (const [domain, count] of domains) {
    if (count > MAX_POSTINGS_PER_EMPLOYER) gateErrors.push(`domain "${domain}" has ${count} rows (max 3)`);
  }
  for (const [source, count] of sources) {
    if (count > 1) gateErrors.push(`sourceUrl appears ${count} times: ${source}`);
  }

  if (gateErrors.length) {
    const details = [...gateErrors.slice(0, MAX_ERROR_SAMPLES), ...samples].slice(0, MAX_ERROR_SAMPLES);
    throw new Error(`CSV export blocked by hard gates:\n- ${details.join('\n- ')}`);
  }
  return { rows, companies: companies.size, domains: domains.size, sources: sources.size };
}

function escapeCsvField(value: ExportValue): string {
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function serializeCsv(rows: ExportRow[]): string {
  const records = [
    HEADERS.join(','),
    ...rows.map((row) => HEADERS.map((header) => escapeCsvField(row[header])).join(',')),
  ];
  return `${records.join('\r\n')}\r\n`;
}

async function atomicWrite(destination: string, contents: string): Promise<void> {
  await fs.mkdir(path.dirname(destination), { recursive: true });
  const temporary = path.join(path.dirname(destination), `.${path.basename(destination)}.${process.pid}.tmp`);
  try {
    await fs.writeFile(temporary, contents, { encoding: 'utf8', flag: 'wx' });
    await fs.rename(temporary, destination);
  } catch (error) {
    await fs.unlink(temporary).catch(() => undefined);
    throw error;
  }
}

async function main(): Promise<void> {
  const destination = process.argv[2];
  if (!destination) {
    throw new Error('Usage: npx tsx scripts/export-jobs-batch2.ts /path/to/output.csv [/path/to/final-rows.json]');
  }

  const today = process.env.JOB_BATCH_DATE ?? new Date().toISOString().slice(0, 10).replaceAll('-', '');
  const stateDirectory = process.env.JOB_COLLECTION_STATE_DIR ?? `/private/tmp/matchdesks-jobs-batch2-${today}`;
  const source = process.argv[3] ?? process.env.JOB_FINAL_JSON ?? path.join(stateDirectory, 'final-rows.json');
  const resolvedSource = path.resolve(source);
  const resolvedDestination = path.resolve(destination);
  if (resolvedSource === resolvedDestination) throw new Error('source JSON and destination CSV must be different files');

  const minimumRows = Math.max(MINIMUM_ROWS, readPositiveInteger('JOB_TARGET_ROWS', MINIMUM_ROWS));
  const minimumCompanies = Math.max(
    MINIMUM_COMPANIES,
    readPositiveInteger('JOB_TARGET_COMPANIES', MINIMUM_COMPANIES),
  );
  const input = JSON.parse(await fs.readFile(resolvedSource, 'utf8')) as unknown;
  const result = validateHardGates(input, minimumRows, minimumCompanies);
  const csv = serializeCsv(result.rows);
  await atomicWrite(resolvedDestination, csv);
  console.log(
    `Export PASS: rows=${result.rows.length} companies=${result.companies} domains=${result.domains} sources=${result.sources} destination=${resolvedDestination}`,
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
