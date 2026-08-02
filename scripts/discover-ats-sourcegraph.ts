import fs from 'node:fs/promises';
import path from 'node:path';

type Provider = 'ashby' | 'greenhouse' | 'lever' | 'recruitee' | 'smartrecruiters' | 'workable' | 'workday';
type SearchProvider = Exclude<Provider, 'workday'>;
type Discovery = Record<Provider, string[]>;
type OutputMode = 'delta' | 'merge';

interface ProviderSpec {
  queryPattern: string;
  tenantPattern: RegExp;
}

interface Options {
  count: number;
  existing?: string;
  mode: OutputMode;
  output: string;
  providers: SearchProvider[];
  requestTimeoutMs: number;
  retries: number;
  searchTimeout: string;
}

interface SearchResult {
  done: boolean;
  matchCount: number;
  skipped: string[];
  tenants: string[];
}

const ALL_PROVIDERS: Provider[] = ['ashby', 'greenhouse', 'lever', 'recruitee', 'smartrecruiters', 'workable', 'workday'];
const SEARCH_PROVIDERS: SearchProvider[] = ['ashby', 'greenhouse', 'lever', 'recruitee', 'smartrecruiters', 'workable'];
const SOURCEGRAPH_ENDPOINT = 'https://sourcegraph.com/.api/search/stream';
const USER_AGENT = 'MatchDesks ATS tenant discovery/1.0 (+https://matchdesks.com)';

// Require a path segment after each tenant. This favors actual job URLs over
// examples that merely name an ATS host, while the collector remains the source
// of truth for whether a tenant currently has qualifying Canadian jobs.
const PROVIDER_SPECS: Record<SearchProvider, ProviderSpec> = {
  ashby: {
    queryPattern: String.raw`jobs\.ashbyhq\.com/[A-Za-z0-9._%-]+/`,
    tenantPattern: /jobs\.ashbyhq\.com\/([A-Za-z0-9][A-Za-z0-9._%-]{0,159})\//gi,
  },
  greenhouse: {
    queryPattern: String.raw`(?:job-boards|boards)\.greenhouse\.io/[A-Za-z0-9._%-]+/`,
    tenantPattern: /(?:job-boards|boards)\.greenhouse\.io\/([A-Za-z0-9][A-Za-z0-9._%-]{0,159})\//gi,
  },
  lever: {
    queryPattern: String.raw`jobs(?:\.eu)?\.lever\.co/[A-Za-z0-9._%-]+/`,
    tenantPattern: /jobs(?:\.eu)?\.lever\.co\/([A-Za-z0-9][A-Za-z0-9._%-]{0,159})\//gi,
  },
  recruitee: {
    queryPattern: String.raw`[A-Za-z0-9-]+\.recruitee\.com`,
    tenantPattern: /\b([A-Za-z0-9][A-Za-z0-9-]{0,79})\.recruitee\.com\b/gi,
  },
  smartrecruiters: {
    queryPattern: String.raw`jobs\.smartrecruiters\.com/[A-Za-z0-9._%-]+/`,
    tenantPattern: /jobs\.smartrecruiters\.com\/([A-Za-z0-9][A-Za-z0-9._%-]{0,159})\//gi,
  },
  workable: {
    queryPattern: String.raw`apply\.workable\.com/[A-Za-z0-9._%-]+/`,
    tenantPattern: /apply\.workable\.com\/([A-Za-z0-9][A-Za-z0-9._%-]{0,159})\//gi,
  },
};

const GENERIC_SEGMENTS = new Set([
  'acme', 'api', 'careers', 'companies', 'company', 'companyname', 'embed', 'example',
  'app', 'dead-slug', 'developers', 'docs', 'favicon.ico', 'j', 'job', 'jobs', 'my-company',
  'myco', 'oneclick-ui', 'postings', 'robots.txt', 'test', 'www',
]);

function usage(): string {
  return `Usage:
  npx tsx scripts/discover-ats-sourcegraph.ts [options]

Options:
  --existing PATH              Existing discovery.json to subtract from or merge with
  --output PATH                Output JSON path (default: /private/tmp/sourcegraph-discovery-<mode>.json)
  --mode delta|merge           Write only new tenants or a full merged discovery (default: delta)
  --providers LIST             Comma-separated subset of ashby,greenhouse,lever,recruitee,smartrecruiters,workable
  --count N                    Sourcegraph result cap per provider, 1-10000 (default: 10000)
  --search-timeout DURATION    Sourcegraph query timeout such as 1m or 90s (default: 2m)
  --request-timeout-ms N       Client request timeout (default: 180000)
  --retries N                  Retries for transient HTTP/network failures (default: 3)
  --help                       Show this help

Examples:
  npx tsx scripts/discover-ats-sourcegraph.ts \\
    --existing /private/tmp/matchdesks-jobs-batch2-20260731/discovery.json \\
    --mode delta --output /private/tmp/sourcegraph-discovery-delta.json

  npx tsx scripts/discover-ats-sourcegraph.ts \\
    --existing /private/tmp/matchdesks-jobs-batch2-20260731/discovery.json \\
    --mode merge --output /private/tmp/discovery-merged.json`;
}

function valueAfter(args: string[], index: number, name: string): string {
  const value = args[index + 1];
  if (!value || value.startsWith('--')) throw new Error(`${name} requires a value`);
  return value;
}

function positiveInteger(raw: string, name: string, maximum = Number.MAX_SAFE_INTEGER): number {
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 1 || value > maximum) {
    throw new Error(`${name} must be an integer between 1 and ${maximum}`);
  }
  return value;
}

function parseOptions(argv: string[]): Options {
  let count = 10_000;
  let existing: string | undefined;
  let mode: OutputMode = 'delta';
  let output: string | undefined;
  let providers = [...SEARCH_PROVIDERS];
  let requestTimeoutMs = 180_000;
  let retries = 3;
  let searchTimeout = '2m';

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--help' || arg === '-h') {
      console.log(usage());
      process.exit(0);
    }
    if (arg === '--existing') existing = valueAfter(argv, index++, arg);
    else if (arg === '--output') output = valueAfter(argv, index++, arg);
    else if (arg === '--mode') {
      const value = valueAfter(argv, index++, arg);
      if (value !== 'delta' && value !== 'merge') throw new Error('--mode must be delta or merge');
      mode = value;
    } else if (arg === '--providers') {
      const requested = valueAfter(argv, index++, arg).split(',').map((value) => value.trim()).filter(Boolean);
      if (requested.length === 0 || requested.some((value) => !SEARCH_PROVIDERS.includes(value as SearchProvider))) {
        throw new Error(`--providers must contain only: ${SEARCH_PROVIDERS.join(',')}`);
      }
      providers = [...new Set(requested as SearchProvider[])];
    } else if (arg === '--count') count = positiveInteger(valueAfter(argv, index++, arg), arg, 10_000);
    else if (arg === '--request-timeout-ms') requestTimeoutMs = positiveInteger(valueAfter(argv, index++, arg), arg, 900_000);
    else if (arg === '--retries') retries = positiveInteger(valueAfter(argv, index++, arg), arg, 10);
    else if (arg === '--search-timeout') {
      searchTimeout = valueAfter(argv, index++, arg);
      if (!/^\d+(?:ms|s|m|h)$/.test(searchTimeout)) throw new Error('--search-timeout must look like 90s or 2m');
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  output ??= `/private/tmp/sourcegraph-discovery-${mode}.json`;
  if (existing && mode === 'delta' && path.resolve(existing) === path.resolve(output)) {
    throw new Error('Refusing to overwrite --existing with a delta; choose a different --output path');
  }
  return { count, existing, mode, output, providers, requestTimeoutMs, retries, searchTimeout };
}

function emptyDiscovery(): Discovery {
  return { ashby: [], greenhouse: [], lever: [], recruitee: [], smartrecruiters: [], workable: [], workday: [] };
}

function normalizeTenant(raw: string): string | null {
  let decoded = raw.trim();
  try {
    decoded = decodeURIComponent(decoded);
  } catch {
    return null;
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,159}$/.test(decoded)) return null;
  if (GENERIC_SEGMENTS.has(decoded.toLowerCase())) return null;
  return decoded;
}

function identity(value: string): string {
  return value.normalize('NFKC').toLowerCase();
}

function sortAndDedupe(values: string[], provider: Provider): string[] {
  const sorted = [...values].sort((left, right) => {
    const folded = identity(left).localeCompare(identity(right), 'en');
    return folded || left.localeCompare(right, 'en');
  });
  const unique = new Map<string, string>();
  for (const raw of sorted) {
    const value = provider === 'workday' ? raw.trim() : normalizeTenant(raw);
    if (!value) continue;
    // Workday descriptors contain a host, tenant, and case-sensitive site path.
    // This script does not discover Workday, so preserve distinct path casing.
    const key = provider === 'workday' ? value : identity(value);
    if (!unique.has(key)) unique.set(key, value);
  }
  return [...unique.values()];
}

function mergePreferExisting(existing: string[], discovered: string[], provider: Provider): string[] {
  const unique = new Map<string, string>();
  for (const group of [existing, sortAndDedupe(discovered, provider)]) {
    for (const raw of group) {
      const value = provider === 'workday' ? raw.trim() : normalizeTenant(raw);
      if (!value) continue;
      const key = provider === 'workday' ? value : identity(value);
      if (!unique.has(key)) unique.set(key, value);
    }
  }
  return [...unique.values()].sort((left, right) => identity(left).localeCompare(identity(right), 'en') || left.localeCompare(right, 'en'));
}

async function readDiscovery(file: string | undefined): Promise<Discovery> {
  if (!file) return emptyDiscovery();
  const parsed = JSON.parse(await fs.readFile(file, 'utf8')) as unknown;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error(`${file} must contain a JSON object`);
  const record = parsed as Record<string, unknown>;
  const output = emptyDiscovery();
  for (const provider of ALL_PROVIDERS) {
    const value = record[provider];
    if (value === undefined) continue;
    if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
      throw new Error(`${file}: ${provider} must be an array of strings`);
    }
    output[provider] = mergePreferExisting(value as string[], [], provider);
  }
  return output;
}

function unfoldEscapedText(value: string): string {
  return value
    .replace(/\\u002[fF]/g, '/')
    .replace(/\\u003[aA]/g, ':')
    .replace(/\\\//g, '/')
    .replace(/&(?:sol|#47|#x2f);/gi, '/');
}

function extractTenants(value: unknown, pattern: RegExp, tenants: Set<string>): void {
  if (typeof value === 'string') {
    const text = unfoldEscapedText(value);
    pattern.lastIndex = 0;
    for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
      const tenant = normalizeTenant(match[1]);
      if (tenant) tenants.add(tenant);
      if (match[0].length === 0) pattern.lastIndex += 1;
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) extractTenants(item, pattern, tenants);
    return;
  }
  if (value && typeof value === 'object') {
    for (const child of Object.values(value as Record<string, unknown>)) extractTenants(child, pattern, tenants);
  }
}

async function consumeSse(response: Response, spec: ProviderSpec): Promise<SearchResult> {
  if (!response.body) throw new Error('Sourcegraph returned no response body');
  const tenants = new Set<string>();
  const skipped = new Set<string>();
  let done = false;
  let matchCount = 0;
  let eventName = 'message';
  let dataLines: string[] = [];

  const dispatch = (): void => {
    if (dataLines.length === 0) {
      eventName = 'message';
      return;
    }
    const raw = dataLines.join('\n');
    dataLines = [];
    let payload: unknown;
    try {
      payload = JSON.parse(raw);
    } catch {
      throw new Error(`Malformed Sourcegraph SSE JSON in ${eventName} event`);
    }
    if (eventName === 'matches') extractTenants(payload, spec.tenantPattern, tenants);
    else if (eventName === 'progress' && payload && typeof payload === 'object') {
      const progress = payload as { done?: unknown; matchCount?: unknown; skipped?: unknown };
      if (progress.done === true) done = true;
      if (typeof progress.matchCount === 'number') matchCount = Math.max(matchCount, progress.matchCount);
      if (Array.isArray(progress.skipped)) {
        for (const item of progress.skipped) {
          if (item && typeof item === 'object' && typeof (item as { reason?: unknown }).reason === 'string') {
            skipped.add((item as { reason: string }).reason);
          }
        }
      }
    } else if (eventName === 'error') {
      const detail = typeof payload === 'string' ? payload : JSON.stringify(payload);
      throw new Error(`Sourcegraph search error: ${detail}`);
    }
    eventName = 'message';
  };

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  while (true) {
    const { done: streamDone, value } = await reader.read();
    buffer += decoder.decode(value, { stream: !streamDone });
    let newline = buffer.indexOf('\n');
    while (newline >= 0) {
      let line = buffer.slice(0, newline);
      buffer = buffer.slice(newline + 1);
      if (line.endsWith('\r')) line = line.slice(0, -1);
      if (line === '') dispatch();
      else if (!line.startsWith(':')) {
        const separator = line.indexOf(':');
        const field = separator < 0 ? line : line.slice(0, separator);
        let fieldValue = separator < 0 ? '' : line.slice(separator + 1);
        if (fieldValue.startsWith(' ')) fieldValue = fieldValue.slice(1);
        if (field === 'event') eventName = fieldValue;
        else if (field === 'data') dataLines.push(fieldValue);
      }
      newline = buffer.indexOf('\n');
    }
    if (streamDone) break;
  }
  if (buffer.endsWith('\r')) buffer = buffer.slice(0, -1);
  if (buffer) {
    const separator = buffer.indexOf(':');
    const field = separator < 0 ? buffer : buffer.slice(0, separator);
    let fieldValue = separator < 0 ? '' : buffer.slice(separator + 1);
    if (fieldValue.startsWith(' ')) fieldValue = fieldValue.slice(1);
    if (field === 'event') eventName = fieldValue;
    else if (field === 'data') dataLines.push(fieldValue);
  }
  dispatch();
  return { done, matchCount, skipped: [...skipped].sort(), tenants: sortAndDedupe([...tenants], 'ashby') };
}

function retryableStatus(status: number): boolean {
  return status === 408 || status === 425 || status === 429 || status >= 500;
}

async function delay(milliseconds: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function searchProvider(provider: SearchProvider, options: Options): Promise<SearchResult> {
  const spec = PROVIDER_SPECS[provider];
  const query = `context:global patternType:regexp ${spec.queryPattern} type:file count:${options.count} timeout:${options.searchTimeout}`;
  const endpoint = new URL(SOURCEGRAPH_ENDPOINT);
  endpoint.searchParams.set('q', query);

  let lastError: unknown;
  for (let attempt = 1; attempt <= options.retries + 1; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.requestTimeoutMs);
    try {
      const response = await fetch(endpoint, {
        headers: { accept: 'text/event-stream', 'user-agent': USER_AGENT },
        redirect: 'follow',
        signal: controller.signal,
      });
      if (!response.ok) {
        const detail = (await response.text()).slice(0, 500).replace(/\s+/g, ' ');
        const error = new Error(`Sourcegraph HTTP ${response.status}: ${detail}`);
        if (!retryableStatus(response.status)) throw error;
        lastError = error;
      } else {
        const result = await consumeSse(response, spec);
        if (!result.done) throw new Error('Sourcegraph stream ended without a done progress event');
        return result;
      }
    } catch (error) {
      lastError = error;
      if (error instanceof Error && error.message.startsWith('Sourcegraph HTTP ') && !/HTTP (?:408|425|429|5\d\d):/.test(error.message)) {
        throw error;
      }
    } finally {
      clearTimeout(timer);
    }
    if (attempt <= options.retries) await delay(Math.min(15_000, 750 * (2 ** (attempt - 1))));
  }
  throw lastError instanceof Error ? lastError : new Error(`Sourcegraph search failed for ${provider}`);
}

async function writeJsonAtomic(file: string, value: unknown): Promise<void> {
  const resolved = path.resolve(file);
  await fs.mkdir(path.dirname(resolved), { recursive: true });
  const temporary = `${resolved}.tmp-${process.pid}`;
  await fs.writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  await fs.rename(temporary, resolved);
}

async function main(): Promise<void> {
  const options = parseOptions(process.argv.slice(2));
  const existing = await readDiscovery(options.existing);
  const discovered = emptyDiscovery();
  const searchReports: Partial<Record<SearchProvider, SearchResult>> = {};

  console.log(`Sourcegraph ATS discovery: ${options.mode} mode, count ${options.count} per provider`);
  for (const provider of options.providers) {
    process.stdout.write(`Searching ${provider}... `);
    const result = await searchProvider(provider, options);
    discovered[provider] = result.tenants;
    searchReports[provider] = result;
    console.log(`${result.tenants.length} tenants from ${result.matchCount} matches${result.skipped.length ? `; skipped flags: ${result.skipped.join(',')}` : ''}`);
  }

  const output = emptyDiscovery();
  const counts: Record<string, { discovered: number; existing: number; output: number }> = {};
  for (const provider of ALL_PROVIDERS) {
    const existingKeys = new Set(existing[provider].map((tenant) => provider === 'workday' ? tenant : identity(tenant)));
    const delta = discovered[provider].filter((tenant) => !existingKeys.has(provider === 'workday' ? tenant : identity(tenant)));
    output[provider] = options.mode === 'merge'
      ? mergePreferExisting(existing[provider], discovered[provider], provider)
      : sortAndDedupe(delta, provider);
    counts[provider] = {
      discovered: discovered[provider].length,
      existing: existing[provider].length,
      output: output[provider].length,
    };
  }

  await writeJsonAtomic(options.output, output);
  console.log(`Wrote ${path.resolve(options.output)}`);
  console.log(JSON.stringify(counts, null, 2));
  if (Object.values(searchReports).some((report) => report?.skipped.includes('shard-match-limit'))) {
    console.log('Note: Sourcegraph reported per-shard match limits; tenant results are discovery candidates, not an exhaustive registry.');
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.stack ?? error.message : String(error));
  process.exitCode = 1;
});
