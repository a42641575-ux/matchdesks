import { NextResponse } from 'next/server';
import { searchJobs } from '@/lib/search';
import { ISR_REVALIDATE_SECONDS } from '@/lib/isr-static-params';

export const revalidate = ISR_REVALIDATE_SECONDS;

function first(value: string | null): string | undefined {
  return value ?? undefined;
}

/** Filtered job search — used by client-side /jobs filters only. Default /jobs is static ISR. */
export async function GET(req: Request): Promise<Response> {
  const { searchParams } = new URL(req.url);

  const minSalaryStr = first(searchParams.get('minSalary'));
  const postedWithinDaysStr = first(searchParams.get('postedWithinDays'));
  const pageStr = first(searchParams.get('page'));

  const minSalary = minSalaryStr ? Number(minSalaryStr) : undefined;
  const postedWithinDays = postedWithinDaysStr ? Number(postedWithinDaysStr) : undefined;
  const page = pageStr ? Math.max(1, Number(pageStr) || 1) : 1;

  const result = await searchJobs({
    q: first(searchParams.get('q')),
    category: first(searchParams.get('category')),
    province: first(searchParams.get('province')),
    city: first(searchParams.get('city')),
    employmentType: first(searchParams.get('employmentType')),
    workArrangement: first(searchParams.get('workArrangement')),
    minSalary: Number.isFinite(minSalary) ? minSalary : undefined,
    postedWithinDays: Number.isFinite(postedWithinDays) ? postedWithinDays : undefined,
    page,
  });

  return NextResponse.json(result, {
    headers: {
      'Cache-Control': `public, s-maxage=${ISR_REVALIDATE_SECONDS}, stale-while-revalidate=86400`,
    },
  });
}
