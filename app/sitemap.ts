import type { MetadataRoute } from 'next';
import { prisma } from '@/lib/db';
import { CATEGORIES, SITE_URL } from '@/lib/constants';
import { slugify } from '@/lib/format';
import { BLOG_POSTS } from '@/lib/blog-posts';
import { openJobWhere } from '@/lib/search';

// Split sitemaps so Vercel can generate them without timing out / truncating.
// Google allows up to 50k URLs per sitemap; keep chunks smaller for cold starts.
// Build must not crash if Neon is unreachable (quota / idle) — fall back to static hubs.
export const revalidate = 1800;
export const dynamic = 'force-dynamic';

const JOBS_PER_SITEMAP = 10000;

function staticHubEntries(): MetadataRoute.Sitemap {
  const staticEntries: MetadataRoute.Sitemap = [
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
  ];

  const categoryHubEntries: MetadataRoute.Sitemap = CATEGORIES.map((category) => ({
    url: `${SITE_URL}/category/${category.slug}`,
    changeFrequency: 'daily' as const,
    priority: 0.7,
  }));

  const remoteCategoryEntries: MetadataRoute.Sitemap = CATEGORIES.map((category) => ({
    url: `${SITE_URL}/jobs/remote/${category.slug}`,
    changeFrequency: 'daily' as const,
    priority: 0.7,
  }));

  const blogEntries: MetadataRoute.Sitemap = BLOG_POSTS.map((post) => ({
    url: `${SITE_URL}/blog/${post.slug}`,
    lastModified: new Date(post.updated ?? post.date),
    changeFrequency: 'monthly' as const,
    priority: 0.6,
  }));

  return [...staticEntries, ...categoryHubEntries, ...remoteCategoryEntries, ...blogEntries];
}

async function hubEntries(): Promise<MetadataRoute.Sitemap> {
  const base = staticHubEntries();

  try {
    // Only list location landings that actually have open jobs — empty
    // category×city / category×province pages cause Google Soft 404s.
    const [cityRows, provinceRows] = await Promise.all([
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

    return [...base, ...cityLandingEntries, ...provinceLandingEntries, ...salaryEntries];
  } catch (err) {
    console.error('[sitemap] hub DB lookup failed; serving static hubs only:', err);
    return base;
  }
}

export async function generateSitemaps() {
  try {
    const openCount = await prisma.job.count({ where: openJobWhere() });
    const jobChunks = Math.max(1, Math.ceil(openCount / JOBS_PER_SITEMAP));
    // id 0 = hubs/static; id 1..N = open job URL chunks
    return [{ id: 0 }, ...Array.from({ length: jobChunks }, (_, i) => ({ id: i + 1 }))];
  } catch (err) {
    console.error('[sitemap] generateSitemaps DB lookup failed; hubs only:', err);
    return [{ id: 0 }];
  }
}

export default async function sitemap(props: {
  id: Promise<string>;
}): Promise<MetadataRoute.Sitemap> {
  const id = Number(await props.id);
  if (!Number.isFinite(id) || id < 0) return [];

  if (id === 0) return hubEntries();

  try {
    const page = id - 1;
    const jobs = await prisma.job.findMany({
      where: openJobWhere(),
      select: { slug: true, updatedAt: true },
      orderBy: [{ postedAt: 'desc' }, { id: 'asc' }],
      skip: page * JOBS_PER_SITEMAP,
      take: JOBS_PER_SITEMAP,
    });

    return jobs.map((job) => ({
      url: `${SITE_URL}/jobs/${job.slug}`,
      lastModified: job.updatedAt,
      changeFrequency: 'daily' as const,
      priority: 0.8,
    }));
  } catch (err) {
    console.error(`[sitemap] job chunk ${id} failed:`, err);
    return [];
  }
}
