import { prisma } from '@/lib/db';
import { CATEGORIES } from '@/lib/constants';
import { slugify } from '@/lib/format';
import { openJobWhere } from '@/lib/search';

/** ISR window for job listing/detail pages (1 hour). */
export const ISR_REVALIDATE_SECONDS = 3600;

/** Slugs for open + expired job detail pages (public, indexable). */
export async function getJobDetailStaticParams(): Promise<{ slug: string }[]> {
  const jobs = await prisma.job.findMany({
    where: {
      status: { in: ['ACTIVE', 'EXPIRED'] },
    },
    select: { slug: true },
    orderBy: { postedAt: 'desc' },
    take: 50000,
  });
  return jobs.map((j) => ({ slug: j.slug }));
}

export function getCategoryStaticParams(): { slug: string }[] {
  return CATEGORIES.map((c) => ({ slug: c.slug }));
}

export async function getCategoryCityStaticParams(): Promise<{ slug: string; city: string }[]> {
  const rows = await prisma.job.groupBy({
    by: ['category', 'city'],
    where: openJobWhere({ city: { not: null } }),
    _count: { _all: true },
  });
  const known = new Set(CATEGORIES.map((c) => c.slug));
  return rows
    .filter((r) => r.category && r.city && known.has(r.category) && r._count._all > 0)
    .map((r) => ({ slug: r.category!, city: slugify(r.city!) }));
}

export async function getCategoryProvinceStaticParams(): Promise<{ slug: string; province: string }[]> {
  const rows = await prisma.job.groupBy({
    by: ['category', 'province'],
    where: openJobWhere({ province: { not: null } }),
    _count: { _all: true },
  });
  const known = new Set(CATEGORIES.map((c) => c.slug));
  return rows
    .filter((r) => r.category && r.province && known.has(r.category) && r._count._all > 0)
    .map((r) => ({ slug: r.category!, province: r.province!.toLowerCase() }));
}
