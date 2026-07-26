/**
 * Ensure DIRECT_URL exists for Prisma (schema requires `directUrl`).
 * On Neon, strip `-pooler` from DATABASE_URL when DIRECT_URL is unset/invalid
 * so `prisma migrate` can take advisory locks on the direct endpoint.
 */

function cleanDbUrl(raw) {
  if (!raw) return '';
  let s = String(raw).trim();
  // Vercel / .env sometimes store values with wrapping quotes.
  if (
    (s.startsWith('"') && s.endsWith('"')) ||
    (s.startsWith("'") && s.endsWith("'"))
  ) {
    s = s.slice(1, -1).trim();
  }
  return s;
}

function isValidPrismaPostgresUrl(url) {
  if (!url) return false;
  try {
    const u = new URL(url);
    return u.protocol === 'postgresql:' || u.protocol === 'postgres:';
  } catch {
    return false;
  }
}

function toDirectNeonUrl(pooledUrl) {
  // ep-xxx-pooler.c-9... → ep-xxx.c-9...
  // ep-xxx-pooler.us-east-1... → ep-xxx.us-east-1...
  return pooledUrl.replace('-pooler.', '.');
}

function hostOf(url) {
  try {
    return new URL(url).host;
  } catch {
    return '(unparseable)';
  }
}

export function ensureDirectUrl() {
  const databaseUrl = cleanDbUrl(process.env.DATABASE_URL);
  let directUrl = cleanDbUrl(process.env.DIRECT_URL);

  if (databaseUrl) process.env.DATABASE_URL = databaseUrl;

  if (!isValidPrismaPostgresUrl(directUrl) && isValidPrismaPostgresUrl(databaseUrl)) {
    directUrl = toDirectNeonUrl(databaseUrl);
    console.log(
      `[prisma] DIRECT_URL missing/invalid; derived from DATABASE_URL → host ${hostOf(directUrl)}`,
    );
  }

  if (!isValidPrismaPostgresUrl(databaseUrl)) {
    console.error(
      '[prisma] DATABASE_URL is missing or invalid (need postgresql://...).',
    );
    process.exit(1);
  }
  if (!isValidPrismaPostgresUrl(directUrl)) {
    console.error(
      '[prisma] DIRECT_URL is missing or invalid (need postgresql://...).',
    );
    process.exit(1);
  }

  process.env.DIRECT_URL = directUrl;
  console.log(
    `[prisma] using DATABASE_URL host=${hostOf(databaseUrl)} DIRECT_URL host=${hostOf(directUrl)}`,
  );
}
