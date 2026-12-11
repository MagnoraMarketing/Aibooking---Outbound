import type { ManagementEntry } from "./roles";

// The company-data API behind bought leads: segment search over the Danish
// company register (CVR) and a company's registered management. Configured
// server-side with LEAD_DATA_API_KEY (and LEAD_DATA_API_URL to point
// elsewhere). The key is never sent to the browser.

const DEFAULT_URL = "https://api.danskcvrapi.dk";

export interface LeadFilters {
  industry?: string[]; // DB07 industry codes or prefixes, e.g. ["43", "4322"]
  regions?: string[]; // region codes 1081–1085
  zipcodes?: string[];
  employeesMin?: number;
  employeesMax?: number;
  q?: string;
}

export interface RegisterCompany {
  cvr: string | number;
  name: string | null;
  phone: string | null;
  email: string | null;
  city: string | null;
  zipcode: string | number | null;
  industry_text: string | null;
  employees: number | string | null;
  ad_protected: boolean | null;
}

export class LeadProviderError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number
  ) {
    super(message);
  }
}

// Messages shown to the user. The data vendor is never named.
export function describeProviderError(err: unknown): { message: string; status: number } {
  if (err instanceof LeadProviderError) {
    if (err.code === "PLAN_UPGRADE_REQUIRED") {
      return { message: "Segment search is not included in the current company-data plan. Upgrade the plan to buy leads.", status: 402 };
    }
    if (err.code === "NOT_CONFIGURED") return { message: err.message, status: 503 };
    if (err.status === 429) return { message: "The company-data service is busy. Try again in a minute.", status: 429 };
    return { message: "The company-data service could not answer. Try again later.", status: 502 };
  }
  return { message: "Something went wrong.", status: 500 };
}

function config() {
  const key = process.env.LEAD_DATA_API_KEY?.trim();
  if (!key) throw new LeadProviderError("Lead purchase is not set up: LEAD_DATA_API_KEY is missing.", "NOT_CONFIGURED", 503);
  return { key, url: (process.env.LEAD_DATA_API_URL?.trim() || DEFAULT_URL).replace(/\/$/, "") };
}

type Params = Record<string, string | number | boolean | undefined>;

async function call<T>(path: string, params: Params): Promise<T> {
  const { key, url } = config();
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") qs.set(k, String(v));
  const res = await fetch(`${url}${path}?${qs}`, {
    headers: { Authorization: `Bearer ${key}`, Accept: "application/json" },
    cache: "no-store",
  });
  const body = (await res.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null;
  if (!res.ok) {
    const code = body?.error?.code ?? `HTTP_${res.status}`;
    throw new LeadProviderError(body?.error?.message ?? `Company-data API answered ${res.status}`, code, res.status);
  }
  return body as T;
}

// Every search is limited to active companies with a phone number that are
// not marketing-protected (reklamebeskyttet): those may not receive sales
// calls, so they are never sold as leads.
export function searchParams(filters: LeadFilters): Params {
  return {
    industry_list: filters.industry?.join(","),
    region_list: filters.regions?.join(","),
    zipcode_list: filters.zipcodes?.join(","),
    employees_min: filters.employeesMin,
    employees_max: filters.employeesMax,
    q: filters.q,
    status: "aktiv",
    has_phone: true,
    ad_protected: false,
  };
}

export async function countCompanies(filters: LeadFilters): Promise<number> {
  const res = await call<{ total?: number; results?: unknown[] }>("/v1/search/advanced", {
    ...searchParams(filters),
    limit: 1,
    include_total: true,
  });
  return res.total ?? res.results?.length ?? 0;
}

export async function searchCompanies(filters: LeadFilters, offset: number, limit = 100): Promise<{ companies: RegisterCompany[]; fetched: number }> {
  const res = await call<{ results?: RegisterCompany[] }>("/v1/search/advanced", {
    ...searchParams(filters),
    limit,
    offset,
    sort: "name:asc",
  });
  const results = res.results ?? [];
  return { companies: results.filter((c) => c.ad_protected !== true && c.phone), fetched: results.length };
}

export async function fetchManagement(cvr: string): Promise<ManagementEntry[]> {
  const res = await call<{ management?: ManagementEntry[] }>(`/v1/companies/${encodeURIComponent(cvr)}`, {});
  return res.management ?? [];
}
