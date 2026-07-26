/**
 * Ensure DATABASE_URL + DIRECT_URL exist for Prisma schema loading.
 *
 * - `prisma generate` does not connect to the DB; placeholders are fine.
 * - `prisma migrate deploy` needs the real Neon URLs (set in Vercel).
 *
 * Do NOT use `new URL()` for validation — Neon passwords often include
 * `@`, `#`, etc. which make the WHATWG URL parser throw even when Prisma
 * accepts the connection string.
 */

function cleanDbUrl(raw) {
  if (!raw) return '';
  let s = String(raw).trim();
  if (
    (s.startsWith('"') && s.endsWith('"')) ||
    (s.startsWith("'") && s.endsWith("'"))
  ) {
    s = s.slice(1, -1).trim();
  }
  return s;
}

function looksLikePostgresUrl(url) {
  return (
    typeof url === 'string' &&
    (url.startsWith('postgresql://') || url.startsWith('postgres://'))
  );
}

function toDirectNeonUrl(pooledUrl) {
  return pooledUrl.replace('-pooler.', '.');
}

function hostHint(url) {
  // Avoid full URL parsing (password special chars). Grab host-ish segment.
  const afterAt = url.split('@').pop() ?? url;
  return afterAt.split('/')[0] ?? '(unknown)';
}

/**
 * @param {{ allowPlaceholder?: boolean }} [opts]
 */
export function ensureDirectUrl(opts = {}) {
  const allowPlaceholder = opts.allowPlaceholder === true;
  const placeholder = 'postgresql://postgres:postgres@127.0.0.1:5432/postgres';

  let databaseUrl = cleanDbUrl(process.env.DATABASE_URL);
  let directUrl = cleanDbUrl(process.env.DIRECT_URL);

  if (!looksLikePostgresUrl(databaseUrl)) {
    if (!allowPlaceholder) {
      console.error(
        '[prisma] DATABASE_URL is missing or invalid (need postgresql://...).',
      );
      process.exit(1);
    }
    console.log(
      '[prisma] DATABASE_URL unset during generate; using local placeholder (no DB connect).',
    );
    databaseUrl = placeholder;
  }

  if (!looksLikePostgresUrl(directUrl)) {
    directUrl = looksLikePostgresUrl(databaseUrl)
      ? toDirectNeonUrl(databaseUrl)
      : placeholder;
    console.log(
      `[prisma] DIRECT_URL missing/invalid; using host ${hostHint(directUrl)}`,
    );
  }

  process.env.DATABASE_URL = databaseUrl;
  process.env.DIRECT_URL = directUrl;
}
