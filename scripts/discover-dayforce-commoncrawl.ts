import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { gunzipSync } from 'node:zlib';

type CultureCode = 'en-CA' | 'en-US' | 'fr-CA';
type OutputMode = 'delta' | 'merge';

interface Options {
  concurrency: number;
  crawls: string[];
  existing?: string;
  indexDir: string;
  liveCanada: boolean;
  maxPages: number;
  mode: OutputMode;
  output: string;
}

interface ZipnumBlock {
  filename: string;
  length: number;
  offset: number;
}

interface DayforceBoard {
  board: string;
  culture: CultureCode;
  tenant: string;
}

interface CrawlResult {
  blocks: number;
  boards: DayforceBoard[];
  crawl: string;
  records: number;
}

interface DayforceLocation {
  cityName?: unknown;
  isoCountryCode?: unknown;
  stateCode?: unknown;
}

interface DayforcePosting {
  postingLocations?: unknown;
}

interface DayforceSearchResponse {
  jobPostings?: unknown;
  maxCount?: unknown;
}

const DEFAULT_CRAWLS = ['CC-MAIN-2026-30', 'CC-MAIN-2026-25', 'CC-MAIN-2025-05'];
const PRIMARY_CRAWL = DEFAULT_CRAWLS[0];
const SURT_PREFIX = 'com,dayforcehcm,jobs)';
const DAYFORCE_HOST = 'https://jobs.dayforcehcm.com';
const USER_AGENT = 'MatchDesks Dayforce tenant discovery/1.0 (+https://matchdesks.com)';
const BROWSER_USER_AGENT = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/139 Safari/537.36';
const PAGE_SIZE = 25;

const GENERIC_SEGMENTS = new Set([
  '_next', 'api', 'app', 'auth', 'candidate', 'candidateportal', 'careers', 'client',
  'company', 'companyname', 'demo', 'docs', 'example', 'home', 'job', 'jobs',
  'languages', 'login', 'sample', 'search', 'test', 'testing', 'www',
]);

function usage(): string {
  return `Usage:
  npx tsx scripts/discover-dayforce-commoncrawl.ts [options]

Options:
  --output PATH          Output JSON path (default: /private/tmp/dayforce-discovery-<mode>.json)
  --existing PATH        Existing discovery JSON to subtract from or merge with
  --mode delta|merge     Write new Dayforce boards or a full merged discovery (default: delta)
  --index-dir PATH       Directory containing <crawl>-cluster.idx files (default: /private/tmp)
  --crawls LIST          Comma-separated crawl names (default: ${DEFAULT_CRAWLS.join(',')})
  --live-canada          Keep only boards with a current job having a Canadian city and province
  --max-pages N          Maximum 25-job pages per board for --live-canada (default: 8)
  --concurrency N        Concurrent Common Crawl/API requests, 1-24 (default: 8)
  --help                 Show this help

Each Dayforce board is encoded as tenant|careerSiteXRefCode|cultureCode so it can
be stored in discovery.json without losing the board and locale required by the API.`;
}

function valueAfter(argv: string[], index: number, option: string): string {
  const value = argv[index + 1];
  if (!value || value.startsWith('--')) throw new Error(`${option} requires a value`);
  return value;
}

function positiveInteger(raw: string, option: string, maximum: number): number {
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 1 || value > maximum) {
    throw new Error(`${option} must be an integer between 1 and ${maximum}`);
  }
  return value;
}

function parseOptions(argv: string[]): Options {
  let concurrency = 8;
  let crawls = [...DEFAULT_CRAWLS];
  let existing: string | undefined;
  let indexDir = '/private/tmp';
  let liveCanada = false;
  let maxPages = 8;
  let mode: OutputMode = 'delta';
  let output: string | undefined;

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--help' || arg === '-h') {
      console.log(usage());
      process.exit(0);
    }
    if (arg === '--output') output = valueAfter(argv, index++, arg);
    else if (arg.startsWith('--output=')) output = arg.slice('--output='.length);
    else if (arg === '--existing') existing = valueAfter(argv, index++, arg);
    else if (arg.startsWith('--existing=')) existing = arg.slice('--existing='.length);
    else if (arg === '--mode') {
      const value = valueAfter(argv, index++, arg);
      if (value !== 'delta' && value !== 'merge') throw new Error('--mode must be delta or merge');
      mode = value;
    } else if (arg.startsWith('--mode=')) {
      const value = arg.slice('--mode='.length);
      if (value !== 'delta' && value !== 'merge') throw new Error('--mode must be delta or merge');
      mode = value;
    } else if (arg === '--index-dir') indexDir = valueAfter(argv, index++, arg);
    else if (arg.startsWith('--index-dir=')) indexDir = arg.slice('--index-dir='.length);
    else if (arg === '--crawls') crawls = valueAfter(argv, index++, arg).split(',').map((value) => value.trim()).filter(Boolean);
    else if (arg.startsWith('--crawls=')) crawls = arg.slice('--crawls='.length).split(',').map((value) => value.trim()).filter(Boolean);
    else if (arg === '--live-canada') liveCanada = true;
    else if (arg === '--max-pages') maxPages = positiveInteger(valueAfter(argv, index++, arg), arg, 40);
    else if (arg.startsWith('--max-pages=')) maxPages = positiveInteger(arg.slice('--max-pages='.length), '--max-pages', 40);
    else if (arg === '--concurrency') concurrency = positiveInteger(valueAfter(argv, index++, arg), arg, 24);
    else if (arg.startsWith('--concurrency=')) concurrency = positiveInteger(arg.slice('--concurrency='.length), '--concurrency', 24);
    else throw new Error(`Unknown argument: ${arg}`);
  }

  if (!crawls.length || crawls.some((crawl) => !/^CC-MAIN-\d{4}-\d{2}$/.test(crawl))) {
    throw new Error('--crawls must contain comma-separated names such as CC-MAIN-2026-30');
  }
  output ??= `/private/tmp/dayforce-discovery-${mode}.json`;
  if (existing && mode === 'delta' && path.resolve(existing) === path.resolve(output)) {
    throw new Error('Refusing to overwrite --existing with a delta; choose a different --output path');
  }
  return {
    concurrency,
    crawls: [...new Set(crawls)],
    existing: existing ? path.resolve(existing) : undefined,
    indexDir: path.resolve(indexDir),
    liveCanada,
    maxPages,
    mode,
    output: path.resolve(output),
  };
}

function parseZipnumBlock(line: string): { block: ZipnumBlock; key: string } | null {
  const fields = line.split('\t');
  if (fields.length < 4) return null;
  const timestampSeparator = fields[0].lastIndexOf(' ');
  const key = timestampSeparator > 0 ? fields[0].slice(0, timestampSeparator) : fields[0];
  const offset = Number(fields[2]);
  const length = Number(fields[3]);
  if (!key || !fields[1] || !Number.isSafeInteger(offset) || !Number.isSafeInteger(length) || offset < 0 || length <= 0) return null;
  return { key, block: { filename: fields[1], length, offset } };
}

async function fileExists(file: string): Promise<boolean> {
  try {
    return (await fs.stat(file)).isFile();
  } catch {
    return false;
  }
}

async function blocksForDayforce(clusterFile: string): Promise<ZipnumBlock[]> {
  const stream = createInterface({ input: createReadStream(clusterFile, { encoding: 'utf8' }), crlfDelay: Infinity });
  const blocks: ZipnumBlock[] = [];
  let previous: ZipnumBlock | null = null;
  let started = false;
  for await (const line of stream) {
    const parsed = parseZipnumBlock(line);
    if (!parsed) continue;
    if (!started && parsed.key >= SURT_PREFIX) {
      started = true;
      if (previous) blocks.push(previous);
    }
    if (started) {
      if (parsed.key >= `${SURT_PREFIX}\uffff`) break;
      blocks.push(parsed.block);
    }
    previous = parsed.block;
  }
  return [...new Map(blocks.map((block) => [`${block.filename}:${block.offset}:${block.length}`, block])).values()];
}

async function fetchRange(crawl: string, block: ZipnumBlock, attempts = 4): Promise<Buffer> {
  const start = block.offset;
  const end = start + block.length - 1;
  const url = `https://data.commoncrawl.org/cc-index/collections/${crawl}/indexes/${block.filename}`;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 60_000);
    try {
      const response = await fetch(url, {
        headers: { accept: 'application/octet-stream', range: `bytes=${start}-${end}`, 'user-agent': USER_AGENT },
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (response.status === 206) {
        const bytes = Buffer.from(await response.arrayBuffer());
        if (bytes.length !== block.length) throw new Error(`range length ${bytes.length}, expected ${block.length}`);
        return bytes;
      }
      await response.body?.cancel();
      if (response.status !== 429 && response.status < 500) throw new Error(`HTTP ${response.status}`);
    } catch (error) {
      clearTimeout(timer);
      if (attempt === attempts) {
        throw new Error(`${crawl} ${block.filename}:${start}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 700 * attempt));
  }
  throw new Error(`Unable to fetch ${crawl} ${block.filename}:${start}`);
}

async function mapLimit<T, U>(values: T[], concurrency: number, mapper: (value: T, index: number) => Promise<U>): Promise<U[]> {
  const output = new Array<U>(values.length);
  let cursor = 0;
  async function worker(): Promise<void> {
    while (true) {
      const index = cursor++;
      if (index >= values.length) return;
      output[index] = await mapper(values[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, values.length) }, () => worker()));
  return output;
}

function validTenant(value: string): boolean {
  return value.length <= 100 && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value) && !GENERIC_SEGMENTS.has(value.toLowerCase());
}

function validBoard(value: string): boolean {
  // CANDIDATEPORTAL is Dayforce's standard public career-site code, so unlike
  // tenant namespaces it must not be rejected as a generic path segment.
  return value.length <= 160 && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value);
}

function normalizedCulture(raw: string | undefined): CultureCode | null {
  const culture = raw?.toLowerCase();
  if (culture === 'en-ca') return 'en-CA';
  if (culture === 'fr-ca') return 'fr-CA';
  if (culture === 'en-us') return 'en-US';
  return null;
}

function boardFromUrl(raw: string): DayforceBoard | null {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }
  if (parsed.hostname.toLowerCase() !== 'jobs.dayforcehcm.com') return null;
  const segments = parsed.pathname.split('/').filter(Boolean).map((segment) => {
    try {
      return decodeURIComponent(segment);
    } catch {
      return '';
    }
  });
  const culture = normalizedCulture(segments[0]);
  const offset = culture ? 1 : 0;
  const tenant = segments[offset] ?? '';
  const board = segments[offset + 1] ?? '';
  if (!validTenant(tenant) || !validBoard(board)) return null;
  return { board, culture: culture ?? 'en-US', tenant: tenant.toLowerCase() };
}

function boardKey(board: DayforceBoard): string {
  return `${board.tenant.toLowerCase()}|${board.board.toLowerCase()}`;
}

function cultureScore(culture: CultureCode): number {
  return culture === 'en-CA' ? 3 : culture === 'fr-CA' ? 2 : 1;
}

function encodedBoard(board: DayforceBoard): string {
  return `${board.tenant}|${board.board}|${board.culture}`;
}

function boardsFromDecodedBlock(decoded: string): { boards: DayforceBoard[]; records: number } {
  const boards = new Map<string, DayforceBoard>();
  let records = 0;
  for (const line of decoded.split('\n')) {
    const jsonStart = line.indexOf('{');
    if (jsonStart < 0) continue;
    try {
      const record = JSON.parse(line.slice(jsonStart)) as { status?: string; url?: string };
      if (!record.url || (record.status && record.status !== '200')) continue;
      records += 1;
      const board = boardFromUrl(record.url);
      if (!board) continue;
      const key = boardKey(board);
      const existing = boards.get(key);
      if (!existing || cultureScore(board.culture) > cultureScore(existing.culture)) boards.set(key, board);
    } catch {
      // Ignore malformed CDXJ records.
    }
  }
  return { boards: [...boards.values()], records };
}

async function discoverCrawl(crawl: string, clusterFile: string, concurrency: number): Promise<CrawlResult> {
  const blocks = await blocksForDayforce(clusterFile);
  console.log(`${crawl}: reading ${blocks.length} Dayforce ZipNum block${blocks.length === 1 ? '' : 's'}...`);
  const decoded = await mapLimit(blocks, concurrency, async (block) => gunzipSync(await fetchRange(crawl, block)).toString('utf8'));
  const boards = new Map<string, DayforceBoard>();
  let records = 0;
  for (const block of decoded) {
    const parsed = boardsFromDecodedBlock(block);
    records += parsed.records;
    for (const board of parsed.boards) {
      const key = boardKey(board);
      const existing = boards.get(key);
      if (!existing || cultureScore(board.culture) > cultureScore(existing.culture)) boards.set(key, board);
    }
  }
  return { blocks: blocks.length, boards: [...boards.values()], crawl, records };
}

function cookiesFrom(response: Response): string {
  const headers = response.headers as Headers & { getSetCookie?: () => string[] };
  const raw = typeof headers.getSetCookie === 'function'
    ? headers.getSetCookie()
    : (headers.get('set-cookie') ?? '').split(/,(?=\s*[^;,]+=)/);
  return raw.map((cookie) => cookie.split(';', 1)[0]).filter(Boolean).join('; ');
}

async function fetchWithRetry(url: string, init: RequestInit, attempts = 3): Promise<Response | null> {
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20_000);
    try {
      const response = await fetch(url, { ...init, signal: controller.signal });
      clearTimeout(timer);
      if (response.status !== 429 && response.status < 500) return response;
      await response.body?.cancel();
    } catch {
      clearTimeout(timer);
    }
    if (attempt < attempts) await new Promise((resolve) => setTimeout(resolve, 500 * attempt));
  }
  return null;
}

function hasCompleteCanadianLocation(posting: DayforcePosting): boolean {
  if (!Array.isArray(posting.postingLocations)) return false;
  return posting.postingLocations.some((value) => {
    if (!value || typeof value !== 'object') return false;
    const location = value as DayforceLocation;
    return location.isoCountryCode === 'CA'
      && typeof location.cityName === 'string' && location.cityName.trim().length > 0
      && typeof location.stateCode === 'string' && location.stateCode.trim().length > 0;
  });
}

function postingsFrom(value: unknown): DayforcePosting[] {
  if (!Array.isArray(value)) return [];
  return value.filter((posting): posting is DayforcePosting => Boolean(posting) && typeof posting === 'object');
}

async function csrfSession(): Promise<{ cookie: string; token: string }> {
  const response = await fetchWithRetry(`${DAYFORCE_HOST}/api/auth/csrf`, {
    headers: { accept: 'application/json', 'user-agent': BROWSER_USER_AGENT },
  });
  if (!response?.ok) throw new Error(`Dayforce CSRF bootstrap failed (${response?.status ?? 'network'})`);
  const payload = await response.json() as { csrfToken?: unknown };
  if (typeof payload.csrfToken !== 'string' || payload.csrfToken.length < 32) throw new Error('Dayforce CSRF bootstrap returned no token');
  return { cookie: cookiesFrom(response), token: payload.csrfToken };
}

async function boardHasLiveCanadianJob(
  board: DayforceBoard,
  session: { cookie: string; token: string },
  maxPages: number,
): Promise<boolean> {
  for (let page = 0; page < maxPages; page += 1) {
    const response = await fetchWithRetry(`${DAYFORCE_HOST}/api/geo/${encodeURIComponent(board.tenant)}/jobposting/search`, {
      body: JSON.stringify({
        clientNamespace: board.tenant,
        cultureCode: board.culture,
        distanceUnit: board.culture === 'en-US' ? 1 : 0,
        jobBoardCode: board.board,
        paginationStart: page * PAGE_SIZE,
      }),
      headers: {
        accept: 'application/json, text/plain, */*',
        cookie: session.cookie,
        'content-type': 'application/json',
        'user-agent': BROWSER_USER_AGENT,
        'x-csrf-token': session.token,
      },
      method: 'POST',
    });
    if (!response?.ok) return false;
    const payload = await response.json() as DayforceSearchResponse;
    const postings = postingsFrom(payload.jobPostings);
    if (postings.some(hasCompleteCanadianLocation)) return true;
    const maxCount = typeof payload.maxCount === 'number' ? payload.maxCount : Number(payload.maxCount);
    if (postings.length < PAGE_SIZE || !Number.isFinite(maxCount) || (page + 1) * PAGE_SIZE >= maxCount) return false;
  }
  return false;
}

async function readExisting(file: string | undefined): Promise<Record<string, unknown>> {
  if (!file) return {};
  const parsed = JSON.parse(await fs.readFile(file, 'utf8')) as unknown;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('--existing must contain a JSON object');
  return parsed as Record<string, unknown>;
}

function existingDayforce(value: unknown): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) throw new Error('existing dayforce discovery must be a string array');
  return value as string[];
}

async function writeAtomic(output: string, value: Record<string, unknown>): Promise<void> {
  await fs.mkdir(path.dirname(output), { recursive: true });
  const temporary = `${output}.tmp-${process.pid}-${Date.now()}`;
  try {
    await fs.writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
    await fs.rename(temporary, output);
  } catch (error) {
    await fs.rm(temporary, { force: true });
    throw error;
  }
}

async function main(): Promise<void> {
  const options = parseOptions(process.argv.slice(2));
  const primaryIndex = path.join(options.indexDir, `${PRIMARY_CRAWL}-cluster.idx`);
  if (!await fileExists(primaryIndex)) throw new Error(`Required local index not found: ${primaryIndex}`);

  const available: Array<{ crawl: string; file: string }> = [];
  for (const crawl of options.crawls) {
    const file = path.join(options.indexDir, `${crawl}-cluster.idx`);
    if (await fileExists(file)) available.push({ crawl, file });
    else if (crawl === PRIMARY_CRAWL) throw new Error(`Required local index not found: ${file}`);
    else console.log(`${crawl}: local cluster index not found; skipping optional crawl`);
  }
  for (const { file } of available) {
    if (path.resolve(file) === options.output) throw new Error('Refusing to overwrite a Common Crawl cluster index');
  }

  const results: CrawlResult[] = [];
  const discovered = new Map<string, DayforceBoard>();
  for (const source of available) {
    const result = await discoverCrawl(source.crawl, source.file, options.concurrency);
    results.push(result);
    for (const board of result.boards) {
      const key = boardKey(board);
      const existing = discovered.get(key);
      if (!existing || cultureScore(board.culture) > cultureScore(existing.culture)) discovered.set(key, board);
    }
    console.log(`${source.crawl}: ${result.boards.length} tenant/board pairs from ${result.records} status-200 records`);
  }

  let boards = [...discovered.values()];
  const rawBoardCount = boards.length;
  if (options.liveCanada) {
    const session = await csrfSession();
    let checked = 0;
    const qualified = await mapLimit(boards, options.concurrency, async (board) => {
      const live = await boardHasLiveCanadianJob(board, session, options.maxPages);
      checked += 1;
      if (checked % 100 === 0 || checked === boards.length) console.log(`Dayforce live-Canada check: ${checked}/${boards.length}`);
      return live ? board : null;
    });
    boards = qualified.filter((board): board is DayforceBoard => board !== null);
  }

  const existing = await readExisting(options.existing);
  const prior = existingDayforce(existing.dayforce);
  const priorKeys = new Set(prior.map((value) => value.toLowerCase()));
  const discoveredEncoded = boards.map(encodedBoard);
  const selected = options.mode === 'delta'
    ? discoveredEncoded.filter((value) => !priorKeys.has(value.toLowerCase()))
    : [...prior, ...discoveredEncoded];
  const dayforce = [...new Map(selected.map((value) => [value.toLowerCase(), value])).values()]
    .sort((left, right) => left.localeCompare(right, 'en'));
  const output = options.mode === 'merge' ? { ...existing, dayforce } : { dayforce };
  await writeAtomic(options.output, output);

  console.log(JSON.stringify({
    crawls: results.map((result) => ({
      blocks: result.blocks,
      boardCount: result.boards.length,
      crawl: result.crawl,
      records: result.records,
    })),
    discoveredBoardCount: rawBoardCount,
    liveCanada: options.liveCanada,
    output: options.output,
    outputBoardCount: dayforce.length,
    outputTenantCount: new Set(dayforce.map((value) => value.split('|', 1)[0].toLowerCase())).size,
  }, null, 2));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
