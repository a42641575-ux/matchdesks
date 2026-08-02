import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { gunzipSync } from 'node:zlib';

interface Options {
  crawls: string[];
  indexDir: string;
  output: string;
}

interface ZipnumBlock {
  filename: string;
  offset: number;
  length: number;
}

interface CrawlResult {
  blocks: number;
  crawl: string;
  records: number;
  tenants: string[];
}

const DEFAULT_CRAWLS = ['CC-MAIN-2026-30', 'CC-MAIN-2026-25', 'CC-MAIN-2025-05'];
const PRIMARY_CRAWL = DEFAULT_CRAWLS[0];
const SURT_PREFIX = 'hr,breezy,';
const USER_AGENT = 'MatchDesks Breezy tenant discovery/1.0 (+https://matchdesks.com)';

const GENERIC_TENANTS = new Set([
  'acme', 'admin', 'api', 'app', 'apply', 'asset', 'assets', 'auth', 'blog', 'breezy',
  'careers', 'cdn', 'dashboard', 'demo', 'dev', 'developer', 'developers', 'docs',
  'documentation', 'email', 'embed', 'example', 'files', 'help', 'images', 'img',
  'integrations', 'job', 'jobs', 'localhost', 'login', 'mail', 'marketplace', 'media',
  'mobile', 'oauth', 'qa', 'sample', 'sandbox', 'staging', 'static', 'status', 'support',
  'test', 'testing', 'uat', 'uploads', 'web', 'widget', 'www',
]);

function usage(): string {
  return `Usage:
  npx tsx scripts/discover-breezy-commoncrawl.ts [options]

Options:
  --output PATH       JSON array output (default: /private/tmp/breezy-tenants.json)
  --index-dir PATH    Directory containing <crawl>-cluster.idx files (default: /private/tmp)
  --crawls LIST       Comma-separated crawl names (default: ${DEFAULT_CRAWLS.join(',')})
  --help              Show this help

The ${PRIMARY_CRAWL} local cluster index is required. Other default crawl indices are
automatically unioned when present.`;
}

function valueAfter(argv: string[], index: number, option: string): string {
  const value = argv[index + 1];
  if (!value || value.startsWith('--')) throw new Error(`${option} requires a value`);
  return value;
}

function parseOptions(argv: string[]): Options {
  let crawls = [...DEFAULT_CRAWLS];
  let indexDir = '/private/tmp';
  let output = '/private/tmp/breezy-tenants.json';
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--help' || arg === '-h') {
      console.log(usage());
      process.exit(0);
    }
    if (arg === '--output') output = valueAfter(argv, index++, arg);
    else if (arg.startsWith('--output=')) output = arg.slice('--output='.length);
    else if (arg === '--index-dir') indexDir = valueAfter(argv, index++, arg);
    else if (arg.startsWith('--index-dir=')) indexDir = arg.slice('--index-dir='.length);
    else if (arg === '--crawls') crawls = valueAfter(argv, index++, arg).split(',').map((value) => value.trim()).filter(Boolean);
    else if (arg.startsWith('--crawls=')) crawls = arg.slice('--crawls='.length).split(',').map((value) => value.trim()).filter(Boolean);
    else throw new Error(`Unknown argument: ${arg}`);
  }
  if (!output.trim()) throw new Error('--output cannot be empty');
  if (!indexDir.trim()) throw new Error('--index-dir cannot be empty');
  if (!crawls.length || crawls.some((crawl) => !/^CC-MAIN-\d{4}-\d{2}$/.test(crawl))) {
    throw new Error('--crawls must contain comma-separated names such as CC-MAIN-2026-30');
  }
  return { crawls: [...new Set(crawls)], indexDir: path.resolve(indexDir), output: path.resolve(output) };
}

function parseZipnumBlock(line: string): { block: ZipnumBlock; key: string } | null {
  const fields = line.split('\t');
  if (fields.length < 4) return null;
  const timestampSeparator = fields[0].lastIndexOf(' ');
  const key = timestampSeparator > 0 ? fields[0].slice(0, timestampSeparator) : fields[0];
  const offset = Number(fields[2]);
  const length = Number(fields[3]);
  if (!key || !fields[1] || !Number.isSafeInteger(offset) || !Number.isSafeInteger(length) || offset < 0 || length <= 0) return null;
  return { key, block: { filename: fields[1], offset, length } };
}

async function fileExists(file: string): Promise<boolean> {
  try {
    return (await fs.stat(file)).isFile();
  } catch {
    return false;
  }
}

async function blocksForBreezy(clusterFile: string): Promise<ZipnumBlock[]> {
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
  const unique = new Map(blocks.map((block) => [`${block.filename}:${block.offset}:${block.length}`, block]));
  return [...unique.values()];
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
        headers: {
          accept: 'application/octet-stream',
          range: `bytes=${start}-${end}`,
          'user-agent': USER_AGENT,
        },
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
      if (attempt === attempts) throw new Error(`${crawl} ${block.filename}:${start}: ${error instanceof Error ? error.message : String(error)}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 700 * attempt));
  }
  throw new Error(`Unable to fetch ${crawl} ${block.filename}:${start}`);
}

async function mapLimit<T, U>(values: T[], concurrency: number, mapper: (value: T) => Promise<U>): Promise<U[]> {
  const output = new Array<U>(values.length);
  let cursor = 0;
  async function worker(): Promise<void> {
    while (true) {
      const index = cursor++;
      if (index >= values.length) return;
      output[index] = await mapper(values[index]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, values.length) }, () => worker()));
  return output;
}

function tenantFromUrl(raw: string): string | null {
  let hostname: string;
  try {
    hostname = new URL(raw).hostname.toLowerCase();
  } catch {
    return null;
  }
  const match = /^([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)\.breezy\.hr$/i.exec(hostname);
  if (!match) return null;
  const tenant = match[1].toLowerCase();
  if (GENERIC_TENANTS.has(tenant)) return null;
  if (/^(?:acme|demo|dev|example|qa|sample|sandbox|staging|test|testing|uat)(?:-?\d+)?$/i.test(tenant)) return null;
  if (/^(?:demo|example|sample|sandbox|test|testing)[-_]/i.test(tenant)) return null;
  return tenant;
}

function tenantsFromDecodedBlock(decoded: string): { records: number; tenants: string[] } {
  const tenants = new Set<string>();
  let records = 0;
  for (const line of decoded.split('\n')) {
    const jsonStart = line.indexOf('{');
    if (jsonStart < 0) continue;
    try {
      const record = JSON.parse(line.slice(jsonStart)) as { status?: string; url?: string };
      if (!record.url || (record.status && record.status !== '200')) continue;
      records += 1;
      const tenant = tenantFromUrl(record.url);
      if (tenant) tenants.add(tenant);
    } catch {
      // Ignore malformed CDXJ records.
    }
  }
  return { records, tenants: [...tenants] };
}

async function discoverCrawl(crawl: string, clusterFile: string): Promise<CrawlResult> {
  const blocks = await blocksForBreezy(clusterFile);
  console.log(`${crawl}: reading ${blocks.length} Breezy ZipNum block${blocks.length === 1 ? '' : 's'}...`);
  const decoded = await mapLimit(blocks, 6, async (block) => gunzipSync(await fetchRange(crawl, block)).toString('utf8'));
  const tenants = new Set<string>();
  let records = 0;
  for (const block of decoded) {
    const parsed = tenantsFromDecodedBlock(block);
    records += parsed.records;
    for (const tenant of parsed.tenants) tenants.add(tenant);
  }
  return { blocks: blocks.length, crawl, records, tenants: [...tenants].sort((a, b) => a.localeCompare(b, 'en')) };
}

async function writeAtomic(output: string, tenants: string[]): Promise<void> {
  await fs.mkdir(path.dirname(output), { recursive: true });
  const temporary = `${output}.tmp-${process.pid}-${Date.now()}`;
  try {
    await fs.writeFile(temporary, `${JSON.stringify(tenants, null, 2)}\n`, 'utf8');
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
  if (!available.length) throw new Error('No local Common Crawl cluster indices are available');
  for (const { file } of available) {
    if (path.resolve(file) === options.output) throw new Error('Refusing to overwrite a Common Crawl cluster index');
  }

  const results: CrawlResult[] = [];
  const union = new Set<string>();
  for (const { crawl, file } of available) {
    const result = await discoverCrawl(crawl, file);
    results.push(result);
    for (const tenant of result.tenants) union.add(tenant.toLowerCase());
    console.log(`${crawl}: ${result.tenants.length} unique filtered tenants from ${result.records} status-200 records`);
  }
  const tenants = [...union].sort((a, b) => a.localeCompare(b, 'en'));
  await writeAtomic(options.output, tenants);
  console.log(JSON.stringify({
    output: options.output,
    tenantCount: tenants.length,
    crawls: results.map((result) => ({
      crawl: result.crawl,
      blocks: result.blocks,
      records: result.records,
      tenantCount: result.tenants.length,
    })),
  }, null, 2));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
