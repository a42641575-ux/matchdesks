/**
 * Ensure DATABASE_URL + DIRECT_URL exist for Prisma schema loading.
 *
 * - `prisma generate` does not connect; placeholders are fine.
 * - `prisma migrate deploy` needs a real URL from Vercel.
 *
 * Neon + Vercel integration may expose several names; we accept any of them.
 * Do NOT use `new URL()` for validation — passwords often break WHATWG parsing.
 */

const PLACEHOLDER = 'postgresql://postgres:postgres@127.0.0.1:5432/postgres';

const POOLED_CANDIDATES = [
  'DATABASE_URL',
  'POSTGRES_PRISMA_URL',
  'POSTGRES_URL',
  'DATABASE_URL_POOLED',
];

const DIRECT_CANDIDATES = [
  'DIRECT_URL',
  'DATABASE_URL_UNPOOLED',
  'POSTGRES_URL_NON_POOLING',
  'DATABASE_URL_DIRECT',
];

function cleanDbUrl(raw) {
  if (!raw) return '';
  let s = String(raw).trim();
  // Strip BOM / zero-width chars that break scheme checks.
  s = s.replace(/^\uFEFF/, '').replace(/[\u200B-\u200D\uFEFF]/g, '');
  if (
    (s.startsWith('"') && s.endsWith('"')) ||
    (s.startsWith("'") && s.endsWith("'"))
  ) {
    s = s.slice(1, -1).trim();
  }
  return s;
}

function looksLikePostgresUrl(url) {
  if (!url) return false;
  const lower = url.toLowerCase();
  return lower.startsWith('postgresql://') || lower.startsWith('postgres://');
}

function toDirectNeonUrl(pooledUrl) {
  return pooledUrl.replace('-pooler.', '.');
}

function hostHint(url) {
  const afterAt = url.split('@').pop() ?? url;
  return afterAt.split('/')[0] ?? '(unknown)';
}

function firstValidFrom(names) {
  for (const name of names) {
    const cleaned = cleanDbUrl(process.env[name]);
    if (looksLikePostgresUrl(cleaned)) {
      return { name, url: cleaned };
    }
    if (process.env[name] != null && String(process.env[name]).length > 0) {
      const raw = String(process.env[name]);
      console.log(
        `[prisma] ${name} present (len=${raw.length}) but not a postgres URL; prefix=${JSON.stringify(raw.slice(0, 20))}`,
      );
    }
  }
  return null;
}

/**
 * @param {{ allowPlaceholder?: boolean }} [opts]
 */
export function ensureDirectUrl(opts = {}) {
  const allowPlaceholder = opts.allowPlaceholder === true;

  const pooled = firstValidFrom(POOLED_CANDIDATES);
  let databaseUrl = pooled?.url ?? '';
  let databaseSource = pooled?.name ?? '';

  const direct = firstValidFrom(DIRECT_CANDIDATES);
  let directUrl = direct?.url ?? '';
  let directSource = direct?.name ?? '';

  if (!looksLikePostgresUrl(databaseUrl)) {
    if (!allowPlaceholder) {
      const keys = Object.keys(process.env)
        .filter((k) => /DATABASE|POSTGRES|DIRECT|NEON/i.test(k))
        .sort();
      console.error(
        '[prisma] No valid DATABASE_URL (postgresql://...) in the build environment.',
      );
      console.error(
        `[prisma] Related env keys present: ${keys.length ? keys.join(', ') : '(none)'}`,
      );
      console.error(
        '[prisma] In Vercel → Settings → Environment Variables, ensure DATABASE_URL exists for Production and is available at Build Time, then Redeploy.',
      );
      process.exit(1);
    }
    console.log(
      '[prisma] DATABASE_URL unset during generate; using local placeholder (no DB connect).',
    );
    databaseUrl = PLACEHOLDER;
    databaseSource = 'placeholder';
  }

  if (!looksLikePostgresUrl(directUrl)) {
    directUrl = toDirectNeonUrl(databaseUrl);
    directSource = `derived:${databaseSource}`;
    console.log(
      `[prisma] DIRECT_URL missing/invalid; derived → host ${hostHint(directUrl)}`,
    );
  }

  process.env.DATABASE_URL = databaseUrl;
  process.env.DIRECT_URL = directUrl;
  console.log(
    `[prisma] DATABASE_URL from ${databaseSource} host=${hostHint(databaseUrl)}; DIRECT_URL from ${directSource} host=${hostHint(directUrl)}`,
  );
}
