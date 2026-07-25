import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import {
  GOOGLE_INDEXING_DAILY_CAP,
  notifyGoogleIndexingBatch,
  notifyIndexNow,
} from '@/lib/indexing';
import { SITE_URL } from '@/lib/constants';
import { openJobWhere } from '@/lib/search';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// Daily cron: drip open job URLs into Google Indexing API (≈200/day quota)
// and re-ping IndexNow for the same slice. Rotates through inventory by day
// so large catalogs (OGD / feeds) eventually all get a Google notify.
// Vercel Cron sends `Authorization: Bearer ${CRON_SECRET}` when set.
export async function GET(req: Request): Promise<Response> {
  const secret = process.env.CRON_SECRET;
  if (secret) {
    const auth = req.headers.get('authorization') ?? '';
    if (auth !== `Bearer ${secret}`) {
      return new NextResponse('Unauthorized', { status: 401 });
    }
  }

  const openCount = await prisma.job.count({ where: openJobWhere() });
  if (openCount === 0) {
    return NextResponse.json({ openCount: 0, submitted: 0 });
  }

  const pages = Math.max(1, Math.ceil(openCount / GOOGLE_INDEXING_DAILY_CAP));
  const day = Math.floor(Date.now() / 86_400_000);
  const page = day % pages;

  const jobs = await prisma.job.findMany({
    where: openJobWhere(),
    select: { slug: true },
    orderBy: [{ postedAt: 'desc' }, { id: 'asc' }],
    skip: page * GOOGLE_INDEXING_DAILY_CAP,
    take: GOOGLE_INDEXING_DAILY_CAP,
  });
  const urls = jobs.map((j) => `${SITE_URL}/jobs/${j.slug}`);

  await notifyIndexNow(urls);
  const google = await notifyGoogleIndexingBatch(urls, 'URL_UPDATED');

  return NextResponse.json({
    openCount,
    page,
    pages,
    batchSize: urls.length,
    indexNow: urls.length,
    google,
  });
}
