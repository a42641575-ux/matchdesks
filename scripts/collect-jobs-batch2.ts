import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { gunzipSync } from 'node:zlib';

type Provider = 'ashby' | 'breezy' | 'greenhouse' | 'jobvite' | 'lever' | 'recruitee' | 'smartrecruiters' | 'workable' | 'workday';
type Category =
  | 'technology'
  | 'healthcare'
  | 'skilled-trades'
  | 'sales'
  | 'customer-service'
  | 'finance-accounting'
  | 'marketing'
  | 'administrative'
  | 'hospitality-food-service'
  | 'education'
  | 'warehouse-logistics'
  | 'engineering';
type EmploymentType = 'FULL_TIME' | 'PART_TIME' | 'CONTRACT' | 'INTERNSHIP';
type WorkArrangement = 'ONSITE' | 'HYBRID' | 'REMOTE';
type Province = 'AB' | 'BC' | 'MB' | 'NB' | 'NL' | 'NS' | 'NT' | 'NU' | 'ON' | 'PE' | 'QC' | 'SK' | 'YT';
type SalaryPeriod = 'HOURLY' | 'MONTHLY' | 'YEARLY';

interface CsvRow {
  title: string;
  companyName: string;
  companyWebsite: string;
  description: string;
  category: Category;
  employmentType: EmploymentType;
  workArrangement: WorkArrangement;
  city: string;
  province: Province;
  salaryMin: number | '';
  salaryMax: number | '';
  salaryPeriod: SalaryPeriod | '';
  applyUrl: string;
  applyEmail: '';
  sourceUrl: string;
}

interface Candidate extends CsvRow {
  audit: {
    provider: Provider;
    tenant: string;
    jobId: string;
    companyWebsiteEvidence: string;
    employmentEvidence: string;
    arrangementEvidence: string;
    listedAtCollection: boolean;
    collectedAt: string;
  };
}

interface LocationMatch {
  city: string;
  province: Province;
}

interface SalaryMatch {
  salaryMin: number | '';
  salaryMax: number | '';
  salaryPeriod: SalaryPeriod | '';
}

interface ProviderCache {
  processedTenants: string[];
  attemptedTenants?: string[];
  candidates: Candidate[];
  failures: Record<string, number>;
}

const PILOT_MODE = process.argv.includes('--pilot');
const TODAY = process.env.JOB_BATCH_DATE ?? new Date().toISOString().slice(0, 10).replaceAll('-', '');
const TARGET_ROWS = PILOT_MODE
  ? Number(process.env.JOB_TARGET_ROWS ?? 1)
  : Math.max(2000, Number(process.env.JOB_TARGET_ROWS ?? 2000));
const TARGET_COMPANIES = PILOT_MODE
  ? Number(process.env.JOB_TARGET_COMPANIES ?? 1)
  : Math.max(800, Number(process.env.JOB_TARGET_COMPANIES ?? 800));
const STATE_DIR = process.env.JOB_COLLECTION_STATE_DIR ?? `/private/tmp/matchdesks-jobs-batch2-${TODAY}`;
const FINAL_JSON = process.env.JOB_FINAL_JSON ?? path.join(STATE_DIR, 'final-rows.json');
const AUDIT_JSON = process.env.JOB_AUDIT_JSON ?? path.join(STATE_DIR, 'audit-report.json');
const DISCOVERY_JSON = process.env.JOB_DISCOVERY_JSON ?? path.join(STATE_DIR, 'discovery.json');
const BREEZY_TENANTS_JSON = process.env.JOB_BREEZY_TENANTS_JSON ?? '/private/tmp/breezy-tenants.json';
const USER_AGENT = 'MatchDesks employer-job verifier/1.0 (+https://matchdesks.com)';
const BROWSER_USER_AGENT = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/138.0 Safari/537.36';
const args = new Set(process.argv.slice(2));

const VALID_CATEGORIES = new Set<Category>([
  'technology', 'healthcare', 'skilled-trades', 'sales', 'customer-service',
  'finance-accounting', 'marketing', 'administrative', 'hospitality-food-service',
  'education', 'warehouse-logistics', 'engineering',
]);
const VALID_PROVINCES = new Set<Province>(['AB', 'BC', 'MB', 'NB', 'NL', 'NS', 'NT', 'NU', 'ON', 'PE', 'QC', 'SK', 'YT']);

const PROVIDER_QUALITY: Record<Provider, number> = {
  workable: 5,
  ashby: 5,
  breezy: 5,
  workday: 5,
  recruitee: 5,
  jobvite: 4,
  smartrecruiters: 4,
  lever: 4,
  greenhouse: 3,
};

const PROVINCE_TARGETS: Record<Province, number> = {
  ON: 700, QC: 400, BC: 240, AB: 200, MB: 100, SK: 100, NS: 100,
  NB: 100, NL: 24, PE: 12, NT: 8, NU: 8, YT: 8,
};

const PROVINCE_NAMES: Record<string, Province> = {
  alberta: 'AB', ab: 'AB',
  'british columbia': 'BC', 'colombie britannique': 'BC', bc: 'BC',
  manitoba: 'MB', mb: 'MB',
  'new brunswick': 'NB', 'nouveau brunswick': 'NB', nb: 'NB',
  'newfoundland and labrador': 'NL', newfoundland: 'NL', labrador: 'NL', 'terre neuve et labrador': 'NL', nl: 'NL',
  'nova scotia': 'NS', 'nouvelle ecosse': 'NS', ns: 'NS',
  'northwest territories': 'NT', 'territoires du nord ouest': 'NT', nt: 'NT',
  nunavut: 'NU', nu: 'NU',
  ontario: 'ON', on: 'ON',
  'prince edward island': 'PE', 'ile du prince edouard': 'PE', pei: 'PE', pe: 'PE',
  quebec: 'QC', qc: 'QC',
  saskatchewan: 'SK', sk: 'SK',
  yukon: 'YT', yt: 'YT',
};

const CITY_PROVINCES: Array<[string, Province, string]> = [
  ['calgary', 'AB', 'Calgary'], ['edmonton', 'AB', 'Edmonton'], ['red deer', 'AB', 'Red Deer'],
  ['lethbridge', 'AB', 'Lethbridge'], ['fort mcmurray', 'AB', 'Fort McMurray'], ['grande prairie', 'AB', 'Grande Prairie'],
  ['airdrie', 'AB', 'Airdrie'], ['medicine hat', 'AB', 'Medicine Hat'], ['st albert', 'AB', 'St. Albert'],
  ['sherwood park', 'AB', 'Sherwood Park'], ['banff', 'AB', 'Banff'], ['canmore', 'AB', 'Canmore'],
  ['vancouver', 'BC', 'Vancouver'], ['victoria', 'BC', 'Victoria'], ['surrey', 'BC', 'Surrey'],
  ['burnaby', 'BC', 'Burnaby'], ['richmond', 'BC', 'Richmond'], ['kelowna', 'BC', 'Kelowna'],
  ['abbotsford', 'BC', 'Abbotsford'], ['coquitlam', 'BC', 'Coquitlam'], ['nanaimo', 'BC', 'Nanaimo'],
  ['kamloops', 'BC', 'Kamloops'], ['langley', 'BC', 'Langley'], ['prince george', 'BC', 'Prince George'],
  ['delta', 'BC', 'Delta'], ['new westminster', 'BC', 'New Westminster'], ['north vancouver', 'BC', 'North Vancouver'],
  ['west vancouver', 'BC', 'West Vancouver'], ['whistler', 'BC', 'Whistler'],
  ['winnipeg', 'MB', 'Winnipeg'], ['brandon', 'MB', 'Brandon'], ['steinbach', 'MB', 'Steinbach'], ['thompson', 'MB', 'Thompson'],
  ['moncton', 'NB', 'Moncton'], ['fredericton', 'NB', 'Fredericton'], ['saint john', 'NB', 'Saint John'],
  ['dieppe', 'NB', 'Dieppe'], ['miramichi', 'NB', 'Miramichi'],
  ['st johns', 'NL', "St. John's"], ['mount pearl', 'NL', 'Mount Pearl'], ['corner brook', 'NL', 'Corner Brook'], ['gander', 'NL', 'Gander'],
  ['halifax', 'NS', 'Halifax'], ['dartmouth', 'NS', 'Dartmouth'], ['sydney nova scotia', 'NS', 'Sydney'],
  ['truro', 'NS', 'Truro'], ['bedford', 'NS', 'Bedford'],
  ['yellowknife', 'NT', 'Yellowknife'], ['hay river', 'NT', 'Hay River'], ['inuvik', 'NT', 'Inuvik'],
  ['iqaluit', 'NU', 'Iqaluit'], ['rankin inlet', 'NU', 'Rankin Inlet'],
  ['toronto', 'ON', 'Toronto'], ['ottawa', 'ON', 'Ottawa'], ['mississauga', 'ON', 'Mississauga'],
  ['brampton', 'ON', 'Brampton'], ['hamilton', 'ON', 'Hamilton'], ['london ontario', 'ON', 'London'],
  ['markham', 'ON', 'Markham'], ['vaughan', 'ON', 'Vaughan'], ['kitchener', 'ON', 'Kitchener'],
  ['waterloo', 'ON', 'Waterloo'], ['cambridge ontario', 'ON', 'Cambridge'], ['guelph', 'ON', 'Guelph'],
  ['windsor', 'ON', 'Windsor'], ['burlington', 'ON', 'Burlington'], ['oakville', 'ON', 'Oakville'],
  ['oshawa', 'ON', 'Oshawa'], ['whitby', 'ON', 'Whitby'], ['richmond hill', 'ON', 'Richmond Hill'],
  ['barrie', 'ON', 'Barrie'], ['kingston', 'ON', 'Kingston'], ['sudbury', 'ON', 'Sudbury'],
  ['thunder bay', 'ON', 'Thunder Bay'], ['peterborough', 'ON', 'Peterborough'],
  ['st catharines', 'ON', 'St. Catharines'], ['niagara falls', 'ON', 'Niagara Falls'],
  ['north york', 'ON', 'North York'], ['scarborough', 'ON', 'Scarborough'], ['etobicoke', 'ON', 'Etobicoke'],
  ['kanata', 'ON', 'Kanata'], ['nepean', 'ON', 'Nepean'], ['sault ste marie', 'ON', 'Sault Ste. Marie'], ['timmins', 'ON', 'Timmins'],
  ['charlottetown', 'PE', 'Charlottetown'], ['summerside', 'PE', 'Summerside'],
  ['montreal', 'QC', 'Montreal'], ['quebec city', 'QC', 'Quebec City'], ['quebec', 'QC', 'Quebec City'],
  ['laval', 'QC', 'Laval'], ['gatineau', 'QC', 'Gatineau'], ['longueuil', 'QC', 'Longueuil'],
  ['sherbrooke', 'QC', 'Sherbrooke'], ['trois rivieres', 'QC', 'Trois-Rivières'], ['levis', 'QC', 'Lévis'],
  ['brossard', 'QC', 'Brossard'], ['saguenay', 'QC', 'Saguenay'],
  ['saskatoon', 'SK', 'Saskatoon'], ['regina', 'SK', 'Regina'], ['prince albert', 'SK', 'Prince Albert'], ['moose jaw', 'SK', 'Moose Jaw'],
  ['whitehorse', 'YT', 'Whitehorse'], ['dawson city', 'YT', 'Dawson City'],
];

const BLOCKED_HOSTS = [
  'example.com', 'example.org', 'example.net', 'localhost',
  'indeed.com', 'ca.indeed.com', 'linkedin.com', 'glassdoor.com', 'monster.ca',
  'workopolis.com', 'ziprecruiter.com', 'jobbank.gc.ca',
];
const ATS_AND_ASSET_HOSTS = [
  'greenhouse.io', 'greenhouse.com', 'lever.co', 'ashbyhq.com', 'ashbyprd.com',
  'smartrecruiters.com', 'workable.com', 'workablehr.com', 'cloudfront.net',
  'myworkdayjobs.com', 'myworkday.com', 'myworkdaycdn.com',
  'jobvite.com',
  'breezy.hr',
  'recruitee.com', 'recruiteecdn.com', 'tellent.com',
  'amazonaws.com', 'googleapis.com', 'gstatic.com', 'google.com', 'recaptcha.net',
  'github.com', 'linkedin.com', 'facebook.com', 'instagram.com', 'twitter.com', 'x.com',
  'youtube.com', 'youtu.be',
];
const TRUSTED_JOB_HOSTS = [
  'greenhouse.io', 'lever.co', 'ashbyhq.com', 'smartrecruiters.com', 'workable.com', 'workablehr.com', 'myworkdayjobs.com', 'jobvite.com', 'breezy.hr', 'recruitee.com',
];

function normalized(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function decodeHtml(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number.parseInt(dec, 10)))
    .replace(/&nbsp;|\u00a0/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>');
}

function cleanPlainText(value: string): string {
  return decodeHtml(value)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|li|ul|ol|tr|section)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\r/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function markdownToPlain(value: string): string {
  return value
    .replace(/^## Apply[\s\S]*$/m, '')
    .replace(/^---[\s\S]*Powered by[\s\S]*$/m, '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/^>\s*/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '• ')
    .replace(/[*_`~]/g, '')
    .replace(/\r/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function wordCount(value: string): number {
  return value.trim() ? value.trim().split(/\s+/u).length : 0;
}

function hostMatches(host: string, blocked: string): boolean {
  return host === blocked || host.endsWith(`.${blocked}`);
}

function isBlockedUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    const host = url.hostname.toLowerCase();
    return BLOCKED_HOSTS.some((blocked) => hostMatches(host, blocked))
      || host.endsWith('.test') || host.endsWith('.invalid') || host.endsWith('.example');
  } catch {
    return true;
  }
}

function canonicalJobUrl(raw: string): string {
  const url = new URL(decodeHtml(raw));
  for (const key of [...url.searchParams.keys()]) {
    if (/^(utm_|gh_src|lever-|source|ref|referrer|tracking|fbclid|gclid)/i.test(key)) url.searchParams.delete(key);
  }
  url.hash = '';
  return url.toString().replace(/\?$/, '');
}

function explicitExternalWebsite(raw: string): string | null {
  try {
    const decoded = decodeHtml(raw).replace(/\\u0026/g, '&').replace(/\\\//g, '/');
    const url = new URL(decoded);
    if (!['http:', 'https:'].includes(url.protocol)) return null;
    const host = url.hostname.toLowerCase();
    if (!host.includes('.') || host.startsWith('.') || host.endsWith('.')) return null;
    if (ATS_AND_ASSET_HOSTS.some((blocked) => hostMatches(host, blocked))) return null;
    if (BLOCKED_HOSTS.some((blocked) => hostMatches(host, blocked))) return null;
    if (/\.(png|jpe?g|gif|svg|webp|css|js|woff2?|ico)$/i.test(url.pathname)) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function extractUrls(value: string): string[] {
  const decoded = decodeHtml(value).replace(/\\u0026/g, '&').replace(/\\\//g, '/');
  return [...decoded.matchAll(/https?:\/\/[^\s"'<>\\)\]]+/gi)].map((match) => match[0]);
}

function provinceFromRegion(region: unknown): Province | null {
  if (typeof region !== 'string') return null;
  const key = normalized(region)
    .replace(/^(?:ca|canada) /, '')
    .replace(/ (?:ca|canada)$/, '');
  return PROVINCE_NAMES[key] ?? null;
}

function locationFromCityText(raw: string): LocationMatch | null {
  const text = normalized(raw);
  const sorted = [...CITY_PROVINCES].sort((a, b) => b[0].length - a[0].length);
  for (const [needle, province, display] of sorted) {
    const pattern = new RegExp(`(?:^|\\b)${needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\b|$)`);
    if (pattern.test(text)) return { city: display, province };
  }
  return null;
}

function hasExplicitCanadianSignal(raw: string): boolean {
  const text = normalized(raw);
  if (/\bcanada\b/.test(text)) return true;
  for (const [name] of Object.entries(PROVINCE_NAMES)) {
    if (name.length > 2 && new RegExp(`(?:^|\\b)${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\b|$)`).test(text)) return true;
  }
  return /(?:^|[,(/\s])(A\.?B\.?|B\.?C\.?|M\.?B\.?|N\.?B\.?|N\.?L\.?|N\.?S\.?|N\.?T\.?|N\.?U\.?|O\.?N\.?|P\.?E\.?|Q\.?C\.?|S\.?K\.?|Y\.?T\.?)(?:$|[,)/\s])/.test(raw);
}

function cityAndProvinceFromCommaLocation(raw: string): LocationMatch | null {
  const parts = raw.split(',').map((value) => value.trim()).filter(Boolean);
  for (let index = 1; index < parts.length; index++) {
    const regionText = parts[index]
      .replace(/\([^)]*\)/g, ' ')
      .replace(/\b(?:remote|hybrid|on[ -]?site)\b/gi, ' ')
      .trim();
    const province = provinceFromRegion(regionText);
    if (!province) continue;
    const previousIsCountry = ['ca', 'canada'].includes(normalized(parts[index - 1] ?? ''));
    const cityPart = previousIsCountry ? parts[index + 1] ?? '' : parts[index - 1];
    const rawCity = cityPart
      .replace(/^(?:canada|remote|hybrid|on[ -]?site)\s*[-–—:]\s*/i, '')
      .replace(/\([^)]*\)\s*$/g, '')
      .trim();
    if (!rawCity || rawCity.length > 120 || /\d|\bvirtual\b/i.test(rawCity)
      || /^(?:ca|canada|remote|hybrid|on[ -]?site|multiple locations?|various locations?|provincewide)$/i.test(rawCity)) return null;
    const known = locationFromCityText(rawCity);
    if (known && known.province !== province) return null;
    return { city: known?.city ?? rawCity, province };
  }
  return null;
}

function unstructuredCanadianLocation(raw: string, countryConfirmed = false): LocationMatch | null {
  const segments = raw.split(/\s*(?:;|\||\/|\n)\s*/).map((value) => value.trim()).filter(Boolean);
  for (const segment of segments.length ? segments : [raw]) {
    if (!countryConfirmed && !hasExplicitCanadianSignal(segment)) continue;
    const commaLocation = cityAndProvinceFromCommaLocation(segment);
    if (commaLocation) return commaLocation;
    const location = locationFromCityText(segment);
    if (location) return location;
  }
  return null;
}

function structuredCanadianLocation(cityRaw: unknown, regionRaw: unknown, countryRaw: unknown): LocationMatch | null {
  const country = normalized(String(countryRaw ?? ''));
  if (country && !['ca', 'canada'].includes(country)) return null;
  const cityText = String(cityRaw ?? '').trim();
  if (!cityText || /^(canada|remote|multiple locations?)$/i.test(cityText)) return null;
  const regionText = String(regionRaw ?? '').trim();
  const regionProvince = provinceFromRegion(regionRaw);
  if (regionText && !regionProvince) return null;
  if (!country && !regionProvince) return null;
  const cityKnown = locationFromCityText(cityText);
  if (cityKnown && regionProvince && cityKnown.province !== regionProvince) return null;
  const province = regionProvince ?? cityKnown?.province;
  if (!province) return null;
  const city = cityKnown?.city ?? cityText.replace(/\s*\([^)]*\)\s*/g, '').trim();
  if (!city || city.length > 120 || /[,;/].*[,;/]/.test(city)) return null;
  return { city, province };
}

function classifyCategory(title: string, department = '', description = ''): Category | null {
  const titleText = normalized(title);
  const text = `${titleText} ${normalized(department)} ${normalized(description.slice(0, 1200))}`;
  const titleHas = (pattern: RegExp) => pattern.test(titleText);
  if (titleHas(/\b(server engineer|server administrator)\b/)) return 'technology';
  if (titleHas(/\b(?:responsable|specialiste|coordonnateur|coordonatrice) (?:en )?sante securite(?: et environnement)?\b|\b(?:ehs|hse) (?:manager|specialist|coordinator)\b/)) return 'engineering';
  if (titleHas(/\b(nurse|nursing|physician|doctor|medical|clinical|pharmac|dentist|dental|therap|psycholog|social worker|care aide|caregiver|paramedic|radiolog|sonograph|laboratory technologist|health care|infirmier|infirmiere|medecin|pharmacien|dentiste|therapeute)\b/)) return 'healthcare';
  if (titleHas(/\b(welder|electrician|carpenter|plumber|millwright|machinist|mechanic|hvac|refrigeration|sheet metal|heavy duty|maintenance technician|construction worker|roofer|pipefitter|boilermaker|automotive technician|field service technician|soudeur|electricien|electrotechnicien|charpentier|plombier|mecanicien|technicien (?:de )?(?:maintenance|entretien)|superviseur (?:de )?maintenance)\b/)) return 'skilled-trades';
  if (titleHas(/\b(chef|cook|food server|restaurant server|bartender|barista|housekeeper|housekeeping|hotel|front desk|restaurant|food service|dishwasher|banquet|concierge|guest services?|cuisinier|serveur|hotellerie|entretien menager)\b/)) return 'hospitality-food-service';
  if (titleHas(/\b(teacher|instructor|professor|lecturer|tutor|educator|education assistant|teaching assistant|early childhood|ece|school principal|academic advisor|enseignant|professeur|educateur|educatrice)\b/)) return 'education';
  if (titleHas(/\b(warehouse|forklift|shipper|receiver|shipping|logistics|supply chain|production planner|truck driver|delivery driver|courier|dispatcher|inventory control|material handler|order picker|fleet coordinator|entrepot|cariste|logistique|chauffeur|livraison|expedition)\b/)) return 'warehouse-logistics';
  if (titleHas(/\b(accountant|accounting|bookkeeper|auditor|audit|financial analyst|finance manager|controller|payroll|tax analyst|treasury|banking|credit analyst|accounts payable|accounts receivable|underwriter|underwriting|claims analyst|claims examiner|actuary|actuarial|comptable|finance|paie|verificateur)\b/)) return 'finance-accounting';
  if (titleHas(/\b(account executive|sales|business development|retail associate|store manager|merchandis|territory manager|relationship manager|revenue manager|ventes|representant|developpement des affaires)\b/)) return 'sales';
  if (titleHas(/\b(customer service|customer support|support agent|call cent|contact cent|help desk|service desk|customer success|client support|member support|technical support|service a la clientele|soutien client)\b/)) return 'customer-service';
  if (titleHas(/\b(marketing|seo|content writer|content strategist|social media|communications|brand manager|public relations|advertising|growth manager|campaign manager|copywriter|contenu|medias sociaux)\b/)) return 'marketing';
  if (titleHas(/\b(administrative assistant|admin assistant|receptionist|office administrator|office coordinator|data entry|executive assistant|records clerk|unit clerk|legal assistant|medical secretary|adjoint administratif|adjointe administrative|receptionniste|commis|secretaire)\b/)) return 'administrative';
  if (titleHas(/\b(software|developer|data scientist|data engineer|data analyst|machine learning|ml engineer|artificial intelligence|cybersecurity|security engineer|cloud|devops|site reliability|sre|network administrator|systems administrator|it |information technology|product manager|qa engineer|web designer|ux designer|ui designer|database administrator|solutions architect|logiciel|developpeur|donnees|informatique|cybersecurite)\b/)) return 'technology';
  if (titleHas(/\b(civil engineer|mechanical engineer|electrical engineer|structural engineer|chemical engineer|process engineer|manufacturing engineer|industrial engineer|environmental engineer|geotechnical|architect|surveyor|engineering technologist|project engineer|quality engineer|ingenieur)\b/)) return 'engineering';
  if (/\bsoftware engineer\b/.test(text)) return 'technology';
  return null;
}

function rejectedTitle(title: string): boolean {
  return /\b(talent pool|talent community|general application|open application|future opportunit|expression of interest|evergreen|volunteer|volunteering|pipeline requisition|join our network|demo|sample|test job)\b/i.test(title);
}

function employmentFromText(raw: string): { value: EmploymentType; evidence: string } | null {
  const text = normalized(raw);
  if (/\b(part time|parttime)\b/.test(text)) return { value: 'PART_TIME', evidence: 'explicit part-time text' };
  if (/\b(intern|internship|co op|coop|student placement)\b/.test(text)) return { value: 'INTERNSHIP', evidence: 'explicit internship/co-op text' };
  if (/\b(contract|contractor|fixed term|temporary|term position)\b/.test(text)) return { value: 'CONTRACT', evidence: 'explicit contract/fixed-term text' };
  if (/\b(full time|fulltime|permanent)\b/.test(text)) return { value: 'FULL_TIME', evidence: 'explicit full-time/permanent text' };
  return null;
}

function arrangementFromText(raw: string): { value: WorkArrangement; evidence: string } | null {
  const text = normalized(raw);
  if (/\bhybrid\b/.test(text) && !/\b(not hybrid|no hybrid|hybrid (?:work )?(?:is )?not|hybrid unavailable)\b/.test(text)) return { value: 'HYBRID', evidence: 'explicit hybrid text' };
  if (/\b(on site|onsite|in (?:the )?office|office based|site based|in person)\b/.test(text) && !/\b(not on site|not onsite|no in (?:the )?office|not in person)\b/.test(text)) return { value: 'ONSITE', evidence: 'explicit on-site/in-office text' };
  if (/\bremote\b/.test(text) && !/\b(not remote|no remote|remote work is not|not a remote|cannot be remote|remote work unavailable)\b/.test(text)) return { value: 'REMOTE', evidence: 'explicit remote text' };
  return null;
}

function greenhouseMetadata(job: Record<string, unknown>, namePattern: RegExp): Array<{ name: string; value: unknown }> {
  if (!Array.isArray(job.metadata)) return [];
  return (job.metadata as Array<Record<string, unknown>>)
    .map((item) => ({ name: String(item.name ?? ''), value: item.value }))
    .filter((item) => namePattern.test(normalized(item.name)));
}

function greenhouseEmployment(job: Record<string, unknown>, description: string): { value: EmploymentType; evidence: string } | null {
  for (const field of greenhouseMetadata(job, /(?:employment|job|position|worker|time) type|commitment|schedule/)) {
    const mapped = employmentFromText(Array.isArray(field.value) ? field.value.join(' ') : String(field.value ?? ''));
    if (mapped) return { ...mapped, evidence: `Greenhouse ${field.name}=${String(field.value)}` };
  }
  const title = String(job.title ?? '');
  const titleEvidence = employmentFromText(title);
  if (titleEvidence) return { ...titleEvidence, evidence: `Greenhouse title: ${titleEvidence.evidence}` };
  const declaration = /(?:employment|job|position|role)\s*type\s*[:\-]?\s*(?:full[ -]?time|part[ -]?time|contract(?:or)?|fixed[ -]?term|temporary|internship?|co[ -]?op)|(?:this|the)\s+(?:job|position|role)\s+is\s+(?:an?\s+)?(?:full[ -]?time|part[ -]?time|contract|fixed[ -]?term|temporary|internship?|co[ -]?op)|we (?:are hiring|are seeking|seek) (?:an?\s+)?(?:full[ -]?time|part[ -]?time|contract|fixed[ -]?term|temporary|internship?|co[ -]?op)/i.exec(description)?.[0];
  const mapped = declaration ? employmentFromText(declaration) : null;
  return mapped ? { ...mapped, evidence: `Greenhouse declared posting type: ${declaration}` } : null;
}

function greenhouseArrangement(job: Record<string, unknown>, location: string, description: string): { value: WorkArrangement; evidence: string } | null {
  for (const field of greenhouseMetadata(job, /workplace|work arrangement|work model|location type|remote status/)) {
    const mapped = arrangementFromText(Array.isArray(field.value) ? field.value.join(' ') : String(field.value ?? ''));
    if (mapped) return { ...mapped, evidence: `Greenhouse ${field.name}=${String(field.value)}` };
  }
  const locationEvidence = arrangementFromText(location);
  if (locationEvidence) return { ...locationEvidence, evidence: `Greenhouse location: ${locationEvidence.evidence}` };
  const linkedinTag = /#LI[-_ ]?(REMOTE|HYBRID|ON[-_ ]?SITE)\b/i.exec(description)?.[0];
  const tagEvidence = linkedinTag ? arrangementFromText(linkedinTag) : null;
  if (tagEvidence) return { ...tagEvidence, evidence: `Greenhouse explicit posting tag=${linkedinTag}` };
  const declaration = /(?:workplace|work arrangement|work model|location type)\s*[:\-]?\s*(?:remote|hybrid|on[ -]?site|in[ -]?office|in[ -]?person)|(?:this|the)\s+(?:job|position|role)\s+is\s+(?:an?\s+)?(?:remote|hybrid|on[ -]?site|in[ -]?office|in[ -]?person)/i.exec(description)?.[0];
  const mapped = declaration ? arrangementFromText(declaration) : null;
  return mapped ? { ...mapped, evidence: `Greenhouse declared work arrangement: ${declaration}` } : null;
}

function greenhouseSalary(job: Record<string, unknown>, description: string): SalaryMatch {
  for (const field of greenhouseMetadata(job, /canada.*(?:salary|pay|compensation)|(?:salary|pay|compensation).*(?:range|band|rate)/)) {
    if (field.value && typeof field.value === 'object' && !Array.isArray(field.value)) {
      const record = field.value as Record<string, unknown>;
      const currency = normalized(String(record.unit ?? record.currency ?? record.currency_code ?? ''));
      const minimum = Number(record.min_value ?? record.minimum ?? record.min);
      const rawMaximum = record.max_value ?? record.maximum ?? record.max;
      const maximum = rawMaximum == null || rawMaximum === '' ? '' : Number(rawMaximum);
      const name = normalized(field.name);
      const period: SalaryPeriod | '' = name.includes('hour') ? 'HOURLY' : name.includes('month') ? 'MONTHLY' : minimum >= 15_000 ? 'YEARLY' : '';
      if (currency === 'cad' && Number.isFinite(minimum) && (maximum === '' || (Number.isFinite(maximum) && maximum >= minimum)) && period) {
        return { salaryMin: minimum, salaryMax: maximum, salaryPeriod: period };
      }
    }
    const parsed = parseSalaryText(`${field.name}: ${String(field.value ?? '')}`);
    if (parsed.salaryMin !== '') return parsed;
  }
  return parseSalaryText(description);
}

function parseSalaryText(raw: string): SalaryMatch {
  const text = raw.replace(/\u00a0/g, ' ');
  const amount = '(\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d{1,6}(?:\\.\\d+)?)([kK]?)';
  const currency = '(?:CAD\\s*\\$?|C\\$|\\$\\s*)?';
  const patterns = [
    new RegExp(`${currency}${amount}\\s*(?:-|–|—|to)\\s*${currency}${amount}(?:\\s*(?:CAD|Canadian dollars?))?`, 'i'),
    new RegExp(`(?:starting (?:at|from)|minimum(?: of)?|from|at least)\\s*${currency}${amount}(?:\\s*(?:CAD|Canadian dollars?))?`, 'i'),
    new RegExp(`${currency}${amount}\\s*\\+(?:\\s*(?:CAD|Canadian dollars?))?`, 'i'),
    new RegExp(`${currency}${amount}(?:\\s*(?:CAD|Canadian dollars?))?`, 'i'),
  ];
  const parseAmount = (value: string, suffix: string): number => {
    const number = Number(value.replaceAll(',', ''));
    return suffix.toLowerCase() === 'k' ? number * 1000 : number;
  };
  for (const pattern of patterns) {
    const match = pattern.exec(text);
    if (!match) continue;
    const context = text.slice(Math.max(0, match.index - 180), match.index + match[0].length + 180);
    if (!/(salary|base range|pay range|compensation|wage|pay rate|hourly rate|annual range|remuneration)/i.test(context)) continue;
    if (/(?:USD|US\$|U\.S\. dollars?)/i.test(context) && !/(?:CAD|C\$|Canadian dollars?)/i.test(context)) continue;
    const beforeAmount = text.slice(Math.max(0, match.index - 65), match.index);
    if (/(?:bonus|commission|equity|stock|option|\bOTE\b)\s*[:\-]?\s*$/i.test(beforeAmount) && !/(base salary|base pay)\s*[:\-]?\s*$/i.test(beforeAmount)) continue;
    const salaryMin = parseAmount(match[1], match[2] ?? '');
    const hasMax = match.length >= 5 && typeof match[3] === 'string' && /^\d/.test(match[3]);
    const salaryMax = hasMax ? parseAmount(match[3], match[4] ?? '') : '';
    let salaryPeriod: SalaryPeriod | '' = '';
    if (/(per hour|\/\s*(?:hour|hr)\b|an hour|hourly(?: salary| pay| rate| wage| compensation)?)/i.test(context)) salaryPeriod = 'HOURLY';
    else if (/(per month|\/\s*(?:month|mo)\b|a month|monthly(?: salary| pay| rate| wage| compensation)?)/i.test(context)) salaryPeriod = 'MONTHLY';
    else if (/(per year|\/\s*(?:year|yr)\b|a year|annual(?:ly| salary| pay| range)?|yearly(?: salary| pay| rate| compensation)?)/i.test(context)) salaryPeriod = 'YEARLY';
    else if (salaryMin >= 15_000 && /(salary|base range|base pay|pay range|annual range|compensation)/i.test(context)) salaryPeriod = 'YEARLY';
    if (!Number.isFinite(salaryMin) || (salaryMax !== '' && (!Number.isFinite(salaryMax) || salaryMax < salaryMin)) || !salaryPeriod) continue;
    const plausible = salaryPeriod === 'HOURLY'
      ? salaryMin >= 10 && salaryMin <= 500 && (salaryMax === '' || salaryMax <= 500)
      : salaryPeriod === 'MONTHLY'
        ? salaryMin >= 1_000 && salaryMin <= 100_000 && (salaryMax === '' || salaryMax <= 100_000)
        : salaryMin >= 15_000 && salaryMin <= 1_000_000 && (salaryMax === '' || salaryMax <= 1_000_000);
    if (plausible) return { salaryMin, salaryMax, salaryPeriod };
  }
  return { salaryMin: '', salaryMax: '', salaryPeriod: '' };
}

function hasUnparsedNumericSalary(raw: string): boolean {
  const text = raw.replace(/\u00a0/g, ' ');
  return /(?:salary|pay range|wage|compensation|remuneration)[^\n]{0,160}(?:CAD\s*\$?|C\$|\$\s*)\d/i.test(text)
    || /(?:CAD\s*\$?|C\$|\$\s*)\d[^\n]{0,160}(?:per (?:hour|month|year)|hourly|monthly|annual(?:ly)?|salary|pay range|wage|compensation)/i.test(text);
}

function makeCandidate(input: Candidate): Candidate | null {
  const title = cleanPlainText(input.title).slice(0, 120).trim();
  const companyName = cleanPlainText(input.companyName).slice(0, 120).trim();
  const description = cleanPlainText(input.description);
  if (!title || title !== cleanPlainText(input.title).trim() || !companyName || companyName !== cleanPlainText(input.companyName).trim()) return null;
  if (rejectedTitle(title) || wordCount(description) < 100) return null;
  if (/\b(our client (?:is|seeks|is seeking|is hiring)|client is seeking|on behalf of (?:our|a|the) client|confidential client|for one of our clients)\b/i.test(description)) return null;
  if (/\b(example|demo|sample|sandbox|dummy|test(?: company| board)?)\b/i.test(`${companyName} ${input.audit.tenant}`)) return null;
  if (input.salaryMin === '' && hasUnparsedNumericSalary(description)) return null;
  if (!VALID_CATEGORIES.has(input.category) || !VALID_PROVINCES.has(input.province)) return null;
  if (!input.companyWebsite || isBlockedUrl(input.companyWebsite)) return null;
  if (!input.applyUrl || !input.sourceUrl || isBlockedUrl(input.applyUrl) || isBlockedUrl(input.sourceUrl)) return null;
  try {
    const applyUrl = canonicalJobUrl(input.applyUrl);
    const sourceUrl = canonicalJobUrl(input.sourceUrl);
    return { ...input, title, companyName, description, applyUrl, sourceUrl };
  } catch {
    return null;
  }
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchResponse(url: string, init: RequestInit = {}, attempts = 3): Promise<Response | null> {
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 45_000);
    try {
      const response = await fetch(url, {
        ...init,
        headers: { 'user-agent': USER_AGENT, accept: 'text/html,application/json,text/plain;q=0.9,*/*;q=0.8', ...(init.headers ?? {}) },
        redirect: 'follow',
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (response.status === 429 || response.status >= 500) {
        if (attempt < attempts) {
          await response.body?.cancel();
          await sleep(700 * attempt + Math.floor(Math.random() * 300));
          continue;
        }
        return response;
      }
      return response;
    } catch {
      clearTimeout(timer);
      if (attempt < attempts) await sleep(700 * attempt + Math.floor(Math.random() * 300));
    }
  }
  return null;
}

async function fetchText(url: string, init: RequestInit = {}, attempts = 3): Promise<{ text: string; url: string; status: number } | null> {
  const response = await fetchResponse(url, init, attempts);
  if (!response || !response.ok) {
    await response?.body?.cancel();
    return null;
  }
  return { text: await response.text(), url: response.url, status: response.status };
}

async function fetchJson<T = unknown>(url: string, init: RequestInit = {}, attempts = 3): Promise<T | null> {
  const response = await fetchResponse(url, { ...init, headers: { accept: 'application/json', ...(init.headers ?? {}) } }, attempts);
  if (!response || !response.ok) {
    await response?.body?.cancel();
    return null;
  }
  try {
    return await response.json() as T;
  } catch {
    return null;
  }
}

async function readJsonFile<T>(file: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

async function writeJsonFile(file: string, value: unknown): Promise<void> {
  const temp = `${file}.tmp`;
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(temp, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  await fs.rename(temp, file);
}

async function mapLimit<T, U>(items: T[], concurrency: number, mapper: (item: T, index: number) => Promise<U>): Promise<U[]> {
  const results = new Array<U>(items.length);
  let cursor = 0;
  async function worker(): Promise<void> {
    while (true) {
      const index = cursor++;
      if (index >= items.length) return;
      results[index] = await mapper(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => worker()));
  return results;
}

interface DiscoverySpec {
  provider: Provider;
  host: string;
  index: string;
  pages: number;
  maxPerPage: number;
}

interface StoredDiscoverySpec {
  provider: Provider;
  host: string;
  crawl: string;
  surtPrefix?: string;
}

interface ZipnumBlock {
  filename: string;
  offset: number;
  length: number;
}

const DISCOVERY_SPECS: DiscoverySpec[] = [
  { provider: 'greenhouse', host: 'job-boards.greenhouse.io', index: 'CC-MAIN-2026-30', pages: 23, maxPerPage: 110 },
  { provider: 'greenhouse', host: 'boards.greenhouse.io', index: 'CC-MAIN-2026-30', pages: 5, maxPerPage: 130 },
  { provider: 'ashby', host: 'jobs.ashbyhq.com', index: 'CC-MAIN-2026-30', pages: 8, maxPerPage: 170 },
  { provider: 'smartrecruiters', host: 'jobs.smartrecruiters.com', index: 'CC-MAIN-2026-30', pages: 3, maxPerPage: 450 },
  { provider: 'workable', host: 'apply.workable.com', index: 'CC-MAIN-2026-30', pages: 5, maxPerPage: 260 },
  { provider: 'jobvite', host: 'jobs.jobvite.com', index: 'CC-MAIN-2026-30', pages: 6, maxPerPage: 300 },
  { provider: 'lever', host: 'jobs.lever.co', index: 'CC-MAIN-2025-05', pages: 7, maxPerPage: 280 },
  { provider: 'lever', host: 'jobs.eu.lever.co', index: 'CC-MAIN-2026-30', pages: 1, maxPerPage: 350 },
];

const STORED_DISCOVERY_SPECS: StoredDiscoverySpec[] = [
  { provider: 'greenhouse', host: 'job-boards.greenhouse.io', crawl: 'CC-MAIN-2026-30' },
  { provider: 'greenhouse', host: 'boards.greenhouse.io', crawl: 'CC-MAIN-2026-30' },
  { provider: 'ashby', host: 'jobs.ashbyhq.com', crawl: 'CC-MAIN-2026-30' },
  { provider: 'smartrecruiters', host: 'jobs.smartrecruiters.com', crawl: 'CC-MAIN-2026-30' },
  { provider: 'workable', host: 'apply.workable.com', crawl: 'CC-MAIN-2026-30' },
  { provider: 'jobvite', host: 'jobs.jobvite.com', crawl: 'CC-MAIN-2026-30' },
  { provider: 'jobvite', host: 'jobs.jobvite.com', crawl: 'CC-MAIN-2026-25' },
  { provider: 'jobvite', host: 'jobs.jobvite.com', crawl: 'CC-MAIN-2025-05' },
  { provider: 'lever', host: 'jobs.lever.co', crawl: 'CC-MAIN-2025-05' },
  { provider: 'lever', host: 'jobs.eu.lever.co', crawl: 'CC-MAIN-2025-05' },
  { provider: 'workday', host: 'myworkdayjobs.com', crawl: 'CC-MAIN-2026-30', surtPrefix: 'com,myworkdayjobs,' },
];

const BREEZY_GENERIC_TENANTS = new Set([
  'acme', 'admin', 'api', 'app', 'apply', 'assets', 'auth', 'breezy', 'careers', 'cdn',
  'demo', 'dev', 'docs', 'example', 'help', 'jobs', 'localhost', 'login', 'qa', 'sample',
  'sandbox', 'staging', 'static', 'status', 'support', 'test', 'testing', 'uat', 'www',
]);

function breezyTenant(raw: string): string | null {
  const tenant = raw.trim().toLowerCase();
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(tenant) || BREEZY_GENERIC_TENANTS.has(tenant)) return null;
  if (/^(?:acme|demo|dev|example|qa|sample|sandbox|staging|test|testing|uat)(?:-?\d+)?$/.test(tenant)) return null;
  if (/^(?:demo|example|sample|sandbox|test|testing)-/.test(tenant)) return null;
  return tenant;
}

function discoveredTenant(provider: Provider, parsed: URL): string | null {
  if (provider === 'breezy') {
    const match = /^([a-z0-9-]+)\.breezy\.hr$/i.exec(parsed.hostname);
    return match ? breezyTenant(match[1]) : null;
  }
  const segments = parsed.pathname.split('/').filter(Boolean).map((segment) => {
    try {
      return decodeURIComponent(segment);
    } catch {
      return '';
    }
  });
  let tenant = segments[0] ?? '';
  if (provider === 'jobvite') {
    if (parsed.hostname.toLowerCase() !== 'jobs.jobvite.com') return null;
    tenant = normalized(tenant) === 'careers' ? segments[1] ?? '' : tenant;
    if (new Set(['__assets__', 'api', 'apply', 'career', 'careers', 'careersite', 'common', 'job', 'jobs', 'robots.txt', 'support']).has(tenant.toLowerCase())) return null;
  }
  return /^[A-Za-z0-9._-]{1,160}$/.test(tenant) && tenant !== 'robots.txt' ? tenant : null;
}

async function discoverCdxPage(spec: DiscoverySpec, page: number): Promise<string[]> {
  const query = new URL(`https://index.commoncrawl.org/${spec.index}-index`);
  query.searchParams.set('url', `${spec.host}/*`);
  query.searchParams.set('output', 'json');
  query.searchParams.append('filter', 'status:200');
  query.searchParams.set('collapse', 'urlkey');
  query.searchParams.set('fl', 'url');
  query.searchParams.set('page', String(page));
  query.searchParams.set('pageSize', '1');
  return await new Promise<string[]>((resolve) => {
    const tenants = new Set<string>();
    const child = spawn('curl', [
      '-fsSL', '--retry', '4', '--retry-delay', '3', '--retry-all-errors', '--max-time', '900', query.toString(),
    ], { stdio: ['ignore', 'pipe', 'ignore'] });
    let buffer = '';
    let settled = false;
    const finish = (): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (!child.killed) child.kill('SIGTERM');
      resolve([...tenants]);
    };
    const consume = (line: string): void => {
      try {
        const record = JSON.parse(line) as { url?: string };
        if (!record.url) return;
        const parsed = new URL(record.url);
        const tenant = discoveredTenant(spec.provider, parsed);
        if (tenant) tenants.add(tenant);
        if (tenants.size >= spec.maxPerPage) finish();
      } catch {
        // Ignore malformed crawl-index records.
      }
    };
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      buffer += chunk;
      let newline = buffer.indexOf('\n');
      while (newline >= 0 && !settled) {
        consume(buffer.slice(0, newline));
        buffer = buffer.slice(newline + 1);
        newline = buffer.indexOf('\n');
      }
    });
    child.on('close', () => {
      if (buffer.trim()) consume(buffer.trim());
      finish();
    });
    child.on('error', finish);
    const timer = setTimeout(finish, 16 * 60_000);
  });
}

function clusterIndexFile(crawl: string): string {
  const key = `JOB_CC_CLUSTER_${crawl.replaceAll('-', '_')}`;
  return process.env[key] ?? `/private/tmp/${crawl}-cluster.idx`;
}

async function ensureClusterIndex(crawl: string): Promise<string> {
  const file = clusterIndexFile(crawl);
  try {
    if ((await fs.stat(file)).size > 1_000_000) return file;
  } catch {
    // Download the public secondary index below.
  }
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.tmp`;
  const url = `https://data.commoncrawl.org/cc-index/collections/${crawl}/indexes/cluster.idx`;
  console.log(`Downloading Common Crawl secondary index ${crawl}...`);
  const downloaded = await new Promise<boolean>((resolve) => {
    const child = spawn('curl', [
      '-fsSL', '--retry', '4', '--retry-delay', '3', '--retry-all-errors', '--max-time', '1200', '-o', temporary, url,
    ], { stdio: ['ignore', 'ignore', 'ignore'] });
    let settled = false;
    const timer = setTimeout(() => {
      if (!child.killed) child.kill('SIGTERM');
      if (!settled) {
        settled = true;
        resolve(false);
      }
    }, 21 * 60_000);
    child.on('close', (code) => {
      clearTimeout(timer);
      if (!settled) {
        settled = true;
        resolve(code === 0);
      }
    });
    child.on('error', () => {
      clearTimeout(timer);
      if (!settled) {
        settled = true;
        resolve(false);
      }
    });
  });
  if (!downloaded) throw new Error(`Unable to download Common Crawl secondary index for ${crawl}`);
  await fs.rename(temporary, file);
  return file;
}

function parseZipnumBlock(line: string): { key: string; block: ZipnumBlock } | null {
  const fields = line.split('\t');
  if (fields.length < 4) return null;
  const timestampSeparator = fields[0].lastIndexOf(' ');
  const key = timestampSeparator > 0 ? fields[0].slice(0, timestampSeparator) : fields[0];
  const offset = Number(fields[2]);
  const length = Number(fields[3]);
  if (!key || !fields[1] || !Number.isSafeInteger(offset) || !Number.isSafeInteger(length) || offset < 0 || length <= 0) return null;
  return { key, block: { filename: fields[1], offset, length } };
}

function surtHostPrefix(host: string): string {
  return `${host.toLowerCase().split('.').reverse().join(',')})/`;
}

async function blocksForStoredSpecs(crawl: string, specs: StoredDiscoverySpec[]): Promise<Map<string, ZipnumBlock[]>> {
  const clusterFile = await ensureClusterIndex(crawl);
  const states = new Map(specs.map((spec) => [spec.host, {
    prefix: spec.surtPrefix ?? surtHostPrefix(spec.host),
    started: false,
    done: false,
    blocks: [] as ZipnumBlock[],
  }]));
  const stream = createInterface({ input: createReadStream(clusterFile, { encoding: 'utf8' }), crlfDelay: Infinity });
  let previous: ZipnumBlock | null = null;
  for await (const line of stream) {
    const parsed = parseZipnumBlock(line);
    if (!parsed) continue;
    for (const state of states.values()) {
      if (state.done) continue;
      if (!state.started && parsed.key >= state.prefix) {
        state.started = true;
        if (previous) state.blocks.push(previous);
      }
      if (!state.started) continue;
      if (parsed.key >= `${state.prefix}\uffff`) {
        state.done = true;
      } else {
        state.blocks.push(parsed.block);
      }
    }
    previous = parsed.block;
    if ([...states.values()].every((state) => state.done)) break;
  }
  return new Map([...states.entries()].map(([host, state]) => {
    const unique = new Map(state.blocks.map((block) => [`${block.filename}:${block.offset}`, block]));
    return [host, [...unique.values()]];
  }));
}

async function readStoredIndexBlock(crawl: string, block: ZipnumBlock): Promise<string> {
  const start = block.offset;
  const end = block.offset + block.length - 1;
  const url = `https://data.commoncrawl.org/cc-index/collections/${crawl}/indexes/${block.filename}`;
  const response = await fetchResponse(url, { headers: { range: `bytes=${start}-${end}`, accept: 'application/octet-stream' } }, 4);
  if (!response || response.status !== 206) {
    await response?.body?.cancel();
    throw new Error(`Common Crawl range fetch failed: ${block.filename} ${start}-${end} (${response?.status ?? 'network'})`);
  }
  const compressed = Buffer.from(await response.arrayBuffer());
  if (compressed.length !== block.length) throw new Error(`Common Crawl range length mismatch for ${block.filename}:${start}`);
  return gunzipSync(compressed).toString('utf8');
}

async function discoverFromStoredIndex(specs: StoredDiscoverySpec[]): Promise<Record<Provider, string[]>> {
  const collected: Record<Provider, Set<string>> = {
    ashby: new Set(), breezy: new Set(), greenhouse: new Set(), jobvite: new Set(), lever: new Set(), recruitee: new Set(),
    smartrecruiters: new Set(), workable: new Set(), workday: new Set(),
  };
  const byCrawl = new Map<string, StoredDiscoverySpec[]>();
  for (const spec of specs) byCrawl.set(spec.crawl, [...(byCrawl.get(spec.crawl) ?? []), spec]);
  for (const [crawl, crawlSpecs] of byCrawl) {
    const blocksByHost = await blocksForStoredSpecs(crawl, crawlSpecs);
    for (const spec of crawlSpecs) {
      const blocks = blocksByHost.get(spec.host) ?? [];
      console.log(`Reading ${blocks.length} Common Crawl index blocks for ${spec.host}...`);
      const decodedBlocks = await mapLimit(blocks, 8, (block) => readStoredIndexBlock(crawl, block));
      for (const decoded of decodedBlocks) {
        for (const line of decoded.split('\n')) {
          const jsonStart = line.indexOf('{');
          if (jsonStart < 0) continue;
          try {
            const record = JSON.parse(line.slice(jsonStart)) as { url?: string; status?: string };
            if (!record.url || (record.status && record.status !== '200')) continue;
            const parsed = new URL(record.url);
            if (spec.provider === 'workday') {
              const hostname = parsed.hostname.toLowerCase();
              if (!hostname.endsWith('.myworkdayjobs.com')) continue;
              const segments = parsed.pathname.split('/').filter(Boolean);
              const withoutLocale = /^[a-z]{2}(?:-[a-z]{2})?$/i.test(segments[0] ?? '') ? segments.slice(1) : segments;
              const site = withoutLocale[0] ?? '';
              if (!site || !withoutLocale.some((segment) => /^(?:job|details)$/i.test(segment))) continue;
              const tenant = hostname.split('.')[0];
              if (/^[a-z0-9-]{1,100}$/i.test(tenant) && /^[a-z0-9._-]{1,160}$/i.test(site)) {
                collected.workday.add(`${hostname}|${tenant}|${site}`);
              }
              continue;
            }
            if (parsed.hostname.toLowerCase() !== spec.host) continue;
            const tenant = discoveredTenant(spec.provider, parsed);
            if (tenant) collected[spec.provider].add(tenant);
          } catch {
            // Ignore malformed CDXJ lines and URLs.
          }
        }
      }
      console.log(`  ${spec.host}: ${collected[spec.provider].size} ${spec.provider} tenants so far`);
    }
  }
  return Object.fromEntries(Object.entries(collected).map(([provider, tenants]) => [provider, [...tenants].sort()])) as Record<Provider, string[]>;
}

async function discoverTenants(): Promise<Record<Provider, string[]>> {
  const existing = await readJsonFile<Partial<Record<Provider, string[]>> | null>(DISCOVERY_JSON, null);
  const rawBreezyTenants = await readJsonFile<unknown>(BREEZY_TENANTS_JSON, []);
  const localBreezyTenants = Array.isArray(rawBreezyTenants)
    ? rawBreezyTenants.map((value) => typeof value === 'string' ? breezyTenant(value) : null)
      .filter((value): value is string => Boolean(value))
    : [];
  if (existing && !args.has('--refresh-discovery') && !args.has('--stored-discovery')) {
    console.log(`Reusing discovery cache: ${DISCOVERY_JSON}`);
    return {
      ashby: existing.ashby ?? [], breezy: [...new Set([...(existing.breezy ?? []), ...localBreezyTenants])].sort(),
      greenhouse: existing.greenhouse ?? [], jobvite: existing.jobvite ?? [],
      lever: existing.lever ?? [], recruitee: existing.recruitee ?? [], smartrecruiters: existing.smartrecruiters ?? [], workable: existing.workable ?? [],
      workday: existing.workday ?? [],
    };
  }
  const collected: Record<Provider, Set<string>> = {
    ashby: new Set(['Cohere', ...(!args.has('--reset-discovery') ? existing?.ashby ?? [] : [])]),
    breezy: new Set([
      'andrews-senior-care', 'black-mcdonald-limited', 'eq3-ltd', 'ino-ca', 'murphy-s-pharmacies',
      ...localBreezyTenants,
      ...(!args.has('--reset-discovery') ? existing?.breezy ?? [] : []),
    ]),
    greenhouse: new Set(!args.has('--reset-discovery') ? existing?.greenhouse ?? [] : []),
    jobvite: new Set(!args.has('--reset-discovery') ? existing?.jobvite ?? [] : []),
    lever: new Set(['spotify', ...(!args.has('--reset-discovery') ? existing?.lever ?? [] : [])]),
    recruitee: new Set(['adeleexpressfr', 'ferpalinfrastructure', 'petalmd', ...(!args.has('--reset-discovery') ? existing?.recruitee ?? [] : [])]),
    smartrecruiters: new Set(['CFMontreal', ...(!args.has('--reset-discovery') ? existing?.smartrecruiters ?? [] : [])]),
    workable: new Set([
      'prosapient', 'fiscal-ai', 'prophix', 'starling-bank', 'csncollision',
      ...(!args.has('--reset-discovery') ? existing?.workable ?? [] : []),
    ]),
    workday: new Set(!args.has('--reset-discovery') ? existing?.workday ?? [] : []),
  };
  if (args.has('--stored-discovery')) {
    const stored = await discoverFromStoredIndex(STORED_DISCOVERY_SPECS);
    for (const [provider, tenants] of Object.entries(stored) as [Provider, string[]][]) {
      for (const tenant of tenants) collected[provider].add(tenant);
    }
  } else {
    for (const spec of DISCOVERY_SPECS) {
      console.log(`Discovering ${spec.provider} tenants from ${spec.index} (${spec.pages} index pages)...`);
      const pages = Array.from({ length: spec.pages }, (_, index) => index);
      const results = await mapLimit(pages, 2, async (page) => {
        const tenants = await discoverCdxPage(spec, page);
        console.log(`  ${spec.host} page ${page + 1}/${spec.pages}: ${tenants.length} tenants`);
        return tenants;
      });
      for (const tenants of results) for (const tenant of tenants) collected[spec.provider].add(tenant);
    }
  }
  const output = Object.fromEntries(Object.entries(collected).map(([provider, tenants]) => {
    const sorted = [...tenants].sort();
    if (provider !== 'workday') return [provider, sorted];
    const unique = new Map<string, string>();
    for (const tenant of sorted) if (!unique.has(tenant.toLowerCase())) unique.set(tenant.toLowerCase(), tenant);
    return [provider, [...unique.values()]];
  })) as Record<Provider, string[]>;
  await writeJsonFile(DISCOVERY_JSON, output);
  console.log('Discovery counts:', Object.fromEntries(Object.entries(output).map(([key, value]) => [key, value.length])));
  return output;
}

function titleFromHtml(html: string): string | null {
  const match = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  return match ? cleanPlainText(match[1]) : null;
}

function websiteKey(raw: string): string {
  try {
    return new URL(raw).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

function chooseExternalWebsite(urls: string[], companyName: string, tenant: string): string | null {
  const genericCompanyTokens = new Set([
    'canada', 'canadian', 'company', 'corporation', 'corp', 'group', 'holdings', 'incorporated',
    'international', 'limited', 'partnership', 'services', 'technologies', 'technology',
  ]);
  const companyTokens = normalized(companyName)
    .split(' ')
    .filter((token) => token.length >= 4 && !genericCompanyTokens.has(token));
  const tenantToken = normalized(tenant).replaceAll(' ', '');
  const ranked = urls
    .map((raw, index) => {
      const url = explicitExternalWebsite(raw);
      if (!url) return null;
      const rawHost = new URL(url).hostname.toLowerCase();
      const host = normalized(rawHost).replaceAll(' ', '');
      let score = 0;
      const hostLabels = rawHost.split('.').map((label) => normalized(label).replaceAll(' ', ''));
      if ((tenantToken.length >= 3 || (tenantToken.length >= 2 && /\d/.test(tenantToken))) && hostLabels.includes(tenantToken)) score += 12;
      else if (tenantToken.length >= 4 && host.includes(tenantToken)) score += 12;
      for (const token of companyTokens) if (host.includes(token)) score += 6;
      if (/careers?|jobs?|about/i.test(new URL(url).pathname)) score += 2;
      return { url, score, index };
    })
    .filter((item): item is { url: string; score: number; index: number } => Boolean(item))
    .sort((a, b) => b.score - a.score || a.index - b.index);
  if (!ranked.length || ranked[0].score < 6) return null;
  return ranked[0].url;
}

function extractAshbyBranding(html: string): { companyName: string; website: string } | null {
  const companyName = titleFromHtml(html)?.replace(/\s+Jobs\s*$/i, '').trim();
  const websiteMatch = /"publicWebsite":"([^"]+)"/.exec(html);
  const website = websiteMatch ? explicitExternalWebsite(websiteMatch[1]) : null;
  if (!companyName || !website) return null;
  return { companyName, website };
}

function extractLeverBranding(html: string): { companyName: string; website: string } | null {
  const companyName = titleFromHtml(html)?.replace(/^Careers (?:at|with)\s+/i, '').replace(/\s+Jobs\s*$/i, '').trim();
  if (!companyName) return null;
  const footerMatches = [...html.matchAll(/<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)]
    .filter((match) => /(home page|company website|careers home)/i.test(cleanPlainText(match[2])))
    .map((match) => match[1]);
  const website = footerMatches.map(explicitExternalWebsite).find((value): value is string => Boolean(value)) ?? null;
  return website ? { companyName, website } : null;
}

function extractSmartRecruitersBranding(html: string, fallbackName: string): { companyName: string; website: string } | null {
  const companyName = titleFromHtml(html)?.replace(/^Careers at\s+/i, '').trim() || fallbackName;
  const homePageLinks = [...html.matchAll(/<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)]
    .filter((match) => /^home page$/i.test(cleanPlainText(match[2])))
    .map((match) => match[1]);
  const website = homePageLinks.map(explicitExternalWebsite).find((value): value is string => Boolean(value)) ?? null;
  return website ? { companyName, website } : null;
}

function extractWorkableBranding(llms: string): { companyName: string; website: string } | null {
  const companyName = /^#\s+(.+?)\s+Careers\s*$/mi.exec(llms)?.[1]?.trim();
  const websiteRaw = /\[Company website\]\((https?:\/\/[^)]+)\)/i.exec(llms)?.[1];
  if (!companyName || !websiteRaw) return null;
  const website = explicitExternalWebsite(websiteRaw);
  return website ? { companyName, website } : null;
}

function ashbyLocation(job: Record<string, unknown>): LocationMatch | null {
  const candidates: Array<Record<string, unknown>> = [];
  if (job.address && typeof job.address === 'object') candidates.push(job.address as Record<string, unknown>);
  if (Array.isArray(job.secondaryLocations)) {
    for (const secondary of job.secondaryLocations) {
      if (secondary && typeof secondary === 'object' && (secondary as Record<string, unknown>).address) {
        candidates.push((secondary as Record<string, unknown>).address as Record<string, unknown>);
      }
    }
  }
  for (const address of candidates) {
    const postal = (address.postalAddress ?? address) as Record<string, unknown>;
    const location = structuredCanadianLocation(postal.addressLocality, postal.addressRegion, postal.addressCountry);
    if (location) return location;
  }
  return null;
}

function ashbyEmployment(raw: unknown): { value: EmploymentType; evidence: string } | null {
  const value = normalized(String(raw ?? ''));
  if (value === 'fulltime' || value === 'full time') return { value: 'FULL_TIME', evidence: `Ashby employmentType=${String(raw)}` };
  if (value === 'parttime' || value === 'part time') return { value: 'PART_TIME', evidence: `Ashby employmentType=${String(raw)}` };
  if (value === 'contract' || value === 'temporary') return { value: 'CONTRACT', evidence: `Ashby employmentType=${String(raw)}` };
  if (value === 'intern' || value === 'internship') return { value: 'INTERNSHIP', evidence: `Ashby employmentType=${String(raw)}` };
  return null;
}

function ashbyArrangement(job: Record<string, unknown>): { value: WorkArrangement; evidence: string } | null {
  const raw = normalized(String(job.workplaceType ?? ''));
  if (raw === 'remote') return { value: 'REMOTE', evidence: 'Ashby workplaceType=Remote' };
  if (raw === 'hybrid') return { value: 'HYBRID', evidence: 'Ashby workplaceType=Hybrid' };
  if (raw === 'onsite' || raw === 'on site') return { value: 'ONSITE', evidence: 'Ashby workplaceType=OnSite' };
  if (job.isRemote === true) return { value: 'REMOTE', evidence: 'Ashby isRemote=true' };
  return null;
}

function ashbySalary(job: Record<string, unknown>): SalaryMatch {
  const described = (): SalaryMatch => parseSalaryText(String(job.descriptionPlain ?? ''));
  if (job.shouldDisplayCompensationOnJobPostings === false) return described();
  const compensation = job.compensation as Record<string, unknown> | undefined;
  const components = Array.isArray(compensation?.summaryComponents) ? compensation.summaryComponents as Array<Record<string, unknown>> : [];
  const salaryComponents = components.filter((component) => normalized(String(component.compensationType ?? '')) === 'salary'
    && normalized(String(component.currencyCode ?? '')) === 'cad');
  if (salaryComponents.length !== 1) return described();
  const component = salaryComponents[0];
  const min = Number(component.minValue);
  const max = component.maxValue == null ? '' : Number(component.maxValue);
  const interval = normalized(String(component.interval ?? ''));
  const period: SalaryPeriod | '' = interval.includes('hour') ? 'HOURLY' : interval.includes('month') ? 'MONTHLY' : interval.includes('year') ? 'YEARLY' : '';
  if (!Number.isFinite(min) || (max !== '' && (!Number.isFinite(max) || max < min)) || !period) return described();
  return { salaryMin: min, salaryMax: max, salaryPeriod: period };
}

async function collectAshby(tenant: string): Promise<Candidate[]> {
  const apiUrl = `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(tenant)}?includeCompensation=true`;
  const payload = await fetchJson<{ jobs?: Array<Record<string, unknown>> }>(apiUrl);
  if (!payload?.jobs?.length) return [];
  const possible = payload.jobs.filter((job) => job.isListed !== false && ashbyLocation(job));
  if (!possible.length) return [];
  const boardUrl = `https://jobs.ashbyhq.com/${encodeURIComponent(tenant)}`;
  const board = await fetchText(boardUrl);
  if (!board) return [];
  const branding = extractAshbyBranding(board.text);
  if (!branding) return [];
  const rows: Candidate[] = [];
  for (const job of possible) {
    if (rows.length >= 8) break;
    const location = ashbyLocation(job);
    const employment = ashbyEmployment(job.employmentType);
    const arrangement = ashbyArrangement(job);
    const description = cleanPlainText(String(job.descriptionPlain ?? job.descriptionHtml ?? ''));
    const category = classifyCategory(String(job.title ?? ''), `${String(job.department ?? '')} ${String(job.team ?? '')}`, description);
    const sourceUrl = String(job.jobUrl ?? '');
    const applyUrl = String(job.applyUrl ?? '');
    if (!location || !employment || !arrangement || !category || !sourceUrl || !applyUrl) continue;
    const salary = ashbySalary(job);
    const candidate = makeCandidate({
      title: String(job.title ?? ''), companyName: branding.companyName, companyWebsite: branding.website,
      description, category, employmentType: employment.value, workArrangement: arrangement.value,
      city: location.city, province: location.province, ...salary, applyUrl, applyEmail: '', sourceUrl,
      audit: {
        provider: 'ashby', tenant, jobId: String(job.id ?? sourceUrl), companyWebsiteEvidence: boardUrl,
        employmentEvidence: employment.evidence, arrangementEvidence: arrangement.evidence,
        listedAtCollection: job.isListed !== false, collectedAt: new Date().toISOString(),
      },
    });
    if (candidate) rows.push(candidate);
  }
  return rows;
}

function leverEmployment(raw: unknown): { value: EmploymentType; evidence: string } | null {
  const mapped = employmentFromText(String(raw ?? ''));
  return mapped ? { ...mapped, evidence: `Lever commitment=${String(raw)}` } : null;
}

function leverArrangement(raw: unknown): { value: WorkArrangement; evidence: string } | null {
  const value = normalized(String(raw ?? ''));
  if (value === 'remote') return { value: 'REMOTE', evidence: `Lever workplaceType=${String(raw)}` };
  if (value === 'hybrid') return { value: 'HYBRID', evidence: `Lever workplaceType=${String(raw)}` };
  if (value === 'on site' || value === 'onsite') return { value: 'ONSITE', evidence: `Lever workplaceType=${String(raw)}` };
  return null;
}

function leverDescription(job: Record<string, unknown>): string {
  const parts = [String(job.descriptionPlain ?? job.descriptionBodyPlain ?? '')];
  if (Array.isArray(job.lists)) {
    for (const list of job.lists as Array<Record<string, unknown>>) {
      parts.push(String(list.text ?? ''), cleanPlainText(String(list.content ?? '')));
    }
  }
  parts.push(String(job.additionalPlain ?? ''));
  return cleanPlainText(parts.filter(Boolean).join('\n\n'));
}

function leverLocation(job: Record<string, unknown>): LocationMatch | null {
  const categories = (job.categories ?? {}) as Record<string, unknown>;
  const country = normalized(String(job.country ?? ''));
  if (country && country !== 'canada' && country !== 'ca') return null;
  const entries = [categories.location, ...(Array.isArray(categories.allLocations) ? categories.allLocations : [])]
    .map((value) => String(value ?? ''))
    .filter(Boolean);
  for (const entry of entries) {
    const location = unstructuredCanadianLocation(entry, country === 'canada' || country === 'ca');
    if (location) return location;
  }
  return null;
}

function structuredSalary(raw: unknown): SalaryMatch | null {
  if (!raw || typeof raw !== 'object') return null;
  const range = raw as Record<string, unknown>;
  const currency = normalized(String(range.currency ?? range.currencyCode ?? ''));
  if (currency !== 'cad') return null;
  const min = Number(range.min ?? range.minimum ?? range.minValue);
  const rawMax = range.max ?? range.maximum ?? range.maxValue;
  const max = rawMax == null || rawMax === '' ? '' : Number(rawMax);
  const interval = normalized(String(range.interval ?? range.period ?? range.unit ?? ''));
  const salaryPeriod: SalaryPeriod | '' = interval.includes('hour') ? 'HOURLY' : interval.includes('month') ? 'MONTHLY' : interval.includes('year') ? 'YEARLY' : '';
  if (!Number.isFinite(min) || (max !== '' && (!Number.isFinite(max) || max < min)) || !salaryPeriod) return null;
  return { salaryMin: min, salaryMax: max, salaryPeriod };
}

async function collectLever(tenant: string): Promise<Candidate[]> {
  let apiHost = 'api.lever.co';
  let boardHost = 'jobs.lever.co';
  let jobs = await fetchJson<Array<Record<string, unknown>>>(`https://${apiHost}/v0/postings/${encodeURIComponent(tenant)}?mode=json`);
  if (!Array.isArray(jobs)) {
    apiHost = 'api.eu.lever.co';
    boardHost = 'jobs.eu.lever.co';
    jobs = await fetchJson<Array<Record<string, unknown>>>(`https://${apiHost}/v0/postings/${encodeURIComponent(tenant)}?mode=json`);
  }
  if (!Array.isArray(jobs) || !jobs.length) return [];
  const possible = jobs.filter((job) => leverLocation(job));
  if (!possible.length) return [];
  const boardUrl = `https://${boardHost}/${encodeURIComponent(tenant)}`;
  const board = await fetchText(boardUrl);
  if (!board) return [];
  const branding = extractLeverBranding(board.text);
  if (!branding) return [];
  const rows: Candidate[] = [];
  for (const job of possible) {
    if (rows.length >= 8) break;
    const categories = (job.categories ?? {}) as Record<string, unknown>;
    const location = leverLocation(job);
    const employment = leverEmployment(categories.commitment);
    const arrangement = leverArrangement(job.workplaceType);
    const description = leverDescription(job);
    const category = classifyCategory(String(job.text ?? ''), `${String(categories.department ?? '')} ${String(categories.team ?? '')}`, description);
    const sourceUrl = String(job.hostedUrl ?? '');
    const applyUrl = String(job.applyUrl ?? '');
    if (!location || !employment || !arrangement || !category || !sourceUrl || !applyUrl) continue;
    const salary = structuredSalary(job.salaryRange) ?? parseSalaryText(`${String(job.salaryDescription ?? '')}\n${description}`);
    const candidate = makeCandidate({
      title: String(job.text ?? ''), companyName: branding.companyName, companyWebsite: branding.website,
      description, category, employmentType: employment.value, workArrangement: arrangement.value,
      city: location.city, province: location.province, ...salary, applyUrl, applyEmail: '', sourceUrl,
      audit: {
        provider: 'lever', tenant, jobId: String(job.id ?? sourceUrl), companyWebsiteEvidence: boardUrl,
        employmentEvidence: employment.evidence, arrangementEvidence: arrangement.evidence,
        listedAtCollection: true, collectedAt: new Date().toISOString(),
      },
    });
    if (candidate) rows.push(candidate);
  }
  return rows;
}

function smartRecruitersEmployment(raw: unknown): { value: EmploymentType; evidence: string } | null {
  const record = (raw ?? {}) as Record<string, unknown>;
  const text = `${String(record.id ?? '')} ${String(record.label ?? '')}`;
  const mapped = employmentFromText(text);
  return mapped ? { ...mapped, evidence: `SmartRecruiters typeOfEmployment=${text.trim()}` } : null;
}

function smartRecruitersArrangement(location: Record<string, unknown>): { value: WorkArrangement; evidence: string } | null {
  if (location.hybrid === true) return { value: 'HYBRID', evidence: 'SmartRecruiters location.hybrid=true' };
  if (location.remote === true) return { value: 'REMOTE', evidence: 'SmartRecruiters location.remote=true' };
  if (location.remote === false && location.hybrid === false) return { value: 'ONSITE', evidence: 'SmartRecruiters location.remote=false and hybrid=false' };
  return null;
}

async function collectSmartRecruiters(tenant: string): Promise<Candidate[]> {
  const listUrl = `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(tenant)}/postings?limit=100&country=ca`;
  const listing = await fetchJson<{ content?: Array<Record<string, unknown>> }>(listUrl);
  const jobs = listing?.content ?? [];
  if (!jobs.length) return [];
  const fallbackName = String(((jobs[0].company ?? {}) as Record<string, unknown>).name ?? tenant);
  const boardUrl = `https://careers.smartrecruiters.com/${encodeURIComponent(tenant)}`;
  const board = await fetchText(boardUrl);
  if (!board) return [];
  const branding = extractSmartRecruitersBranding(board.text, fallbackName);
  if (!branding) return [];
  const rows: Candidate[] = [];
  for (const summary of jobs) {
    if (rows.length >= 8) break;
    const detailUrl = String(summary.ref ?? '');
    if (!detailUrl.startsWith('https://api.smartrecruiters.com/')) continue;
    const detail = await fetchJson<Record<string, unknown>>(detailUrl);
    if (!detail) continue;
    const locationRecord = (detail.location ?? summary.location ?? {}) as Record<string, unknown>;
    const location = structuredCanadianLocation(locationRecord.city, locationRecord.region, locationRecord.country);
    const employment = smartRecruitersEmployment(detail.typeOfEmployment ?? summary.typeOfEmployment);
    const arrangement = smartRecruitersArrangement(locationRecord);
    const sections = (((detail.jobAd ?? {}) as Record<string, unknown>).sections ?? {}) as Record<string, Record<string, unknown>>;
    const description = cleanPlainText(Object.values(sections).map((section) => `${String(section.title ?? '')}\n${String(section.text ?? '')}`).join('\n\n'));
    const functionLabel = String(((detail.function ?? summary.function ?? {}) as Record<string, unknown>).label ?? '');
    const category = classifyCategory(String(detail.name ?? summary.name ?? ''), functionLabel, description);
    const applyUrl = String(detail.applyUrl ?? '');
    if (!location || !employment || !arrangement || !category || !applyUrl) continue;
    const salary = structuredSalary(detail.compensation) ?? parseSalaryText(description);
    const candidate = makeCandidate({
      title: String(detail.name ?? summary.name ?? ''), companyName: branding.companyName, companyWebsite: branding.website,
      description, category, employmentType: employment.value, workArrangement: arrangement.value,
      city: location.city, province: location.province, ...salary, applyUrl, applyEmail: '', sourceUrl: applyUrl,
      audit: {
        provider: 'smartrecruiters', tenant, jobId: String(detail.id ?? summary.id ?? applyUrl), companyWebsiteEvidence: boardUrl,
        employmentEvidence: employment.evidence, arrangementEvidence: arrangement.evidence,
        listedAtCollection: true, collectedAt: new Date().toISOString(),
      },
    });
    if (candidate) rows.push(candidate);
  }
  return rows;
}

interface WorkableJobSummary {
  title: string;
  department: string;
  location: string;
  type: string;
  salary: string;
  posted: string;
  detailUrl: string;
}

function parseWorkableJobsMarkdown(markdown: string): WorkableJobSummary[] {
  const jobs: WorkableJobSummary[] = [];
  const pattern = /^\|\s*(.*?)\s*\|\s*(.*?)\s*\|\s*(.*?)\s*\|\s*(.*?)\s*\|\s*(.*?)\s*\|\s*(.*?)\s*\|\s*\[View\]\((https?:\/\/[^)]+)\)\s*\|$/gm;
  for (const match of markdown.matchAll(pattern)) {
    if (normalized(match[1]) === 'title') continue;
    jobs.push({ title: match[1], department: match[2], location: match[3], type: match[4], salary: match[5], posted: match[6], detailUrl: match[7] });
  }
  return jobs;
}

function workableArrangement(detail: string, location: string): { value: WorkArrangement; evidence: string } | null {
  const workplace = /\*\*Workplace:\*\*\s*([^\n]+)/i.exec(detail)?.[1] ?? '';
  const mapped = arrangementFromText(`${workplace} ${location}`);
  return mapped ? { ...mapped, evidence: `Workable workplace=${workplace || location}` } : null;
}

async function collectWorkable(tenant: string): Promise<Candidate[]> {
  const boardUrl = `https://apply.workable.com/${encodeURIComponent(tenant)}/`;
  const [llms, jobsMarkdown] = await Promise.all([
    fetchText(`${boardUrl}llms.txt`),
    fetchText(`${boardUrl}jobs.md`),
  ]);
  if (!llms || !jobsMarkdown) return [];
  const branding = extractWorkableBranding(llms.text);
  if (!branding) return [];
  const possible = parseWorkableJobsMarkdown(jobsMarkdown.text).filter((job) => {
    return Boolean(unstructuredCanadianLocation(job.location));
  });
  const rows: Candidate[] = [];
  for (const summary of possible) {
    if (rows.length >= 8) break;
    const detail = await fetchText(summary.detailUrl);
    if (!detail) continue;
    const location = unstructuredCanadianLocation(summary.location);
    const employment = employmentFromText(summary.type);
    const arrangement = workableArrangement(detail.text, summary.location);
    const descriptionBody = detail.text.replace(/^#[^\n]+\n[\s\S]*?(?=^##\s+Description\s*$)/m, '');
    const description = markdownToPlain(descriptionBody);
    const category = classifyCategory(summary.title, summary.department, description);
    const applyUrl = /\[Apply at [^\]]+\]\((https?:\/\/[^)]+)\)/i.exec(detail.text)?.[1] ?? '';
    if (!location || !employment || !arrangement || !category || !applyUrl) continue;
    const salary = parseSalaryText(`${summary.salary}\n${description}`);
    const candidate = makeCandidate({
      title: summary.title, companyName: branding.companyName, companyWebsite: branding.website,
      description, category, employmentType: employment.value, workArrangement: arrangement.value,
      city: location.city, province: location.province, ...salary, applyUrl, applyEmail: '', sourceUrl: summary.detailUrl,
      audit: {
        provider: 'workable', tenant, jobId: summary.detailUrl.split('/').pop()?.replace(/\.md$/i, '') ?? summary.detailUrl,
        companyWebsiteEvidence: `${boardUrl}llms.txt`, employmentEvidence: `Workable type=${summary.type}`,
        arrangementEvidence: arrangement.evidence, listedAtCollection: true, collectedAt: new Date().toISOString(),
      },
    });
    if (candidate) rows.push(candidate);
  }
  return rows;
}

interface WorkdayBoard {
  hostname: string;
  tenant: string;
  site: string;
}

interface WorkdayListing {
  title?: string;
  externalPath?: string;
  locationsText?: string;
  postedOn?: string;
  bulletFields?: string[];
}

function parseWorkdayBoard(raw: string): WorkdayBoard | null {
  const [hostname, tenant, site] = raw.split('|');
  if (!hostname?.endsWith('.myworkdayjobs.com') || !/^[a-z0-9-]+$/i.test(tenant ?? '') || !/^[a-z0-9._-]+$/i.test(site ?? '')) return null;
  return { hostname, tenant, site };
}

async function workdaySearch(board: WorkdayBoard, appliedFacets: Record<string, string[]>, offset = 0, searchText = ''): Promise<Record<string, unknown> | null> {
  return fetchJson<Record<string, unknown>>(
    `https://${board.hostname}/wday/cxs/${encodeURIComponent(board.tenant)}/${encodeURIComponent(board.site)}/jobs`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ appliedFacets, limit: 20, offset, searchText }),
    },
    2,
  );
}

interface WorkdayFacetValue {
  parameter: string;
  id: string;
}

function findWorkdayCanadaFacet(raw: unknown, inheritedParameter = ''): WorkdayFacetValue | null {
  if (Array.isArray(raw)) {
    for (const value of raw) {
      const found = findWorkdayCanadaFacet(value, inheritedParameter);
      if (found) return found;
    }
    return null;
  }
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;
  const parameter = typeof record.facetParameter === 'string' ? record.facetParameter : inheritedParameter;
  if (normalized(String(record.descriptor ?? '')) === 'canada' && typeof record.id === 'string'
    && /^[A-Za-z0-9._-]{1,120}$/.test(parameter)) return { parameter, id: record.id };
  for (const value of Object.values(record)) {
    const found = findWorkdayCanadaFacet(value, parameter);
    if (found) return found;
  }
  return null;
}

function extractExplicitWebsiteEvidence(raw: string): string[] {
  const urls = extractUrls(raw);
  for (const match of raw.matchAll(/\bwww\.[a-z0-9][a-z0-9.-]*\.[a-z]{2,}(?:\/[a-z0-9._~:/?#[\]@!$&'()*+,;=%-]*)?/gi)) {
    urls.push(`https://${match[0].replace(/[),.;]+$/, '')}`);
  }
  return [...new Set(urls)];
}

function workdayLocation(info: Record<string, unknown>): LocationMatch | null {
  const country = (info.country ?? {}) as Record<string, unknown>;
  const requisition = (info.jobRequisitionLocation ?? {}) as Record<string, unknown>;
  const requisitionCountry = (requisition.country ?? {}) as Record<string, unknown>;
  const countryText = normalized(`${String(country.descriptor ?? '')} ${String(country.alpha2Code ?? '')} ${String(requisitionCountry.descriptor ?? '')} ${String(requisitionCountry.alpha2Code ?? '')}`);
  if (!/\b(?:canada|ca)\b/.test(countryText)) return null;
  const values = [requisition.descriptor, info.location, ...(Array.isArray(info.additionalLocations) ? info.additionalLocations : [])];
  for (const value of values) {
    const text = typeof value === 'object' && value ? String((value as Record<string, unknown>).descriptor ?? '') : String(value ?? '');
    const location = unstructuredCanadianLocation(text, true);
    if (location) return location;
  }
  return null;
}

function workdayEmployment(info: Record<string, unknown>, title: string, description: string): { value: EmploymentType; evidence: string } | null {
  const titleSpecific = employmentFromText(title);
  if (titleSpecific && ['CONTRACT', 'INTERNSHIP', 'PART_TIME'].includes(titleSpecific.value)) {
    return { ...titleSpecific, evidence: `Workday title: ${titleSpecific.evidence}` };
  }
  const structured = employmentFromText(String(info.timeType ?? ''));
  if (structured) return { ...structured, evidence: `Workday timeType=${String(info.timeType)}` };
  const declared = greenhouseEmployment({ title }, description);
  return declared ? { ...declared, evidence: declared.evidence.replace('Greenhouse', 'Workday') } : null;
}

function workdayArrangement(info: Record<string, unknown>, sourceUrl: string, description: string): { value: WorkArrangement; evidence: string } | null {
  const structuredText = [info.remoteType, info.workplaceType, info.locationType, info.workType].map((value) => String(value ?? '')).join(' ');
  const structured = arrangementFromText(structuredText);
  if (structured) return { ...structured, evidence: `Workday structured workplace=${structuredText.trim()}` };
  const pathEvidence = arrangementFromText(new URL(sourceUrl).pathname);
  if (pathEvidence) return { ...pathEvidence, evidence: `Workday job URL: ${pathEvidence.evidence}` };
  const declaration = /(?:workplace|work arrangement|work model|work location|this (?:job|position|role)|the (?:job|position|role))[^.\n]{0,140}\b(?:remote|hybrid|on[ -]?site|in[ -]?(?:the )?office|in[ -]?person)\b|\b(?:remote|hybrid|on[ -]?site|in[ -]?(?:the )?office|in[ -]?person)\b[^.\n]{0,100}(?:job|position|role|work)|primarily in (?:the )?office/i.exec(description)?.[0];
  const mapped = declaration ? arrangementFromText(declaration) : null;
  return mapped ? { ...mapped, evidence: `Workday declared arrangement: ${declaration}` } : null;
}

async function collectWorkday(rawBoard: string): Promise<Candidate[]> {
  const board = parseWorkdayBoard(rawBoard);
  if (!board) return [];
  const initial = await workdaySearch(board, {}, 0, '');
  if (!initial) return [];
  const canadaFacet = findWorkdayCanadaFacet(initial.facets);
  if (args.has('--debug')) console.log('Workday debug initial', { rawBoard, total: initial.total, canadaFacet });
  if (!canadaFacet) return [];
  const listings: WorkdayListing[] = [];
  for (const offset of [0, 20, 40]) {
    const page = await workdaySearch(board, { [canadaFacet.parameter]: [canadaFacet.id] }, offset, '');
    const pageJobs = Array.isArray(page?.jobPostings) ? page.jobPostings as WorkdayListing[] : [];
    listings.push(...pageJobs);
    if (pageJobs.length < 20 || listings.length >= Number(page?.total ?? 0)) break;
  }
  if (!listings.length) return [];
  if (args.has('--debug')) console.log('Workday debug listings', { rawBoard, count: listings.length });
  let boardUrl = `https://${board.hostname}/en-US/${encodeURIComponent(board.site)}`;
  const boardHeaders = { headers: { 'user-agent': BROWSER_USER_AGENT, accept: 'text/html' } };
  let boardPage = await fetchText(boardUrl, boardHeaders, 2);
  if (!boardPage || boardPage.text.length < 500) {
    const rootUrl = `https://${board.hostname}/${encodeURIComponent(board.site)}`;
    const rootPage = await fetchText(rootUrl, boardHeaders, 2);
    let redirectPath = '';
    try {
      redirectPath = String((JSON.parse(rootPage?.text ?? '{}') as Record<string, unknown>).redirectUrl ?? '');
    } catch {
      // A normal HTML root page needs no application-level redirect.
    }
    if (redirectPath.startsWith('/')) {
      boardUrl = `https://${board.hostname}${redirectPath}`;
      boardPage = await fetchText(boardUrl, boardHeaders, 2);
    } else if (rootPage && rootPage.text.length >= 500) {
      boardUrl = rootUrl;
      boardPage = rootPage;
    }
  }
  if (!boardPage) return [];
  if (args.has('--debug')) console.log('Workday debug board', {
    boardUrl, length: boardPage.text.length, hasWww: /www\./i.test(boardPage.text),
    evidence: extractExplicitWebsiteEvidence(boardPage.text).slice(0, 12),
  });
  const rows: Candidate[] = [];
  for (const listing of listings) {
    if (rows.length >= 8) break;
    const externalPath = String(listing.externalPath ?? '');
    if (!externalPath.startsWith('/')) continue;
    const detailApi = `https://${board.hostname}/wday/cxs/${encodeURIComponent(board.tenant)}/${encodeURIComponent(board.site)}${externalPath}`;
    const detail = await fetchJson<Record<string, unknown>>(detailApi, {}, 2);
    const info = (detail?.jobPostingInfo ?? {}) as Record<string, unknown>;
    if (!detail || info.posted !== true || info.canApply !== true) {
      if (args.has('--debug')) console.log('Workday debug inactive', { externalPath, detail: Boolean(detail), posted: info.posted, canApply: info.canApply });
      continue;
    }
    const title = String(info.title ?? listing.title ?? '');
    const description = cleanPlainText(String(info.jobDescription ?? ''));
    const sourceUrl = String(info.externalUrl ?? `https://${board.hostname}/${encodeURIComponent(board.site)}${externalPath}`);
    const location = workdayLocation(info);
    const employment = workdayEmployment(info, title, description);
    const arrangement = workdayArrangement(info, sourceUrl, description);
    const category = classifyCategory(title, (listing.bulletFields ?? []).join(' '), description);
    const organization = (detail.hiringOrganization ?? {}) as Record<string, unknown>;
    const companyName = String(organization.name ?? listing.bulletFields?.[1] ?? board.tenant)
      .split('|').at(-1)!
      .replace(/^\d{2,6}\s+/, '')
      .replace(/^(?:CAN|CA)\s+(?=[A-Z0-9])/i, '')
      .trim();
    const websiteEvidence = extractExplicitWebsiteEvidence(boardPage.text);
    const companyWebsite = chooseExternalWebsite(websiteEvidence, companyName, board.tenant);
    if (args.has('--debug')) console.log('Workday debug row evidence', {
      title, location, employment, arrangement, category, companyName, companyWebsite,
      websiteEvidence: websiteEvidence.slice(0, 6), sourceUrl,
    });
    if (!location || !employment || !arrangement || !category || !companyWebsite || !sourceUrl) continue;
    const salary = parseSalaryText(description);
    const candidate = makeCandidate({
      title, companyName, companyWebsite, description, category,
      employmentType: employment.value, workArrangement: arrangement.value,
      city: location.city, province: location.province, ...salary,
      applyUrl: sourceUrl, applyEmail: '', sourceUrl,
      audit: {
        provider: 'workday', tenant: rawBoard, jobId: String(info.jobReqId ?? info.id ?? sourceUrl),
        companyWebsiteEvidence: boardUrl, employmentEvidence: employment.evidence,
        arrangementEvidence: arrangement.evidence, listedAtCollection: true,
        collectedAt: new Date().toISOString(),
      },
    });
    if (args.has('--debug')) console.log('Workday debug candidate', { title, accepted: Boolean(candidate), salary });
    if (candidate) rows.push(candidate);
  }
  return rows;
}

function recruiteeTenant(raw: string): string | null {
  const tenant = raw.trim().toLowerCase();
  return /^[a-z0-9-]{1,100}$/.test(tenant) ? tenant : null;
}

function recruiteeOfferIsOpen(offer: Record<string, unknown>): boolean {
  if (normalized(String(offer.status ?? '')) !== 'published') return false;
  const closeAt = String(offer.close_at ?? '').trim();
  if (!closeAt) return true;
  const closeTime = Date.parse(closeAt);
  return Number.isFinite(closeTime) && closeTime > Date.now();
}

function recruiteeLocation(offer: Record<string, unknown>): LocationMatch | null {
  const arrayLocations = Array.isArray(offer.locations) ? offer.locations : [];
  const unique = new Map<string, LocationMatch>();
  for (const rawLocation of arrayLocations) {
    if (!rawLocation || typeof rawLocation !== 'object' || Array.isArray(rawLocation)) continue;
    const location = rawLocation as Record<string, unknown>;
    if (normalized(String(location.country_code ?? '')) !== 'ca') continue;
    const mapped = structuredCanadianLocation(location.city, location.state_code, 'CA');
    if (mapped) unique.set(`${normalized(mapped.city)}|${mapped.province}`, mapped);
  }
  if (unique.size) {
    const locations = [...unique.values()];
    const provinces = new Set(locations.map((location) => location.province));
    if (provinces.size !== 1) return null;
    if (normalized(String(offer.country_code ?? '')) === 'ca') {
      const topLevel = structuredCanadianLocation(offer.city, offer.state_code, 'CA');
      if (topLevel) {
        if (!provinces.has(topLevel.province)) return null;
        const exact = locations.find((location) => normalized(location.city) === normalized(topLevel.city));
        if (!exact) return null;
        return exact;
      }
    }
    return locations[0];
  }
  if (normalized(String(offer.country_code ?? '')) !== 'ca') return null;
  return structuredCanadianLocation(offer.city, offer.state_code, 'CA');
}

function recruiteeEmployment(raw: unknown): { value: EmploymentType; evidence: string } | null {
  const code = String(raw ?? '').trim().toLowerCase().replace(/[ -]+/g, '_');
  let value: EmploymentType | null = null;
  if (['fulltime', 'fulltime_permanent'].includes(code)) value = 'FULL_TIME';
  else if (['parttime', 'parttime_permanent'].includes(code)) value = 'PART_TIME';
  else if (['contract', 'freelance', 'temporary', 'fixed_term', 'fulltime_fixed_term', 'parttime_fixed_term'].includes(code)) value = 'CONTRACT';
  else if (['intern', 'internship', 'traineeship', 'apprenticeship'].includes(code)) value = 'INTERNSHIP';
  return value ? { value, evidence: `Recruitee employment_type_code=${String(raw)}` } : null;
}

function recruiteeArrangement(offer: Record<string, unknown>): { value: WorkArrangement; evidence: string } | null {
  const fields = [
    ['remote', offer.remote, 'REMOTE'],
    ['hybrid', offer.hybrid, 'HYBRID'],
    ['on_site', offer.on_site, 'ONSITE'],
  ] as const;
  if (fields.some(([, value]) => typeof value !== 'boolean')) return null;
  const selected = fields.filter(([, value]) => value === true);
  if (selected.length !== 1) return null;
  return {
    value: selected[0][2],
    evidence: `Recruitee ${fields.map(([name, value]) => `${name}=${String(value)}`).join(', ')}`,
  };
}

function recruiteeSalary(offer: Record<string, unknown>, description: string): SalaryMatch {
  const rawSalary = offer.salary;
  if (rawSalary && typeof rawSalary === 'object' && !Array.isArray(rawSalary)) {
    const salary = rawSalary as Record<string, unknown>;
    const rawMin = salary.min;
    const rawMax = salary.max;
    const minimum = rawMin == null || String(rawMin).trim() === '' ? Number.NaN : Number(rawMin);
    const maximum = rawMax == null || String(rawMax).trim() === '' ? '' : Number(rawMax);
    const currency = normalized(String(salary.currency ?? ''));
    const rawPeriod = normalized(String(salary.period ?? ''));
    const period: SalaryPeriod | '' = /^(?:hour|hourly)$/.test(rawPeriod) ? 'HOURLY'
      : /^(?:month|monthly)$/.test(rawPeriod) ? 'MONTHLY'
        : /^(?:year|yearly|annual)$/.test(rawPeriod) ? 'YEARLY' : '';
    const plausible = period === 'HOURLY'
      ? minimum >= 10 && minimum <= 500 && (maximum === '' || maximum <= 500)
      : period === 'MONTHLY'
        ? minimum >= 1_000 && minimum <= 100_000 && (maximum === '' || maximum <= 100_000)
        : period === 'YEARLY'
          ? minimum >= 15_000 && minimum <= 1_000_000 && (maximum === '' || maximum <= 1_000_000)
          : false;
    if (currency === 'cad' && Number.isFinite(minimum)
      && (maximum === '' || (Number.isFinite(maximum) && maximum >= minimum)) && plausible) {
      return { salaryMin: minimum, salaryMax: maximum, salaryPeriod: period };
    }
  }
  return parseSalaryText(description);
}

function recruiteeJobUrl(raw: string, tenant: string, slug: string, apply: boolean): boolean {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.hostname.toLowerCase() !== `${tenant}.recruitee.com`
      || url.username || url.password || url.port) return false;
    const parts = url.pathname.split('/').filter(Boolean).map((part) => decodeURIComponent(part));
    const expected = apply ? ['o', slug, 'c', 'new'] : ['o', slug];
    return parts.length === expected.length && parts.every((part, index) => part === expected[index]);
  } catch {
    return false;
  }
}

function recruiteeBoardWebsite(html: string, boardUrl: string, companyName: string, tenant: string): string | null {
  const links = extractExplicitWebsiteEvidence(html);
  for (const match of html.matchAll(/<a\b[^>]*\bhref\s*=\s*(["'])(.*?)\1/gi)) {
    try {
      const raw = new URL(decodeHtml(match[2]), boardUrl).toString();
      const external = explicitExternalWebsite(raw);
      if (!external) continue;
      links.push(external);
    } catch {
      // Ignore malformed board links.
    }
  }
  const selected = chooseExternalWebsite([...new Set(links)], companyName, tenant);
  if (!selected) return null;
  const homepage = new URL(selected);
  homepage.protocol = 'https:';
  homepage.username = '';
  homepage.password = '';
  homepage.port = '';
  homepage.pathname = '/';
  homepage.search = '';
  homepage.hash = '';
  return homepage.toString();
}

function recruiteeUnavailable(html: string): boolean {
  const body = normalized(cleanPlainText(html));
  return /\b(job (?:is )?no longer available|job not found|position (?:is )?no longer open|posting (?:has )?expired|applications? (?:are|is) closed|no longer accepting (?:applications|applicants)|poste (?:n est )?plus disponible|offre (?:est )?expiree|candidatures? (?:sont )?fermees?|ne (?:prend|recoit) plus (?:de )?candidatures?)\b/.test(body);
}

async function recruiteePostingIsOpen(sourceUrl: string, applyUrl: string, tenant: string, slug: string, title: string): Promise<boolean> {
  const headers = { headers: { 'user-agent': BROWSER_USER_AGENT, accept: 'text/html' } };
  const [source, application] = await Promise.all([
    fetchText(sourceUrl, headers, 2),
    fetchText(applyUrl, headers, 2),
  ]);
  if (!source || !application
    || !recruiteeJobUrl(source.url, tenant, slug, false)
    || !recruiteeJobUrl(application.url, tenant, slug, true)
    || recruiteeUnavailable(source.text) || recruiteeUnavailable(application.text)) return false;
  const sourceText = normalized(cleanPlainText(source.text));
  const applicationText = normalized(cleanPlainText(application.text));
  const sourceHasApply = /\b(apply|postuler|soumettre (?:une |votre )?candidature|envoyer (?:une |votre )?candidature)\b/.test(sourceText);
  const applicationHasForm = /<form\b/i.test(application.text)
    && /\b(apply|postuler|candidature|soumettre|envoyer)\b/.test(applicationText);
  return titleAppears(sourceText, title) && titleAppears(applicationText, title) && sourceHasApply && applicationHasForm;
}

function recruiteeStaffingPlacement(description: string): boolean {
  return /\b(our client|one of our clients|a client of ours|on behalf of (?:our|a|the) client|confidential client|client (?:company )?is (?:looking|seeking|hiring)|for (?:our|a|the) client)\b/i.test(description);
}

async function collectRecruitee(rawTenant: string): Promise<Candidate[]> {
  const tenant = recruiteeTenant(rawTenant);
  if (!tenant) return [];
  const payload = await fetchJson<{ offers?: unknown[] }>(`https://${tenant}.recruitee.com/api/offers/`, {}, 2);
  const offers = (payload?.offers ?? [])
    .filter((offer): offer is Record<string, unknown> => Boolean(offer && typeof offer === 'object' && !Array.isArray(offer)))
    .filter((offer) => recruiteeOfferIsOpen(offer) && Boolean(recruiteeLocation(offer)));
  if (!offers.length) return [];
  const board = await fetchText(`https://${tenant}.recruitee.com/`, { headers: { 'user-agent': BROWSER_USER_AGENT, accept: 'text/html' } }, 2);
  if (!board || new URL(board.url).hostname.toLowerCase() !== `${tenant}.recruitee.com`) return [];
  const websiteByCompany = new Map<string, string | null>();
  const rows: Candidate[] = [];
  const possible = evenlySpaced(offers, 40);
  for (let start = 0; start < possible.length && rows.length < 8; start += 8) {
    const batch = possible.slice(start, start + 8);
    const candidates = await mapLimit(batch, 4, async (offer): Promise<Candidate | null> => {
      const slug = String(offer.slug ?? '').trim();
      const title = cleanPlainText(String(offer.title ?? ''));
      const companyName = cleanPlainText(String(offer.company_name ?? ''));
      const location = recruiteeLocation(offer);
      const titleLocation = locationFromCityText(title);
      const employment = recruiteeEmployment(offer.employment_type_code);
      const arrangement = recruiteeArrangement(offer);
      const sections = [offer.description, offer.requirements]
        .filter((section): section is string => typeof section === 'string' && Boolean(section.trim()));
      const description = cleanPlainText(sections.join('\n\n'));
      const department = typeof offer.department === 'string' ? offer.department
        : offer.department && typeof offer.department === 'object'
          ? String((offer.department as Record<string, unknown>).name ?? '') : String(offer.department_name ?? '');
      const category = classifyCategory(title, department, description);
      const sourceUrl = String(offer.careers_url ?? '');
      const applyUrl = String(offer.careers_apply_url ?? '');
      if (!slug || !title || !companyName || !location || (titleLocation && titleLocation.province !== location.province)
        || !employment || !arrangement || !category || wordCount(description) < 100
        || recruiteeStaffingPlacement(description)
        || !recruiteeJobUrl(sourceUrl, tenant, slug, false) || !recruiteeJobUrl(applyUrl, tenant, slug, true)) return null;
      if (!websiteByCompany.has(companyName)) {
        websiteByCompany.set(companyName, recruiteeBoardWebsite(board.text, board.url, companyName, tenant));
      }
      const companyWebsite = websiteByCompany.get(companyName) ?? null;
      if (!companyWebsite) return null;
      const salary = recruiteeSalary(offer, description);
      const candidate = makeCandidate({
        title, companyName, companyWebsite, description, category,
        employmentType: employment.value, workArrangement: arrangement.value,
        city: location.city, province: location.province, ...salary,
        applyUrl, applyEmail: '', sourceUrl,
        audit: {
          provider: 'recruitee', tenant, jobId: slug,
          companyWebsiteEvidence: board.url, employmentEvidence: employment.evidence,
          arrangementEvidence: arrangement.evidence, listedAtCollection: true,
          collectedAt: new Date().toISOString(),
        },
      });
      if (!candidate || !await recruiteePostingIsOpen(candidate.sourceUrl, candidate.applyUrl, tenant, slug, candidate.title)) return null;
      return candidate;
    });
    rows.push(...candidates.filter((candidate): candidate is Candidate => Boolean(candidate)).slice(0, 8 - rows.length));
  }
  return rows;
}

interface JobviteListingJob {
  id: string;
  sourceUrl: string;
}

function jobvitePathParts(raw: string): string[] | null {
  try {
    const url = new URL(raw);
    if (url.hostname.toLowerCase() !== 'jobs.jobvite.com') return null;
    const parts = url.pathname.split('/').filter(Boolean).map((part) => decodeURIComponent(part));
    return normalized(parts[0] ?? '') === 'careers' ? parts.slice(1) : parts;
  } catch {
    return null;
  }
}

function jobviteTenantUrl(raw: string, tenant: string): boolean {
  const parts = jobvitePathParts(raw);
  return Boolean(parts?.length && normalized(parts[0]) === normalized(tenant) && !new URL(raw).searchParams.has('error'));
}

function jobviteJobUrl(raw: string, tenant: string, id: string, apply: boolean): boolean {
  const parts = jobvitePathParts(raw);
  if (!parts || normalized(parts[0] ?? '') !== normalized(tenant) || normalized(parts[1] ?? '') !== 'job' || parts[2] !== id) return false;
  return apply ? normalized(parts[3] ?? '') === 'apply' : parts.length === 3;
}

function jobviteListingLinks(html: string, baseUrl: string, tenant: string): JobviteListingJob[] {
  const output = new Map<string, JobviteListingJob>();
  for (const match of html.matchAll(/<a\b[^>]*\bhref\s*=\s*["']([^"']+)["'][^>]*>/gi)) {
    try {
      const sourceUrl = new URL(decodeHtml(match[1]), baseUrl).toString();
      const parts = jobvitePathParts(sourceUrl);
      if (!parts || normalized(parts[0] ?? '') !== normalized(tenant) || normalized(parts[1] ?? '') !== 'job') continue;
      const id = parts[2] ?? '';
      if (!/^[A-Za-z0-9_-]{6,120}$/.test(id) || parts.length !== 3) continue;
      output.set(id, { id, sourceUrl });
    } catch {
      // Ignore malformed listing links.
    }
  }
  return [...output.values()];
}

function jobviteExternalLinks(html: string, baseUrl: string): string[] {
  const output: string[] = [];
  for (const match of html.matchAll(/<a\b[^>]*\bhref\s*=\s*["']([^"']+)["'][^>]*>/gi)) {
    try {
      const absolute = new URL(decodeHtml(match[1]), baseUrl).toString();
      if (explicitExternalWebsite(absolute)) output.push(absolute);
    } catch {
      // Ignore non-URL anchors and malformed links.
    }
  }
  return output;
}

const JOBVITE_NAME_STOP_WORDS = new Set([
  'canada', 'canadian', 'company', 'corporation', 'corp', 'group', 'holdings', 'inc', 'incorporated',
  'international', 'limited', 'ltd', 'ontario', 'quebec', 'alberta', 'manitoba', 'saskatchewan',
  'british', 'columbia', 'nova', 'scotia', 'brunswick', 'newfoundland', 'labrador', 'yukon', 'nunavut',
]);

function jobviteWebsiteAffinity(companyName: string, rawUrl: string): number {
  const website = explicitExternalWebsite(rawUrl);
  if (!website) return 0;
  const parsed = new URL(website);
  const rawHost = parsed.hostname.toLowerCase();
  const host = normalized(rawHost).replaceAll(' ', '');
  const hostLabels = rawHost.replace(/^www\./, '').split('.').map((label) => normalized(label).replaceAll(' ', ''));
  const tokens = normalized(companyName).split(' ').filter((token) => token.length >= 2 && !JOBVITE_NAME_STOP_WORDS.has(token));
  const compact = tokens.join('');
  let score = compact.length >= 3 && host.includes(compact) ? 20 : 0;
  if (compact.length >= 3 && hostLabels.includes(compact)) score += 12;
  for (const token of new Set(tokens)) {
    if (token.length >= 4 && host.includes(token)) score += 5;
    else if (token.length >= 2 && hostLabels.some((label) => label === token)) score += 4;
  }
  if (rawHost.startsWith('www.')) score += 4;
  if (/^(?:blog|careers?|help|jobs|news|support)\./i.test(rawHost)) score -= 8;
  return score;
}

function chooseJobviteWebsite(urls: string[], companyName: string): string | null {
  const counts = new Map<string, number>();
  const candidates: Array<{ url: string; score: number; index: number }> = [];
  urls.forEach((raw, index) => {
    const website = explicitExternalWebsite(raw);
    if (!website) return;
    const host = websiteKey(website);
    counts.set(host, (counts.get(host) ?? 0) + 1);
    const affinity = jobviteWebsiteAffinity(companyName, website);
    if (affinity > 0) candidates.push({ url: website, score: affinity, index });
  });
  candidates.sort((a, b) => (b.score + (counts.get(websiteKey(b.url)) ?? 0)) - (a.score + (counts.get(websiteKey(a.url)) ?? 0)) || a.index - b.index);
  const selected = candidates[0]?.url;
  return selected ? `${new URL(selected).origin}/` : null;
}

function parseJobvitePosting(html: string): Record<string, unknown> | null {
  for (const match of html.matchAll(/<script\b[^>]*\btype\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(match[1]);
    } catch {
      try {
        // Jobvite sometimes emits JavaScript's \' escape in otherwise-valid JSON (for example, Longo\'s).
        parsed = JSON.parse(match[1].replace(/\\'/g, "'"));
      } catch {
        continue;
      }
    }
    const possible: unknown[] = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as Record<string, unknown>)['@graph'])
        ? (parsed as Record<string, unknown>)['@graph'] as unknown[]
        : [parsed];
    for (const item of possible) {
      if (!item || typeof item !== 'object') continue;
      const record = item as Record<string, unknown>;
      const types = Array.isArray(record['@type']) ? record['@type'] as unknown[] : [record['@type']];
      if (types.some((type) => normalized(String(type ?? '')) === 'jobposting')) return record;
    }
  }
  return null;
}

function jobviteCompanyName(posting: Record<string, unknown>): string | null {
  const organization = posting.hiringOrganization;
  const name = typeof organization === 'string'
    ? organization
    : organization && typeof organization === 'object'
      ? String((organization as Record<string, unknown>).name ?? '')
      : '';
  return cleanPlainText(name).trim() || null;
}

function jobviteLocation(posting: Record<string, unknown>): LocationMatch | null {
  const rawLocations = Array.isArray(posting.jobLocation) ? posting.jobLocation : [posting.jobLocation];
  for (const rawLocation of rawLocations) {
    if (!rawLocation || typeof rawLocation !== 'object') continue;
    const place = rawLocation as Record<string, unknown>;
    const address = place.address && typeof place.address === 'object' ? place.address as Record<string, unknown> : place;
    const rawCountry = address.addressCountry;
    const country = rawCountry && typeof rawCountry === 'object'
      ? String((rawCountry as Record<string, unknown>).name ?? '')
      : String(rawCountry ?? '');
    if (!['ca', 'canada'].includes(normalized(country))) continue;
    const location = structuredCanadianLocation(address.addressLocality, address.addressRegion, country);
    if (location) return location;
  }
  return null;
}

function jobviteEmploymentValue(raw: string): EmploymentType | null {
  const text = normalized(raw);
  if (/\b(intern|internship|co op|coop|student placement)\b/.test(text)) return 'INTERNSHIP';
  if (/\b(contract|contractor|fixed term|temporary|term position|term role)\b/.test(text)) return 'CONTRACT';
  if (/\b(part time|parttime)\b/.test(text)) return 'PART_TIME';
  if (/\b(full time|fulltime)\b/.test(text)) return 'FULL_TIME';
  return null;
}

function jobviteEmployment(posting: Record<string, unknown>, title: string, description: string): { value: EmploymentType; evidence: string } | null {
  const raw = Array.isArray(posting.employmentType) ? posting.employmentType.join(' ') : String(posting.employmentType ?? '').trim();
  if (raw) {
    const value = jobviteEmploymentValue(raw);
    return value ? { value, evidence: `Jobvite employmentType=${raw}` } : null;
  }
  const titleValue = jobviteEmploymentValue(title);
  if (titleValue) return { value: titleValue, evidence: `Jobvite title employment declaration=${title}` };
  const declaration = /(?:employment|job|position|worker)\s*type\s*[:\-]?\s*([^\n]{1,90})|(?:^|\n)\s*(?:status|schedule)\s*[:\-]\s*([^\n]{1,90})/i.exec(description);
  const declaredText = declaration?.[1] ?? declaration?.[2] ?? '';
  const declaredValue = jobviteEmploymentValue(declaredText);
  return declaredValue ? { value: declaredValue, evidence: `Jobvite description employment declaration=${declaredText.trim()}` } : null;
}

function jobviteDetailMetaHtml(html: string): string {
  return /<p\b[^>]*\bclass\s*=\s*["'][^"']*\bjv-job-detail-meta\b[^"']*["'][^>]*>([\s\S]*?)<\/p>/i.exec(html)?.[1] ?? '';
}

function jobviteArrangement(title: string, detailMetaHtml: string, description: string): { value: WorkArrangement; evidence: string } {
  if (/\bhybrid\s+remote\s*<span\b/i.test(detailMetaHtml) || /\bhybrid\b/i.test(title)) {
    return { value: 'HYBRID', evidence: 'Jobvite detail metadata/title explicitly says hybrid' };
  }
  if (/(?:^|>)\s*remote\s*<span\b/i.test(detailMetaHtml) || /(?:^|[([])\s*(?:fully\s+)?remote\s*(?:$|[)\]])/i.test(title)) {
    return { value: 'REMOTE', evidence: 'Jobvite detail metadata/title explicitly says remote' };
  }
  const declaration = /(?:workstyle|work arrangement|work model|workplace|location type|work location|working conditions?)\s*[:\-]?\s*((?:fully\s+)?remote|hybrid|on[ -]?site|in[ -]?office|in[ -]?person|work from home)/i.exec(description)?.[1]
    ?? /(?:this|the)\s+(?:job|position|role)\s+is\s+(?:an?\s+)?((?:fully\s+)?remote|hybrid|on[ -]?site|in[ -]?office|in[ -]?person)/i.exec(description)?.[1]
    ?? /\b(work from home)\b/i.exec(description)?.[1];
  if (declaration) {
    const value = normalized(declaration).includes('hybrid') ? 'HYBRID'
      : /remote|work from home/i.test(declaration) ? 'REMOTE' : 'ONSITE';
    return { value, evidence: `Jobvite description work declaration=${declaration}` };
  }
  return { value: 'ONSITE', evidence: 'Jobvite physical Canadian location without a remote/hybrid designation' };
}

function jobviteSalary(posting: Record<string, unknown>, description: string): SalaryMatch {
  const base = posting.baseSalary && typeof posting.baseSalary === 'object' ? posting.baseSalary as Record<string, unknown> : null;
  const value = base?.value && typeof base.value === 'object' ? base.value as Record<string, unknown> : null;
  const parseNumber = (raw: unknown): number => Number(String(raw ?? '').replace(/[^0-9.-]/g, ''));
  if (base && value) {
    const currency = normalized(String(base.currency ?? ''));
    const min = parseNumber(value.minValue ?? value.value);
    const rawMax = value.maxValue;
    const max = rawMax == null || String(rawMax).trim() === '' ? '' : parseNumber(rawMax);
    const unit = normalized(String(value.unitText ?? ''));
    const period: SalaryPeriod | '' = unit.includes('hour') ? 'HOURLY' : unit.includes('month') ? 'MONTHLY' : /year|annual/.test(unit) ? 'YEARLY' : '';
    const plausible = period === 'HOURLY' ? min >= 10 && min <= 500 && (max === '' || max <= 500)
      : period === 'MONTHLY' ? min >= 1_000 && min <= 100_000 && (max === '' || max <= 100_000)
        : period === 'YEARLY' ? min >= 15_000 && min <= 1_000_000 && (max === '' || max <= 1_000_000) : false;
    if ((!currency || currency === 'cad') && Number.isFinite(min) && (max === '' || (Number.isFinite(max) && max >= min)) && plausible) {
      return { salaryMin: min, salaryMax: max, salaryPeriod: period };
    }
  }
  return parseSalaryText(description);
}

function jobviteApplyLink(html: string, baseUrl: string, tenant: string, id: string): string | null {
  for (const match of html.matchAll(/<a\b([^>]*)>/gi)) {
    const attributes = match[1];
    const classes = /\bclass\s*=\s*["']([^"']+)["']/i.exec(attributes)?.[1] ?? '';
    if (!/\bjv-button-apply\b/i.test(classes) || /\bjv-button-apply-later\b/i.test(classes)) continue;
    const href = /\bhref\s*=\s*["']([^"']+)["']/i.exec(attributes)?.[1];
    if (!href) continue;
    try {
      const applyUrl = new URL(decodeHtml(href), baseUrl).toString();
      if (jobviteJobUrl(applyUrl, tenant, id, true)) return applyUrl;
    } catch {
      // Ignore malformed apply links.
    }
  }
  return null;
}

function jobviteUnavailable(html: string, finalUrl: string): boolean {
  return /(?:job listing no longer exists|job (?:is )?no longer available|position (?:is )?no longer open|applications? (?:are|is) closed|no longer accepting applications|posting (?:has )?expired)/i.test(cleanPlainText(html))
    || new URL(finalUrl).searchParams.has('error');
}

async function jobviteApplyIsOpen(applyUrl: string, tenant: string, id: string, title: string): Promise<boolean> {
  const page = await fetchText(applyUrl, { headers: { 'user-agent': BROWSER_USER_AGENT, accept: 'text/html' } });
  if (!page || !jobviteJobUrl(page.url, tenant, id, true) || jobviteUnavailable(page.text, page.url)) return false;
  const body = normalized(cleanPlainText(page.text));
  return titleAppears(body, title)
    && /<form\b[\s\S]{0,600}\bng-submit\s*=\s*["']submitApplication\(\)["']/i.test(page.text)
    && /\bsend application\b/i.test(cleanPlainText(page.text));
}

function evenlySpaced<T>(values: T[], limit: number): T[] {
  if (values.length <= limit) return values;
  const output: T[] = [];
  const seen = new Set<number>();
  for (let index = 0; index < limit; index++) {
    const selected = Math.round(index * (values.length - 1) / Math.max(1, limit - 1));
    if (!seen.has(selected)) {
      seen.add(selected);
      output.push(values[selected]);
    }
  }
  return output;
}

async function collectJobvite(tenant: string): Promise<Candidate[]> {
  if (!/^[A-Za-z0-9._-]{1,160}$/.test(tenant) || discoveredTenant('jobvite', new URL(`https://jobs.jobvite.com/${tenant}/`)) !== tenant) return [];
  const firstUrl = `https://jobs.jobvite.com/${encodeURIComponent(tenant)}/search?p=0`;
  const first = await fetchText(firstUrl, { headers: { 'user-agent': BROWSER_USER_AGENT, accept: 'text/html' } });
  if (!first || !jobviteTenantUrl(first.url, tenant) || jobviteUnavailable(first.text, first.url)) return [];
  const firstJobs = jobviteListingLinks(first.text, first.url, tenant);
  if (!firstJobs.length) return [];
  const total = Number(/\b\d+\s*-\s*\d+\s+of\s+(\d+)\b/i.exec(cleanPlainText(first.text))?.[1] ?? firstJobs.length);
  const totalPages = Math.max(1, Math.min(30, Math.ceil(total / 50)));
  const pageNumbers = evenlySpaced(Array.from({ length: totalPages }, (_, index) => index), 4).filter((page) => page !== 0);
  const extraPages = await mapLimit(pageNumbers, 2, async (page) => fetchText(
    `https://jobs.jobvite.com/${encodeURIComponent(tenant)}/search?p=${page}`,
    { headers: { 'user-agent': BROWSER_USER_AGENT, accept: 'text/html' } },
  ));
  const listingJobs = new Map(firstJobs.map((job) => [job.id, job]));
  for (const page of extraPages) {
    if (!page || !jobviteTenantUrl(page.url, tenant) || jobviteUnavailable(page.text, page.url)) continue;
    for (const job of jobviteListingLinks(page.text, page.url, tenant)) listingJobs.set(job.id, job);
  }
  const employerLinks = jobviteExternalLinks(first.text, first.url);
  const possible = evenlySpaced([...listingJobs.values()], 40);
  const rows: Candidate[] = [];
  for (let start = 0; start < possible.length && rows.length < 8; start += 8) {
    const batch = possible.slice(start, start + 8);
    const candidates = await mapLimit(batch, 4, async (listed): Promise<Candidate | null> => {
      const detail = await fetchText(listed.sourceUrl, { headers: { 'user-agent': BROWSER_USER_AGENT, accept: 'text/html' } });
      if (!detail || !jobviteJobUrl(detail.url, tenant, listed.id, false) || jobviteUnavailable(detail.text, detail.url)) return null;
      const posting = parseJobvitePosting(detail.text);
      if (!posting || String(posting.identifier ?? '') !== listed.id) return null;
      const title = cleanPlainText(String(posting.title ?? ''));
      const companyName = jobviteCompanyName(posting);
      const description = cleanPlainText(String(posting.description ?? ''));
      const location = jobviteLocation(posting);
      const titleLocation = locationFromCityText(title);
      const employment = jobviteEmployment(posting, title, description);
      const detailMeta = jobviteDetailMetaHtml(detail.text);
      const arrangement = jobviteArrangement(title, detailMeta, description);
      const category = classifyCategory(title, String(posting.industry ?? ''), description);
      const companyWebsite = companyName ? chooseJobviteWebsite(employerLinks, companyName) : null;
      const applyUrl = jobviteApplyLink(detail.text, detail.url, tenant, listed.id);
      if (!title || !companyName || !location || (titleLocation && titleLocation.province !== location.province)
        || !employment || !category || !companyWebsite || !applyUrl) return null;
      const salary = jobviteSalary(posting, description);
      const candidate = makeCandidate({
        title, companyName, companyWebsite, description, category,
        employmentType: employment.value, workArrangement: arrangement.value,
        city: location.city, province: location.province, ...salary,
        applyUrl, applyEmail: '', sourceUrl: detail.url,
        audit: {
          provider: 'jobvite', tenant, jobId: listed.id,
          companyWebsiteEvidence: first.url, employmentEvidence: employment.evidence,
          arrangementEvidence: arrangement.evidence, listedAtCollection: true,
          collectedAt: new Date().toISOString(),
        },
      });
      if (!candidate || !await jobviteApplyIsOpen(candidate.applyUrl, tenant, listed.id, candidate.title)) return null;
      return candidate;
    });
    rows.push(...candidates.filter((candidate): candidate is Candidate => Boolean(candidate)).slice(0, 8 - rows.length));
  }
  return rows;
}

function breezyJobUrl(raw: string, tenant: string, friendlyId: string, apply: boolean): boolean {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.hostname.toLowerCase() !== `${tenant}.breezy.hr`
      || url.username || url.password || url.port || url.search || url.hash) return false;
    const parts = url.pathname.split('/').filter(Boolean).map((part) => decodeURIComponent(part));
    const expected = apply ? ['p', friendlyId, 'apply'] : ['p', friendlyId];
    return parts.length === expected.length && parts.every((part, index) => part === expected[index]);
  } catch {
    return false;
  }
}

function breezyPostingJson(html: string): Record<string, unknown> | null {
  for (const match of html.matchAll(/<script\b[^>]*\btype\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const parsed = JSON.parse(match[1]) as unknown;
      const roots = Array.isArray(parsed) ? parsed : [parsed];
      const candidates = roots.flatMap((root) => {
        if (!root || typeof root !== 'object' || Array.isArray(root)) return [];
        const record = root as Record<string, unknown>;
        return [record, ...(Array.isArray(record['@graph']) ? record['@graph'] : [])];
      });
      for (const candidate of candidates) {
        if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) continue;
        const record = candidate as Record<string, unknown>;
        const types = Array.isArray(record['@type']) ? record['@type'] : [record['@type']];
        if (types.some((type) => normalized(String(type ?? '')) === 'jobposting')) return record;
      }
    } catch {
      // Try the next JSON-LD script.
    }
  }
  return null;
}

function breezyDescriptionHtml(html: string): string {
  const opening = /<div\b(?=[^>]*\bclass\s*=\s*["'][^"']*\bdescription\b[^"']*["'])[^>]*>/i.exec(html);
  if (!opening) return '';
  const start = opening.index + opening[0].length;
  const tags = /<\/?div\b[^>]*>/gi;
  tags.lastIndex = start;
  let depth = 1;
  let tag: RegExpExecArray | null;
  while ((tag = tags.exec(html))) {
    depth += /^<\/div/i.test(tag[0]) ? -1 : 1;
    if (depth === 0) return html.slice(start, tag.index);
  }
  return '';
}

function breezyDescription(html: string, posting: Record<string, unknown> | null): string {
  const structured = typeof posting?.description === 'string' ? posting.description : '';
  return cleanPlainText(structured || breezyDescriptionHtml(html));
}

function breezyCompanyWebsite(html: string, baseUrl: string): string | null {
  for (const match of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    if (!/%HEADER_COMPANY_WEBSITE%/i.test(match[2])) continue;
    const href = /\bhref\s*=\s*(["'])(.*?)\1/i.exec(match[1])?.[2];
    if (!href) continue;
    try {
      const external = explicitExternalWebsite(new URL(decodeHtml(href), baseUrl).toString());
      if (external) return external;
    } catch {
      // Ignore malformed header links.
    }
  }
  return null;
}

function breezyApplyUrl(html: string, baseUrl: string, tenant: string, friendlyId: string): string | null {
  for (const match of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const classes = /\bclass\s*=\s*["']([^"']+)["']/i.exec(match[1])?.[1] ?? '';
    if (!/\bapply\b/i.test(classes) || /\bindeed\b|\blinkedin\b/i.test(classes)) continue;
    const href = /\bhref\s*=\s*(["'])(.*?)\1/i.exec(match[1])?.[2];
    if (!href) continue;
    try {
      const url = new URL(decodeHtml(href), baseUrl).toString();
      if (breezyJobUrl(url, tenant, friendlyId, true)) return url;
    } catch {
      // Ignore malformed apply links.
    }
  }
  return null;
}

function breezyLocationRecord(raw: unknown): Record<string, unknown> | null {
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : null;
}

function breezyLocationFromRecord(raw: unknown): LocationMatch | null {
  const location = breezyLocationRecord(raw);
  if (!location) return null;
  const country = breezyLocationRecord(location.country);
  const state = breezyLocationRecord(location.state);
  if (normalized(String(country?.id ?? '')) !== 'ca') return null;
  const province = provinceFromRegion(state?.id);
  if (!province) return null;
  const streetAddress = breezyLocationRecord(location.streetAddress);
  const components = Array.isArray(streetAddress?.components) ? streetAddress.components : [];
  const locality = components.find((component) => {
    const record = breezyLocationRecord(component);
    return Array.isArray(record?.types) && record.types.some((type) => normalized(String(type)) === 'locality');
  });
  const localityRecord = breezyLocationRecord(locality);
  let city = String(localityRecord?.long_name ?? localityRecord?.short_name ?? location.city ?? '').trim();
  if (city.includes(',')) city = city.split(',').at(-1)?.trim() ?? '';
  if (!city || city.length > 80 || /\d|[/;|]|\b(?:remote|canada|multiple locations?|various locations?|greater .+ area|area|region|provincewide)\b/i.test(city)) return null;
  const mapped = structuredCanadianLocation(city, province, 'CA');
  return mapped?.province === province ? mapped : null;
}

function breezyLocation(job: Record<string, unknown>): LocationMatch | null {
  const records = [job.location, ...(Array.isArray(job.locations) ? job.locations : [])];
  const locations = new Map<string, LocationMatch>();
  for (const raw of records) {
    const mapped = breezyLocationFromRecord(raw);
    if (mapped) locations.set(`${normalized(mapped.city)}|${mapped.province}`, mapped);
  }
  if (locations.size !== 1) return null;
  const primary = breezyLocationFromRecord(job.location);
  return primary ?? [...locations.values()][0];
}

function breezyEmploymentValue(raw: unknown): EmploymentType | null {
  const value = normalized(String(raw ?? ''));
  if (/^(?:fulltime|full time|permanent|temps plein)$/.test(value)) return 'FULL_TIME';
  if (/^(?:parttime|part time|temps partiel)$/.test(value)) return 'PART_TIME';
  if (/^(?:contract|contractor|temporary|fixed term|freelance|contrat|temporaire)$/.test(value)) return 'CONTRACT';
  if (/^(?:intern|internship|co op|coop|stage|stagiaire)$/.test(value)) return 'INTERNSHIP';
  return null;
}

function breezyEmploymentDeclaration(title: string, description: string): EmploymentType | null {
  const titleMatch = /(?:^|[([]|\s[-–—:]\s)\s*(full[ -]?time|part[ -]?time|contract|temporary|fixed[ -]?term|freelance|internship?|co[ -]?op|temps plein|temps partiel)\s*(?:$|[)\]])/i.exec(title)?.[1];
  if (titleMatch) return breezyEmploymentValue(titleMatch);
  const declaration = /(?:employment|job|position)\s*type\s*[:\-]\s*([^\n.]{1,80})|type\s+d['’]emploi\s*[:\-]\s*([^\n.]{1,80})/i.exec(description);
  if (!declaration) return null;
  const text = declaration[1] ?? declaration[2] ?? '';
  if (/\bpart[ -]?time\b|temps partiel/i.test(text)) return 'PART_TIME';
  if (/\bintern(?:ship)?\b|\bco[ -]?op\b|\bstage\b/i.test(text)) return 'INTERNSHIP';
  if (/\bcontract(?:or)?\b|\btemporary\b|fixed[ -]?term|\bfreelance\b|\bcontrat\b|\btemporaire\b/i.test(text)) return 'CONTRACT';
  if (/\bfull[ -]?time\b|\bpermanent\b|temps plein/i.test(text)) return 'FULL_TIME';
  return null;
}

function breezyEmployment(
  job: Record<string, unknown>,
  posting: Record<string, unknown> | null,
  title: string,
  description: string,
): { value: EmploymentType; evidence: string } | null {
  const type = breezyLocationRecord(job.type);
  const listed = breezyEmploymentValue(type?.id) ?? breezyEmploymentValue(type?.name);
  if (!listed) return null;
  const structuredRaw = posting?.employmentType;
  const structured = structuredRaw == null ? null : breezyEmploymentValue(structuredRaw);
  if (structuredRaw != null && (!structured || structured !== listed)) return null;
  const declared = breezyEmploymentDeclaration(title, description);
  if (declared && declared !== listed) return null;
  return {
    value: listed,
    evidence: `Breezy type.id=${String(type?.id ?? '')}, type.name=${String(type?.name ?? '')}${structured ? `, JobPosting employmentType=${String(structuredRaw)}` : ''}`,
  };
}

function breezyArrangement(
  job: Record<string, unknown>,
  title: string,
  description: string,
): { value: WorkArrangement; evidence: string } | null {
  const location = breezyLocationRecord(job.location);
  if (typeof location?.is_remote !== 'boolean') return null;
  const titleDeclaration = /(?:^|[([]|\s[-–—:]\s)\s*(remote|hybrid|on[ -]?site|in[ -]?person)\s*(?:$|[)\]])/i.exec(title)?.[1];
  const descriptionDeclaration = /(?:workstyle|work arrangement|work model|workplace|location type|work location|working conditions?)\s*[:\-]?\s*((?:fully\s+)?remote|hybrid|on[ -]?site|in[ -]?office|in[ -]?person|work from home)|(?:this|the)\s+(?:job|position|role)\s+is\s+(?:an?\s+)?((?:fully\s+)?remote|hybrid|on[ -]?site|in[ -]?office|in[ -]?person)|\b(hybrid (?:work|working|role|position|schedule|model|arrangement)|work(?:ing)? remotely|work from home)\b/i.exec(description);
  const declaration = titleDeclaration ?? descriptionDeclaration?.[1] ?? descriptionDeclaration?.[2] ?? descriptionDeclaration?.[3];
  if (declaration) {
    const declared: WorkArrangement = normalized(declaration).includes('hybrid') ? 'HYBRID'
      : /remote|work from home/i.test(declaration) ? 'REMOTE' : 'ONSITE';
    if ((declared === 'REMOTE' && location.is_remote === false) || (declared === 'ONSITE' && location.is_remote === true)) return null;
    return { value: declared, evidence: `Breezy location.is_remote=${String(location.is_remote)} and explicit declaration=${declaration}` };
  }
  return location.is_remote
    ? { value: 'REMOTE', evidence: 'Breezy location.is_remote=true' }
    : { value: 'ONSITE', evidence: 'Breezy location.is_remote=false' };
}

function plausibleSalary(salary: SalaryMatch): boolean {
  if (salary.salaryMin === '' || salary.salaryPeriod === '') return salary.salaryMin === '' && salary.salaryMax === '' && salary.salaryPeriod === '';
  const maximum = salary.salaryMax === '' ? salary.salaryMin : salary.salaryMax;
  if (maximum < salary.salaryMin) return false;
  if (salary.salaryPeriod === 'HOURLY') return salary.salaryMin >= 10 && maximum <= 500;
  if (salary.salaryPeriod === 'MONTHLY') return salary.salaryMin >= 1_000 && maximum <= 100_000;
  return salary.salaryMin >= 15_000 && maximum <= 1_000_000;
}

function breezySalary(
  job: Record<string, unknown>,
  posting: Record<string, unknown> | null,
  description: string,
): SalaryMatch | null {
  const base = breezyLocationRecord(posting?.baseSalary);
  const value = breezyLocationRecord(base?.value);
  let structured: SalaryMatch | null = null;
  if (base) {
    structured = structuredSalary(value ? { ...value, currency: base.currency, unit: value.unitText } : base);
    if (!structured || !plausibleSalary(structured)) return null;
  }
  const listedText = String(job.salary ?? '').trim();
  const listed = listedText ? parseSalaryText(`Salary: ${listedText}`) : null;
  if (listedText && (!listed || listed.salaryMin === '' || !plausibleSalary(listed))) return null;
  if (structured && listed && listed.salaryMin !== ''
    && (structured.salaryMin !== listed.salaryMin || structured.salaryMax !== listed.salaryMax || structured.salaryPeriod !== listed.salaryPeriod)) return null;
  return structured ?? listed ?? parseSalaryText(description);
}

function breezyPostingIsCurrent(posting: Record<string, unknown> | null, publishedDate: unknown): boolean {
  const published = Date.parse(String(publishedDate ?? ''));
  if (!Number.isFinite(published) || published > Date.now() + 24 * 60 * 60_000) return false;
  if (posting?.validThrough == null || String(posting.validThrough).trim() === '') return true;
  const validThrough = Date.parse(String(posting.validThrough));
  return Number.isFinite(validThrough) && validThrough > Date.now();
}

function breezyUnavailable(html: string): boolean {
  return /(?:job (?:is )?no longer available|job not found|position (?:is )?no longer open|applications? (?:are|is) closed|no longer accepting applications|posting (?:has )?expired|poste (?:n['’]est )?plus disponible|offre (?:est )?expir[eé]e|candidatures? (?:sont )?ferm[eé]es)/i.test(cleanPlainText(html));
}

async function breezyApplyIsOpen(applyUrl: string, tenant: string, friendlyId: string, title: string): Promise<boolean> {
  const page = await fetchText(applyUrl, { headers: { 'user-agent': BROWSER_USER_AGENT, accept: 'text/html' } }, 2);
  if (!page || !breezyJobUrl(page.url, tenant, friendlyId, true) || breezyUnavailable(page.text)) return false;
  const body = normalized(cleanPlainText(page.text));
  return titleAppears(body, title)
    && /<form\b[^>]*\bng-controller\s*=\s*["']FormWithQuestionnaireCtrl["'][^>]*>/i.test(page.text)
    && /\bng-click\s*=\s*["']apply\(\)["']/i.test(page.text)
    && /%BUTTON_SUBMIT_APPLICATION%/i.test(page.text);
}

async function collectBreezy(rawTenant: string): Promise<Candidate[]> {
  const tenant = breezyTenant(rawTenant);
  if (!tenant) return [];
  const payload = await fetchJson<unknown>(`https://${tenant}.breezy.hr/json`, {}, 2);
  const jobs = Array.isArray(payload)
    ? payload.filter((job): job is Record<string, unknown> => Boolean(job && typeof job === 'object' && !Array.isArray(job)))
    : [];
  const possible = jobs.filter((job) => breezyLocation(job));
  if (!possible.length) return [];
  const rows: Candidate[] = [];
  for (let start = 0; start < possible.length && rows.length < 8; start += 8) {
    const batch = evenlySpaced(possible, 40).slice(start, start + 8);
    if (!batch.length) break;
    const candidates = await mapLimit(batch, 4, async (job): Promise<Candidate | null> => {
      const id = String(job.id ?? '').trim();
      const friendlyId = String(job.friendly_id ?? '').trim();
      const listedUrl = String(job.url ?? '').trim();
      if (!/^[a-z0-9]{8,32}$/i.test(id) || !friendlyId.startsWith(`${id}-`)
        || !breezyJobUrl(listedUrl, tenant, friendlyId, false)) return null;
      const detail = await fetchText(listedUrl, { headers: { 'user-agent': BROWSER_USER_AGENT, accept: 'text/html' } }, 2);
      if (!detail || !breezyJobUrl(detail.url, tenant, friendlyId, false) || breezyUnavailable(detail.text)) return null;
      const posting = breezyPostingJson(detail.text);
      if (!breezyPostingIsCurrent(posting, job.published_date)) return null;
      const title = cleanPlainText(String(job.name ?? ''));
      if (!title || (posting?.title != null && normalized(String(posting.title)) !== normalized(title))) return null;
      const company = breezyLocationRecord(job.company);
      const companyName = cleanPlainText(String(company?.name ?? ''));
      const description = breezyDescription(detail.text, posting);
      const location = breezyLocation(job);
      const titleLocation = locationFromCityText(title);
      const employment = breezyEmployment(job, posting, title, description);
      const arrangement = breezyArrangement(job, title, description);
      const category = classifyCategory(title, String(job.department ?? ''), description);
      const companyWebsite = breezyCompanyWebsite(detail.text, detail.url);
      const applyUrl = breezyApplyUrl(detail.text, detail.url, tenant, friendlyId);
      const salary = breezySalary(job, posting, description);
      if (!companyName || !location || (titleLocation && titleLocation.province !== location.province)
        || !employment || !arrangement || !category || !companyWebsite || !applyUrl || !salary) return null;
      const candidate = makeCandidate({
        title, companyName, companyWebsite, description, category,
        employmentType: employment.value, workArrangement: arrangement.value,
        city: location.city, province: location.province, ...salary,
        applyUrl, applyEmail: '', sourceUrl: detail.url,
        audit: {
          provider: 'breezy', tenant, jobId: friendlyId,
          companyWebsiteEvidence: detail.url, employmentEvidence: employment.evidence,
          arrangementEvidence: arrangement.evidence, listedAtCollection: true,
          collectedAt: new Date().toISOString(),
        },
      });
      if (!candidate || !await breezyApplyIsOpen(candidate.applyUrl, tenant, friendlyId, candidate.title)) return null;
      return candidate;
    });
    rows.push(...candidates.filter((candidate): candidate is Candidate => Boolean(candidate)).slice(0, 8 - rows.length));
  }
  return rows;
}

async function collectGreenhouse(tenant: string): Promise<Candidate[]> {
  const jobsUrl = `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(tenant)}/jobs?content=true`;
  const payload = await fetchJson<{ jobs?: Array<Record<string, unknown>> }>(jobsUrl);
  const jobs = payload?.jobs ?? [];
  if (!jobs.length) return [];
  const possible = jobs.filter((job) => {
    const locationName = String(((job.location ?? {}) as Record<string, unknown>).name ?? '');
    return Boolean(unstructuredCanadianLocation(locationName));
  });
  if (!possible.length) return [];
  const [boardInfo, boardPage] = await Promise.all([
    fetchJson<{ name?: string; content?: string }>(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(tenant)}`),
    fetchText(`https://job-boards.greenhouse.io/${encodeURIComponent(tenant)}`),
  ]);
  const companyName = boardInfo?.name?.trim() ?? '';
  if (!companyName) return [];
  const logoHref = boardPage
    ? /<a\b[^>]*\bhref=["']([^"']+)["'][^>]*\bclass=["'][^"']*\blogo\b[^"']*["'][^>]*>/i.exec(boardPage.text)?.[1]
      ?? /<a\b[^>]*\bclass=["'][^"']*\blogo\b[^"']*["'][^>]*\bhref=["']([^"']+)["'][^>]*>/i.exec(boardPage.text)?.[1]
      ?? /"logo":\{"href":(?:null|"([^"]+)")/i.exec(boardPage.text)?.[1]
    : undefined;
  const linkPool = [
    logoHref ?? '',
    boardInfo?.content ?? '',
    ...possible.slice(0, 20).map((job) => String(job.content ?? '')),
  ];
  const website = chooseExternalWebsite(linkPool.flatMap(extractUrls), companyName, tenant);
  if (!website) return [];
  const rows: Candidate[] = [];
  for (const job of possible) {
    if (rows.length >= 8) break;
    const locationText = String(((job.location ?? {}) as Record<string, unknown>).name ?? '');
    const location = unstructuredCanadianLocation(locationText);
    const description = cleanPlainText(String(job.content ?? ''));
    const employment = greenhouseEmployment(job, description);
    const arrangement = greenhouseArrangement(job, locationText, description);
    const departments = Array.isArray(job.departments) ? (job.departments as Array<Record<string, unknown>>).map((item) => String(item.name ?? '')).join(' ') : '';
    const category = classifyCategory(String(job.title ?? ''), departments, description);
    const sourceUrl = String(job.absolute_url ?? '');
    if (!location || !employment || !arrangement || !category || !sourceUrl) continue;
    const salary = greenhouseSalary(job, description);
    const candidate = makeCandidate({
      title: String(job.title ?? ''), companyName, companyWebsite: website, description, category,
      employmentType: employment.value, workArrangement: arrangement.value, city: location.city,
      province: location.province, ...salary, applyUrl: sourceUrl, applyEmail: '', sourceUrl,
      audit: {
        provider: 'greenhouse', tenant, jobId: String(job.id ?? sourceUrl),
        companyWebsiteEvidence: `https://job-boards.greenhouse.io/${tenant}`,
        employmentEvidence: employment.evidence, arrangementEvidence: arrangement.evidence,
        listedAtCollection: true, collectedAt: new Date().toISOString(),
      },
    });
    if (candidate) rows.push(candidate);
  }
  return rows;
}

const PROVIDER_COLLECTORS: Record<Provider, (tenant: string) => Promise<Candidate[]>> = {
  ashby: collectAshby,
  greenhouse: collectGreenhouse,
  jobvite: collectJobvite,
  lever: collectLever,
  recruitee: collectRecruitee,
  smartrecruiters: collectSmartRecruiters,
  workable: collectWorkable,
  workday: collectWorkday,
};

function increment(counter: Record<string, number>, key: string): void {
  counter[key] = (counter[key] ?? 0) + 1;
}

function selectedProviders(): Provider[] {
  const raw = process.argv.find((arg) => arg.startsWith('--providers='))?.split('=')[1];
  const defaults: Provider[] = ['workday', 'workable', 'recruitee', 'jobvite', 'smartrecruiters', 'ashby', 'lever', 'greenhouse'];
  if (!raw) return defaults;
  const requested = raw.split(',').filter((value): value is Provider => value in PROVIDER_COLLECTORS);
  return requested.length ? requested : defaults;
}

async function collectProvider(provider: Provider, tenants: string[]): Promise<ProviderCache> {
  const cacheFile = path.join(STATE_DIR, `${provider}-candidates.json`);
  const empty: ProviderCache = { processedTenants: [], attemptedTenants: [], candidates: [], failures: {} };
  const cache = args.has('--refresh-collection') ? empty : await readJsonFile<ProviderCache>(cacheFile, empty);
  const processed = new Set(cache.processedTenants);
  const attempted = new Set(cache.attemptedTenants ?? cache.processedTenants);
  const maxTenants = Number(process.env.JOB_MAX_TENANTS_PER_PROVIDER ?? Number.POSITIVE_INFINITY);
  const pending = tenants.filter((tenant) => !attempted.has(tenant)).slice(0, maxTenants);
  const concurrency: Record<Provider, number> = {
    workable: 10, smartrecruiters: 12, ashby: 12, lever: 12,
    greenhouse: 16, workday: 10, jobvite: 4, recruitee: 8,
  };
  console.log(`Collecting ${provider}: ${pending.length} pending, ${attempted.size} attempted cached (${processed.size} successful)`);
  const size = concurrency[provider];
  for (let start = 0; start < pending.length; start += size) {
    const batch = pending.slice(start, start + size);
    const results = await Promise.all(batch.map(async (tenant) => {
      try {
        return { tenant, rows: await PROVIDER_COLLECTORS[provider](tenant), error: null as string | null };
      } catch (error) {
        return { tenant, rows: [] as Candidate[], error: error instanceof Error ? error.message : String(error) };
      }
    }));
    for (const result of results) {
      attempted.add(result.tenant);
      if (result.error) increment(cache.failures, 'collector exception');
      else if (!result.rows.length) increment(cache.failures, 'no qualifying Canadian rows');
      else {
        processed.add(result.tenant);
        cache.candidates.push(...result.rows);
      }
    }
    cache.processedTenants = [...processed].sort();
    cache.attemptedTenants = [...attempted].sort();
    await writeJsonFile(cacheFile, cache);
    const completed = Math.min(start + batch.length, pending.length);
    console.log(`  ${provider}: ${completed}/${pending.length}; candidates=${cache.candidates.length}`);
  }
  return cache;
}

function dedupeCandidates(rows: Candidate[]): Candidate[] {
  const sorted = [...rows].sort((a, b) => {
    const quality = PROVIDER_QUALITY[b.audit.provider] - PROVIDER_QUALITY[a.audit.provider];
    if (quality) return quality;
    return wordCount(b.description) - wordCount(a.description);
  });
  const seenSource = new Set<string>();
  const seenApply = new Set<string>();
  const seenJob = new Set<string>();
  const seenFingerprint = new Set<string>();
  const output: Candidate[] = [];
  for (const row of sorted) {
    const source = row.sourceUrl.toLowerCase();
    const apply = row.applyUrl.toLowerCase();
    const job = `${row.audit.provider}:${normalized(row.audit.tenant)}:${row.audit.jobId}`;
    const fingerprint = `${websiteKey(row.companyWebsite)}:${normalized(row.title)}:${normalized(row.city)}:${row.province}`;
    if (seenSource.has(source) || seenApply.has(apply) || seenJob.has(job) || seenFingerprint.has(fingerprint)) continue;
    seenSource.add(source);
    seenApply.add(apply);
    seenJob.add(job);
    seenFingerprint.add(fingerprint);
    output.push(row);
  }
  return output;
}

interface WebsiteVerification {
  ok: boolean;
  canonicalWebsite?: string;
  status?: number;
  finalUrl?: string;
  checkedAt: string;
}

async function verifyCompanyWebsite(raw: string): Promise<WebsiteVerification> {
  const checkedAt = new Date().toISOString();
  const explicit = explicitExternalWebsite(raw);
  if (!explicit) return { ok: false, checkedAt };
  const attempts: string[] = [explicit];
  const original = new URL(explicit);
  if (original.protocol === 'http:') attempts.push(`https://${original.host}${original.pathname}${original.search}`);
  for (const url of attempts) {
    const response = await fetchResponse(url, {}, 2);
    if (!response) continue;
    const status = response.status;
    const finalUrl = response.url;
    await response.body?.cancel();
    try {
      const parsed = new URL(finalUrl);
      if (parsed.protocol !== 'https:' || isBlockedUrl(finalUrl) || ATS_AND_ASSET_HOSTS.some((host) => hostMatches(parsed.hostname.toLowerCase(), host))) continue;
      if ((status >= 200 && status < 400) || [401, 403, 405, 429].includes(status)) {
        return { ok: true, canonicalWebsite: `${parsed.origin}/`.replace(/\/$/, ''), status, finalUrl, checkedAt };
      }
    } catch {
      // Try the next explicit-protocol variant.
    }
  }
  return { ok: false, checkedAt };
}

async function verifyWebsites(rows: Candidate[]): Promise<{ rows: Candidate[]; results: Record<string, WebsiteVerification> }> {
  const cacheFile = path.join(STATE_DIR, 'website-verifications.json');
  const results = await readJsonFile<Record<string, WebsiteVerification>>(cacheFile, {});
  const websites = [...new Set(rows.map((row) => row.companyWebsite))];
  const pending = websites.filter((website) => !results[website]?.checkedAt.startsWith(new Date().toISOString().slice(0, 10)));
  console.log(`Verifying ${pending.length} employer websites (${websites.length - pending.length} cached)...`);
  for (let start = 0; start < pending.length; start += 20) {
    const batch = pending.slice(start, start + 20);
    const checked = await mapLimit(batch, 12, async (website) => [website, await verifyCompanyWebsite(website)] as const);
    for (const [website, result] of checked) results[website] = result;
    await writeJsonFile(cacheFile, results);
    console.log(`  websites: ${Math.min(start + batch.length, pending.length)}/${pending.length}`);
  }
  return {
    rows: rows
      .filter((row) => results[row.companyWebsite]?.ok && results[row.companyWebsite]?.canonicalWebsite)
      .map((row) => ({ ...row, companyWebsite: results[row.companyWebsite].canonicalWebsite! })),
    results,
  };
}

interface UrlVerification {
  ok: boolean;
  status?: number;
  finalUrl?: string;
  reason?: string;
  checkedAt: string;
}

async function readTextPrefix(response: Response, maxBytes = 160_000): Promise<string> {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (total < maxBytes) {
    const { value, done } = await reader.read();
    if (done) break;
    const slice = value.length + total > maxBytes ? value.slice(0, maxBytes - total) : value;
    chunks.push(slice);
    total += slice.length;
    if (slice.length < value.length) break;
  }
  await reader.cancel();
  const joined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    joined.set(chunk, offset);
    offset += chunk.length;
  }
  return new TextDecoder().decode(joined);
}

function titleAppears(body: string, title: string): boolean {
  const tokens = normalized(title).split(' ').filter((token) => token.length >= 4 && !['senior', 'junior', 'lead', 'manager', 'specialist'].includes(token));
  if (!tokens.length) {
    const fallback = normalized(title).split(' ').find((token) => token.length >= 3);
    return Boolean(fallback && body.includes(fallback));
  }
  const required = Math.min(2, tokens.length);
  return tokens.filter((token) => body.includes(token)).length >= required;
}

async function verifyPostingUrl(
  url: string,
  title: string,
  jobId: string,
  companyWebsite: string,
  provider: Provider,
  listedAtCollection: boolean,
): Promise<UrlVerification> {
  const checkedAt = new Date().toISOString();
  if (isBlockedUrl(url)) return { ok: false, reason: 'blocked or invalid URL', checkedAt };
  const requestHeaders = new URL(url).hostname.toLowerCase().endsWith('.myworkdayjobs.com')
    ? { headers: { 'user-agent': BROWSER_USER_AGENT, accept: 'text/html' } }
    : {};
  const response = await fetchResponse(url, requestHeaders, 3);
  if (!response) return { ok: false, reason: 'request failed', checkedAt };
  const status = response.status;
  const finalUrl = response.url;
  if (status < 200 || status >= 400 || isBlockedUrl(finalUrl)) {
    await response.body?.cancel();
    return { ok: false, status, finalUrl, reason: 'non-success status or prohibited redirect', checkedAt };
  }
  const initialHost = new URL(url).hostname.toLowerCase();
  const finalHost = new URL(finalUrl).hostname.toLowerCase();
  const employerHost = new URL(companyWebsite).hostname.toLowerCase();
  const allowedFinalHost = finalHost === initialHost
    || hostMatches(finalHost, employerHost) || hostMatches(employerHost, finalHost)
    || TRUSTED_JOB_HOSTS.some((host) => hostMatches(finalHost, host));
  if (!allowedFinalHost) {
    await response.body?.cancel();
    return { ok: false, status, finalUrl, reason: 'redirected outside employer/trusted ATS hosts', checkedAt };
  }
  const contentType = response.headers.get('content-type') ?? '';
  let unavailable = false;
  let titleMatched = false;
  let applicationSignal = false;
  if (/text|html|markdown|json/i.test(contentType)) {
    const body = normalized(await readTextPrefix(response));
    unavailable = /\b(job listing no longer exists|job (?:is )?no longer available|job not found|position (?:has been|is) filled|position (?:is )?no longer open|role (?:has been|is) filled|posting (?:has )?expired|applications? (?:are|is) closed|not accepting (?:new )?(?:applications|applicants|candidates)|no longer accepting (?:applications|applicants|candidates)|application deadline has passed|requisition (?:is )?no longer available|this job has been removed|opening is closed|poste (?:n est )?plus disponible|offre (?:est )?expiree|candidatures? (?:sont )?fermees?|ne (?:prend|recoit) plus (?:de )?candidatures?)\b/.test(body);
    titleMatched = titleAppears(body, title);
    applicationSignal = /\b(apply(?: now| for this job| for this position)?|submit (?:an |your )?application|start (?:an |your )?application|application form|candidate application|postuler|soumettre (?:une |votre )?candidature|envoyer (?:une |votre )?candidature)\b/.test(body);
    if (provider === 'workday' && listedAtCollection) applicationSignal = true;
  } else {
    await response.body?.cancel();
    return { ok: false, status, finalUrl, reason: 'non-text application response', checkedAt };
  }
  if (unavailable) return { ok: false, status, finalUrl, reason: 'closed/expired page text', checkedAt };
  if (!applicationSignal) return { ok: false, status, finalUrl, reason: 'no active application action found', checkedAt };
  const normalizedId = normalized(jobId).replaceAll(' ', '');
  const normalizedFinal = normalized(finalUrl).replaceAll(' ', '');
  const idRetained = normalizedId.length >= 6 && normalizedId.length <= 120 && normalizedFinal.includes(normalizedId);
  if (!idRetained) return { ok: false, status, finalUrl, reason: 'redirect lost job identifier', checkedAt };
  if (!titleMatched) return { ok: false, status, finalUrl, reason: 'page does not match job title', checkedAt };
  return { ok: true, status, finalUrl, checkedAt };
}

function capPerCompany(rows: Candidate[], cap = 3): Candidate[] {
  const domainCounts = new Map<string, number>();
  const nameCounts = new Map<string, number>();
  const output: Candidate[] = [];
  const sorted = [...rows].sort((a, b) => PROVIDER_QUALITY[b.audit.provider] - PROVIDER_QUALITY[a.audit.provider]
    || wordCount(b.description) - wordCount(a.description));
  for (const row of sorted) {
    const domain = websiteKey(row.companyWebsite);
    const name = normalized(row.companyName);
    if (!domain || !name || (domainCounts.get(domain) ?? 0) >= cap || (nameCounts.get(name) ?? 0) >= cap) continue;
    domainCounts.set(domain, (domainCounts.get(domain) ?? 0) + 1);
    nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1);
    output.push(row);
  }
  return output;
}

async function verifyPostingUrls(rows: Candidate[]): Promise<{ rows: Candidate[]; results: Record<string, UrlVerification> }> {
  const cacheFile = path.join(STATE_DIR, 'url-verifications-v2.json');
  const results = await readJsonFile<Record<string, UrlVerification>>(cacheFile, {});
  const metadata = new Map<string, { title: string; jobId: string; companyWebsite: string; provider: Provider; listedAtCollection: boolean }>();
  for (const row of rows) {
    const evidence = {
      title: row.title, jobId: row.audit.jobId, companyWebsite: row.companyWebsite,
      provider: row.audit.provider, listedAtCollection: row.audit.listedAtCollection,
    };
    metadata.set(row.sourceUrl, evidence);
    metadata.set(row.applyUrl, evidence);
  }
  const urls = [...metadata.keys()];
  const today = new Date().toISOString().slice(0, 10);
  const pending = urls.filter((url) => !results[url]?.checkedAt.startsWith(today));
  console.log(`Live-checking ${pending.length} source/apply URLs (${urls.length - pending.length} cached)...`);
  for (let start = 0; start < pending.length; start += 40) {
    const batch = pending.slice(start, start + 40);
    const verificationConcurrency = batch.some((url) => metadata.get(url)?.provider === 'recruitee') ? 6 : 20;
    const checked = await mapLimit(batch, verificationConcurrency, async (url) => {
      const expected = metadata.get(url)!;
      return [url, await verifyPostingUrl(
        url, expected.title, expected.jobId, expected.companyWebsite, expected.provider, expected.listedAtCollection,
      )] as const;
    });
    for (const [url, result] of checked) results[url] = result;
    await writeJsonFile(cacheFile, results);
    console.log(`  posting URLs: ${Math.min(start + batch.length, pending.length)}/${pending.length}`);
  }
  return { rows: rows.filter((row) => results[row.sourceUrl]?.ok && results[row.applyUrl]?.ok), results };
}

function stableTieBreaker(value: string): number {
  return Number.parseInt(crypto.createHash('sha1').update(value).digest('hex').slice(0, 8), 16) / 0xffffffff;
}

function selectBalanced(rows: Candidate[], target: number): Candidate[] {
  const available = [...rows];
  const selected: Candidate[] = [];
  const domainCounts = new Map<string, number>();
  const nameCounts = new Map<string, number>();
  const provinceCounts = Object.fromEntries([...VALID_PROVINCES].map((province) => [province, 0])) as Record<Province, number>;
  const categoryCounts = Object.fromEntries([...VALID_CATEGORIES].map((category) => [category, 0])) as Record<Category, number>;
  const companiesAvailable = Math.min(
    new Set(available.map((row) => websiteKey(row.companyWebsite))).size,
    new Set(available.map((row) => normalized(row.companyName))).size,
  );
  const diversityGoal = Math.min(Math.max(TARGET_COMPANIES, 850), companiesAvailable);
  while (selected.length < target && available.length) {
    let bestIndex = -1;
    let bestScore = Number.NEGATIVE_INFINITY;
    for (let index = 0; index < available.length; index++) {
      const row = available[index];
      const domain = websiteKey(row.companyWebsite);
      const name = normalized(row.companyName);
      const domainCount = domainCounts.get(domain) ?? 0;
      const nameCount = nameCounts.get(name) ?? 0;
      if (!domain || !name || domainCount >= 3 || nameCount >= 3) continue;
      const isNew = domainCount === 0 && nameCount === 0;
      const uniqueCompanies = Math.min(domainCounts.size, nameCounts.size);
      const provinceTarget = PROVINCE_TARGETS[row.province] * target / 2000;
      const provinceDeficit = Math.max(0, provinceTarget - provinceCounts[row.province]) / Math.max(1, provinceTarget);
      const categoryTarget = target / VALID_CATEGORIES.size;
      const categoryDeficit = Math.max(0, categoryTarget - categoryCounts[row.category]) / categoryTarget;
      let score = PROVIDER_QUALITY[row.audit.provider] * 2 + provinceDeficit * 30 + categoryDeficit * 18 - Math.max(domainCount, nameCount) * 5;
      if (isNew && uniqueCompanies < diversityGoal) score += 1_000;
      else if (isNew) score += 10;
      if (row.salaryMin !== '') score += 0.5;
      score += stableTieBreaker(row.sourceUrl) * 0.01;
      if (score > bestScore) {
        bestScore = score;
        bestIndex = index;
      }
    }
    if (bestIndex < 0) break;
    const [chosen] = available.splice(bestIndex, 1);
    const domain = websiteKey(chosen.companyWebsite);
    const name = normalized(chosen.companyName);
    domainCounts.set(domain, (domainCounts.get(domain) ?? 0) + 1);
    nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1);
    provinceCounts[chosen.province]++;
    categoryCounts[chosen.category]++;
    selected.push(chosen);
  }
  return selected;
}

function countBy<T>(rows: T[], key: (row: T) => string): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const row of rows) increment(counts, key(row));
  return Object.fromEntries(Object.entries(counts).sort(([a], [b]) => a.localeCompare(b)));
}

function validateSelected(rows: Candidate[]): string[] {
  const errors: string[] = [];
  if (rows.length < TARGET_ROWS) errors.push(`only ${rows.length} rows; need ${TARGET_ROWS}`);
  const companyDomains = countBy(rows, (row) => websiteKey(row.companyWebsite));
  const companyNameCounts = countBy(rows, (row) => normalized(row.companyName));
  if (Object.keys(companyDomains).length < TARGET_COMPANIES) errors.push(`only ${Object.keys(companyDomains).length} unique company domains; need ${TARGET_COMPANIES}`);
  if (Object.keys(companyNameCounts).length < TARGET_COMPANIES) errors.push(`only ${Object.keys(companyNameCounts).length} unique company names; need ${TARGET_COMPANIES}`);
  for (const [company, count] of Object.entries(companyDomains)) if (count > 3) errors.push(`${company} has ${count} rows (max 3)`);
  for (const [company, count] of Object.entries(companyNameCounts)) if (count > 3) errors.push(`${company} company name has ${count} rows (max 3)`);
  const sources = new Set<string>();
  const applyUrls = new Set<string>();
  for (const [index, row] of rows.entries()) {
    if (sources.has(row.sourceUrl)) errors.push(`duplicate sourceUrl at selected row ${index + 1}`);
    if (applyUrls.has(row.applyUrl)) errors.push(`duplicate applyUrl at selected row ${index + 1}`);
    sources.add(row.sourceUrl);
    applyUrls.add(row.applyUrl);
    if (wordCount(row.description) < 100) errors.push(`description under 100 words at selected row ${index + 1}`);
    if (!row.companyWebsite.startsWith('https://') || !row.applyUrl.startsWith('https://') || !row.sourceUrl.startsWith('https://')) errors.push(`non-HTTPS URL at selected row ${index + 1}`);
    if (row.salaryMin === '' && (row.salaryMax !== '' || row.salaryPeriod !== '')) errors.push(`incomplete salary at selected row ${index + 1}`);
    if (row.salaryMin !== '' && row.salaryPeriod === '') errors.push(`salary period missing at selected row ${index + 1}`);
  }
  if (!PILOT_MODE && rows.length) {
    const provinceCounts = countBy(rows, (row) => row.province);
    const categoryCounts = countBy(rows, (row) => row.category);
    if (Object.keys(provinceCounts).length < 8) errors.push(`only ${Object.keys(provinceCounts).length} provinces/territories represented; need at least 8`);
    for (const province of ['ON', 'QC', 'BC', 'AB'] as Province[]) {
      if (!provinceCounts[province]) errors.push(`core province ${province} is missing`);
    }
    for (const category of VALID_CATEGORIES) {
      if ((categoryCounts[category] ?? 0) < 10) errors.push(`category ${category} has fewer than 10 rows`);
    }
    const share = (province: Province): number => (provinceCounts[province] ?? 0) / rows.length;
    const shareBand = (province: Province, min: number, max: number): void => {
      const value = share(province);
      if (value < min || value > max) errors.push(`${province} share ${(value * 100).toFixed(1)}% outside ${(min * 100).toFixed(0)}-${(max * 100).toFixed(0)}% quality band`);
    };
    shareBand('ON', 0.30, 0.45);
    shareBand('QC', 0.12, 0.28);
    shareBand('BC', 0.07, 0.18);
    shareBand('AB', 0.06, 0.16);
    const secondaryShare = (['MB', 'SK', 'NS', 'NB'] as Province[]).reduce((sum, province) => sum + share(province), 0);
    if (secondaryShare < 0.08) errors.push(`MB/SK/NS/NB combined share ${(secondaryShare * 100).toFixed(1)}% below 8%`);
    const smallShare = (['NL', 'PE', 'NT', 'NU', 'YT'] as Province[]).reduce((sum, province) => sum + share(province), 0);
    if (smallShare < 0.01) errors.push(`NL/PE/territories combined share ${(smallShare * 100).toFixed(1)}% below 1%`);
  }
  return errors;
}

function csvOnly(row: Candidate): CsvRow {
  const csv = { ...row } as Partial<Candidate>;
  delete csv.audit;
  return csv as CsvRow;
}

async function main(): Promise<void> {
  if (!PILOT_MODE && args.has('--skip-url-verification')) throw new Error('--skip-url-verification is allowed only with --pilot');
  await fs.mkdir(STATE_DIR, { recursive: true });
  console.log(`State directory: ${STATE_DIR}`);
  const discovery = await discoverTenants();
  if (args.has('--discovery-only')) return;

  const allCandidates: Candidate[] = [];
  const providerCaches: Partial<Record<Provider, ProviderCache>> = {};
  for (const provider of selectedProviders()) {
    const cache = await collectProvider(provider, discovery[provider]);
    providerCaches[provider] = cache;
    allCandidates.push(...cache.candidates);
  }
  const candidateSnapshot = args.has('--collect-only')
    ? `all-candidates-${selectedProviders().join('-')}.json`
    : 'all-candidates.json';
  await writeJsonFile(path.join(STATE_DIR, candidateSnapshot), allCandidates);
  console.log(`Raw candidates: ${allCandidates.length}`);
  if (args.has('--collect-only')) return;

  const deduped = dedupeCandidates(allCandidates);
  console.log(`After source/job/fingerprint dedupe: ${deduped.length}`);
  const websiteChecked = await verifyWebsites(deduped);
  console.log(`After employer-website verification: ${websiteChecked.rows.length}`);
  const cappedPool = capPerCompany(dedupeCandidates(websiteChecked.rows), 6);
  console.log(`URL verification pool (max 6/company before liveness fallback): ${cappedPool.length} rows across ${new Set(cappedPool.map((row) => websiteKey(row.companyWebsite))).size} companies`);
  const urlChecked = args.has('--skip-url-verification')
    ? { rows: cappedPool, results: {} as Record<string, UrlVerification> }
    : await verifyPostingUrls(cappedPool);
  const liveCapped = capPerCompany(urlChecked.rows, 3);
  console.log(`After live source/apply checks and final employer cap: ${liveCapped.length}`);

  const selected = selectBalanced(liveCapped, TARGET_ROWS);
  const validationErrors = validateSelected(selected);
  const finalRows = selected.map(csvOnly);
  const report = {
    generatedAt: new Date().toISOString(),
    targetRows: TARGET_ROWS,
    targetCompanies: TARGET_COMPANIES,
    stateDirectory: STATE_DIR,
    discoveryCounts: Object.fromEntries(Object.entries(discovery).map(([provider, tenants]) => [provider, tenants.length])),
    rawCandidateCount: allCandidates.length,
    dedupedCandidateCount: deduped.length,
    websiteVerifiedCandidateCount: websiteChecked.rows.length,
    urlVerificationPoolCount: cappedPool.length,
    liveVerifiedCandidateCount: liveCapped.length,
    selectedRowCount: selected.length,
    uniqueCompanyDomains: new Set(selected.map((row) => websiteKey(row.companyWebsite))).size,
    uniqueCompanyNames: new Set(selected.map((row) => normalized(row.companyName))).size,
    providerCounts: countBy(selected, (row) => row.audit.provider),
    provinceCounts: countBy(selected, (row) => row.province),
    categoryCounts: countBy(selected, (row) => row.category),
    employmentTypeCounts: countBy(selected, (row) => row.employmentType),
    workArrangementCounts: countBy(selected, (row) => row.workArrangement),
    salaryRows: selected.filter((row) => row.salaryMin !== '').length,
    validationErrors,
    selectedEvidence: selected.map((row) => ({
      sourceUrl: row.sourceUrl,
      applyUrl: row.applyUrl,
      companyName: row.companyName,
      companyWebsite: row.companyWebsite,
      ...row.audit,
    })),
  };
  await writeJsonFile(AUDIT_JSON, report);
  console.log(JSON.stringify({ finalJson: FINAL_JSON, auditJson: AUDIT_JSON, ...report, selectedEvidence: undefined }, null, 2));
  if (validationErrors.length) {
    console.error('Final selection failed hard gates:', validationErrors);
    process.exitCode = 2;
  } else {
    await writeJsonFile(FINAL_JSON, finalRows);
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
