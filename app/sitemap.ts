import type { MetadataRoute } from 'next';
import { prisma } from '@/lib/db';
import { CATEGORIES, SITE_URL } from '@/lib/constants';
import { slugify } from '@/lib/format';
import { BLOG_POSTS } from '@/lib/blog-posts';
import { openJobWhere } from '@/lib/search';

// Single sitemap.xml (Google expects this URL). Cap job URLs under Google's 50k limit.
// If Neon is unreachable (quota / idle), fall back to static hubs so builds/runtime don't 500.
//
// CACHING: the DB-derived URLs are computed once and cached in-memory for up to
// CACHE_TTL_MS. This is critical for keeping Neon transfer costs down — without it,
// every sitemap fetch (Google/Bing crawl frequently) re-runs 3 heavy queries and
// re-transfers thousands of rows. Cache survives across requests within a warm
// instance; on cold starts it rebuilds.
export const revalidate = 1800;
export const dynamic = 'force-dynamic';

const MAX_JOB_URLS = 45000;
const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour

let cachedEntries: MetadataRoute.Sitemap | null = null;
let cachedAt = 0;

async function fetchDbEntries(): Promise<MetadataRoute.Sitemap> {
  const now = Date.now();
  if (cachedEntries && now - cachedAt < CACHE_TTL_MS) {
    return cachedEntries;
  }

  const [cityRows, provinceRows, jobs] = await Promise.all([
    prisma.job.groupBy({
      by: ['category', 'city'],
      where: openJobWhere({ city: { not: null } }),
      _count: { _all: true },
    }),
    prisma.job.groupBy({
      by: ['category', 'province'],
      where: openJobWhere({ province: { not: null } }),
      _count: { _all: true },
    }),
    prisma.job.findMany({
      where: openJobWhere(),
      select: { slug: true },
      orderBy: [{ postedAt: 'desc' }, { id: 'asc' }],
      take: MAX_JOB_URLS,
    }),
  ]);

  const knownCategory = new Set(CATEGORIES.map((c) => c.slug));

  const cityLandingEntries: MetadataRoute.Sitemap = cityRows
    .filter((r) => r.category && r.city && knownCategory.has(r.category) && r._count._all > 0)
    .map((r) => ({
      url: `${SITE_URL}/jobs/${r.category}/${slugify(r.city!)}`,
      changeFrequency: 'daily' as const,
      priority: 0.6,
    }));

  const provinceLandingEntries: MetadataRoute.Sitemap = provinceRows
    .filter((r) => r.category && r.province && knownCategory.has(r.category) && r._count._all > 0)
    .map((r) => ({
      url: `${SITE_URL}/jobs/${r.category}/in/${r.province!.toLowerCase()}`,
      changeFrequency: 'daily' as const,
      priority: 0.6,
    }));

  const salaryEntries: MetadataRoute.Sitemap = cityRows
    .filter((r) => r.category && r.city && knownCategory.has(r.category) && r._count._all > 0)
    .map((r) => ({
      url: `${SITE_URL}/salaries/${r.category}/${slugify(r.city!)}`,
      changeFrequency: 'weekly' as const,
      priority: 0.5,
    }));

  const jobEntries: MetadataRoute.Sitemap = jobs.map((job) => ({
    url: `${SITE_URL}/jobs/${job.slug}`,
    changeFrequency: 'daily' as const,
    priority: 0.8,
  }));

  const result = [...cityLandingEntries, ...provinceLandingEntries, ...salaryEntries, ...jobEntries];
  cachedEntries = result;
  cachedAt = now;
  return result;
}

function staticHubEntries(): MetadataRoute.Sitemap {
  return [
    { url: `${SITE_URL}/`, changeFrequency: 'daily', priority: 1 },
    { url: `${SITE_URL}/jobs`, changeFrequency: 'hourly', priority: 0.9 },
    { url: `${SITE_URL}/jobs/remote`, changeFrequency: 'hourly', priority: 0.8 },
    { url: `${SITE_URL}/salaries`, changeFrequency: 'weekly', priority: 0.5 },
    { url: `${SITE_URL}/blog`, changeFrequency: 'weekly', priority: 0.6 },
    { url: `${SITE_URL}/post`, changeFrequency: 'monthly', priority: 0.5 },
    { url: `${SITE_URL}/contact`, changeFrequency: 'yearly', priority: 0.3 },
    { url: `${SITE_URL}/fraud-policy`, changeFrequency: 'yearly', priority: 0.3 },
    { url: `${SITE_URL}/posting-policy`, changeFrequency: 'yearly', priority: 0.3 },
    { url: `${SITE_URL}/privacy`, changeFrequency: 'yearly', priority: 0.2 },
    { url: `${SITE_URL}/terms`, changeFrequency: 'yearly', priority: 0.2 },
    ...CATEGORIES.map((category) => ({
      url: `${SITE_URL}/category/${category.slug}`,
      changeFrequency: 'daily' as const,
      priority: 0.7,
    })),
    ...CATEGORIES.map((category) => ({
      url: `${SITE_URL}/jobs/remote/${category.slug}`,
      changeFrequency: 'daily' as const,
      priority: 0.7,
    })),
    ...BLOG_POSTS.map((post) => ({
      url: `${SITE_URL}/blog/${post.slug}`,
      lastModified: new Date(post.updated ?? post.date),
      changeFrequency: 'monthly' as const,
      priority: 0.6,
    })),
  ];
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = staticHubEntries();

  try {
    const dbEntries = await fetchDbEntries();
    return [...base, ...dbEntries];
  } catch (err) {
    console.error('[sitemap] DB lookup failed; serving static hubs only:', err);
    return base;
  }
}
