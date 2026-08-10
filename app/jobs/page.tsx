import type { Metadata } from 'next';
import { Suspense } from 'react';
import { JobsListingClient } from '@/components/JobsListingClient';
import { searchJobs } from '@/lib/search';
import { ISR_REVALIDATE_SECONDS } from '@/lib/isr-static-params';

export const metadata: Metadata = {
  title: 'Find jobs across Canada',
  description:
    'Search jobs across every Canadian province and territory. Filter by category, city, salary, employment type, and more.',
};

// Static ISR for the default listing (page 1, no filters). Filtered views fetch via
// /api/jobs/search on the client so this HTML is served from the CDN edge cache.
export const revalidate = ISR_REVALIDATE_SECONDS;

export default async function JobsPage() {
  const initial = await searchJobs({ page: 1 });

  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
          <p className="text-sm text-gray-500">Loading jobs…</p>
        </div>
      }
    >
      <JobsListingClient initial={initial} />
    </Suspense>
  );
}
