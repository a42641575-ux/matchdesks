/**
 * Ensure DIRECT_URL exists for Prisma (schema requires `directUrl`).
 * On Neon, strip `-pooler` from DATABASE_URL when DIRECT_URL is unset so
 * `prisma migrate` can take advisory locks on the direct endpoint.
 */
export function ensureDirectUrl() {
  if (!process.env.DIRECT_URL?.trim() && process.env.DATABASE_URL) {
    process.env.DIRECT_URL = process.env.DATABASE_URL.replace('-pooler.', '.');
    console.log(
      '[prisma] DIRECT_URL was unset; derived from DATABASE_URL (stripped -pooler).',
    );
  }
  if (!process.env.DIRECT_URL?.trim()) {
    console.error('[prisma] DIRECT_URL / DATABASE_URL missing.');
    process.exit(1);
  }
}
