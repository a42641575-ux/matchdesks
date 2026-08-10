import { prisma } from '@/lib/db';
import { CATEGORIES } from '@/lib/constants';
import { slugify } from '@/lib/format';
import { openJobWhere } from '@/lib/search';

/** ISR window for job listing/detail pages (1 hour). */
export const ISR_REVALIDATE_SECONDS = 3600;

/**
 * Job detail pages pre-rendered at deploy. Vercel/Next.js stack-overflows above ~5k
 * routes in one build; remaining slugs still work via ISR on first request (dynamicParams).
 */
export const BUILD_TIME_JOB_PAGE_LIMIT = 3000;

/** Slugs for the most recent active jobs — pre-built at deploy; rest ISR on demand. */
export async function getJobDetailStaticParams(): Promise<{ slug: string }[]> {
  try {
    const jobs = await prisma.job.findMany({
      where: { status: 'ACTIVE' },
      select: { slug: true },
      orderBy: { postedAt: 'desc' },
      take: BUILD_TIME_JOB_PAGE_LIMIT,
    });
    return jobs.map((j) => ({ slug: j.slug }));
  } catch (err) {
    console.error('[isr] getJobDetailStaticParams failed (DB unreachable?):', err);
    return [];
  }
}

export function getCategoryStaticParams(): { slug: string }[] {
  return CATEGORIES.map((c) => ({ slug: c.slug }));
}

export async function getCategoryCityStaticParams(): Promise<{ slug: string; city: string }[]> {
  try {
    const rows = await prisma.job.groupBy({
    by: ['category', 'city'],
    where: openJobWhere({ city: { not: null } }),
    _count: { _all: true },
  });
  const known = new Set(CATEGORIES.map((c) => c.slug));
  return rows
    .filter((r) => r.category && r.city && known.has(r.category) && r._count._all > 0)
    .map((r) => ({ slug: r.category!, city: slugify(r.city!) }));
  } catch (err) {
    console.error('[isr] getCategoryCityStaticParams failed (DB unreachable?):', err);
    return [];
  }
}

export async function getCategoryProvinceStaticParams(): Promise<{ slug: string; province: string }[]> {
  try {
    const rows = await prisma.job.groupBy({
    by: ['category', 'province'],
    where: openJobWhere({ province: { not: null } }),
    _count: { _all: true },
  });
  const known = new Set(CATEGORIES.map((c) => c.slug));
  return rows
    .filter((r) => r.category && r.province && known.has(r.category) && r._count._all > 0)
    .map((r) => ({ slug: r.category!, province: r.province!.toLowerCase() }));
  } catch (err) {
    console.error('[isr] getCategoryProvinceStaticParams failed (DB unreachable?):', err);
    return [];
  }
}
