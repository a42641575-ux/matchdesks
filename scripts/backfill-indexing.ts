import 'dotenv/config';
import { prisma } from '../lib/db';
import {
  GOOGLE_INDEXING_DAILY_CAP,
  notifyGoogleIndexingBatch,
  notifyIndexNow,
} from '../lib/indexing';
import { SITE_URL } from '../lib/constants';

// One-shot: submit ACTIVE open job URLs to Bing IndexNow (batch) and the
// Google Indexing API (per URL, capped). Run after enabling indexing or a
// bulk import. Safe to re-run.
//
//   npx tsx scripts/backfill-indexing.ts
//   GOOGLE_PAGE=0 npx tsx scripts/backfill-indexing.ts   # which 200-URL slice
//
// Google Indexing API quota is ~200 submits/day. IndexNow has no practical
// limit. Google no-ops (with a clear log) if the service account is unset.

async function main() {
  const jobs = await prisma.job.findMany({
    where: { status: 'ACTIVE', OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
    select: { slug: true },
    orderBy: [{ postedAt: 'desc' }, { id: 'asc' }],
  });
  const urls = jobs.map((j) => `${SITE_URL}/jobs/${j.slug}`);
  console.log(`Backfill-indexing ${urls.length} ACTIVE job URLs from ${SITE_URL}`);

  const INDEXNOW_CHUNK = 9000;
  for (let i = 0; i < urls.length; i += INDEXNOW_CHUNK) {
    const chunk = urls.slice(i, i + INDEXNOW_CHUNK);
    await notifyIndexNow(chunk);
    console.log(`IndexNow: submitted ${chunk.length} (offset ${i}).`);
  }

  const page = Math.max(0, Number(process.env.GOOGLE_PAGE ?? '0') || 0);
  const start = page * GOOGLE_INDEXING_DAILY_CAP;
  const subset = urls.slice(start, start + GOOGLE_INDEXING_DAILY_CAP);
  console.log(
    `Google Indexing API: page ${page} → ${subset.length} URLs (cap ${GOOGLE_INDEXING_DAILY_CAP}).`,
  );
  const google = await notifyGoogleIndexingBatch(subset, 'URL_UPDATED');
  if (!google.configured) {
    console.error(
      'Google Indexing API: SKIPPED — set GOOGLE_INDEXING_SERVICE_ACCOUNT (JSON) and re-run.',
    );
  } else {
    console.log(`Google Indexing API: ok=${google.ok} failed=${google.failed}`);
  }

  console.log('Backfill complete.');
}

main()
  .catch((e) => {
    console.error('Backfill failed:', e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
