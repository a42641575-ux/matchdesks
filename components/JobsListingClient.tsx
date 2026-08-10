'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { JobCard } from '@/components/JobCard';
import { Pagination } from '@/components/Pagination';
import { SearchFilters } from '@/components/SearchFilters';
import type { JobSearchResult } from '@/lib/search';

interface JobsListingClientProps {
  initial: JobSearchResult;
}

function paramsFromSearchParams(sp: URLSearchParams) {
  return {
    q: sp.get('q') ?? undefined,
    category: sp.get('category') ?? undefined,
    province: sp.get('province') ?? undefined,
    city: sp.get('city') ?? undefined,
    employmentType: sp.get('employmentType') ?? undefined,
    workArrangement: sp.get('workArrangement') ?? undefined,
    minSalary: sp.get('minSalary') ?? undefined,
    postedWithinDays: sp.get('postedWithinDays') ?? undefined,
    page: sp.get('page') ?? undefined,
  };
}

function hasActiveFilters(sp: URLSearchParams): boolean {
  const keys = ['q', 'category', 'province', 'city', 'employmentType', 'workArrangement', 'minSalary', 'postedWithinDays'];
  if (keys.some((k) => sp.get(k))) return true;
  const page = sp.get('page');
  return !!page && page !== '1';
}

export function JobsListingClient({ initial }: JobsListingClientProps) {
  const searchParams = useSearchParams();
  const [result, setResult] = useState(initial);
  const [loading, setLoading] = useState(false);

  const filterSearchParams = useMemo(() => paramsFromSearchParams(searchParams), [searchParams]);

  useEffect(() => {
    if (!hasActiveFilters(searchParams)) {
      setResult(initial);
      return;
    }

    const query = searchParams.toString();
    let cancelled = false;
    setLoading(true);
    fetch(`/api/jobs/search?${query}`)
      .then((r) => r.json())
      .then((data: JobSearchResult) => {
        if (!cancelled) setResult(data);
      })
      .catch(() => {
        if (!cancelled) setResult({ ...initial, jobs: [], total: 0, totalPages: 1 });
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [searchParams, initial]);

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      <h1 className="text-2xl font-bold text-gray-900">Find jobs across Canada</h1>
      <p className="mt-1 text-sm text-gray-500">
        {loading ? 'Searching…' : `${result.total} job${result.total === 1 ? '' : 's'} found`}
      </p>

      <div className="mt-6 grid grid-cols-1 gap-8 lg:grid-cols-[280px_1fr]">
        <aside>
          <SearchFilters initial={filterSearchParams} />
        </aside>

        <div>
          {loading ? (
            <div className="rounded-xl border border-gray-200 bg-white p-10 text-center text-sm text-gray-500">
              Loading jobs…
            </div>
          ) : result.jobs.length === 0 ? (
            <div className="rounded-xl border border-dashed border-gray-300 p-10 text-center">
              <p className="text-gray-600">No jobs match your filters right now.</p>
              <Link href="/jobs" className="mt-2 inline-block text-sm font-medium text-red-600 hover:underline">
                Clear filters
              </Link>
            </div>
          ) : (
            <div className="space-y-4">
              {result.jobs.map((job) => (
                <JobCard key={job.id} job={job} />
              ))}
            </div>
          )}

          <div className="mt-8">
            <Pagination
              page={result.page}
              totalPages={result.totalPages}
              basePath="/jobs"
              searchParams={filterSearchParams}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
