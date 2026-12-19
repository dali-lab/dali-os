import { getDartmouthJwt } from "~/lib/dartmouth-jwt";
import { parseChartString } from "~/lib/chart-string";
import {
  cleanDartmouthMessage,
  fusedPtaCandidate,
  glReason,
  glSuggestion,
  ledgerStatusFor,
  ledgerWarnings,
  type GlSummary,
  type GrantRow,
  type LedgerCheck,
  type PtaeoSummary,
} from "~/lib/chart-string-ledger";

const API_ORIGIN = "https://api.dartmouth.edu";
const TIMEOUT_MS = 3000;
const DAY_MS = 24 * 60 * 60 * 1000;
export const DALI_ORG_CODE = "330";
export const LAB_ACTIVITY = "128512";
/** The expenditure type DALI's student payroll posts under. Dartmouth's exact
 *  PTAEO check rejects the stored `XXXXX` placeholder, so the check swaps this
 *  in; it is never stored. */
export const PAYROLL_EXPENDITURE_TYPE = "6262A";

export class DartmouthUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DartmouthUnavailableError";
  }
}

export function dartmouthAccountsConfigured(): boolean {
  return Boolean(process.env.DARTMOUTH_API_KEY);
}

async function apiGet(path: string): Promise<unknown> {
  let res: Response;
  try {
    const jwt = await getDartmouthJwt();
    res = await fetch(new URL(path, API_ORIGIN), {
      headers: { Accept: "application/json", Authorization: `Bearer ${jwt}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    throw new DartmouthUnavailableError(err instanceof Error ? err.message : String(err));
  }
  if (!res.ok) throw new DartmouthUnavailableError(`Dartmouth returned ${res.status}`);
  try {
    return await res.json();
  } catch {
    throw new DartmouthUnavailableError("Dartmouth returned a body that isn't JSON");
  }
}

type RawGrant = {
  pta_str?: string;
  project_name?: string;
  project_status_code?: string;
  award_number?: string;
  award_status?: string;
  award_end_date?: string | null;
  org?: string;
  org_desc?: string | null;
  sponsor_name?: string | null;
};

export function toGrantRow(raw: RawGrant): GrantRow | null {
  if (!raw.pta_str) return null;
  return {
    pta: raw.pta_str,
    projectName: (raw.project_name ?? "").replace(/\s+/g, " ").trim(),
    projectStatus: raw.project_status_code ?? "",
    awardNumber: raw.award_number ?? "",
    awardStatus: raw.award_status ?? "",
    awardEnd: raw.award_end_date ?? null,
    org: raw.org ?? "",
    orgName: raw.org_desc ?? null,
    sponsor: raw.sponsor_name?.trim() || null,
  };
}

function closedLast(a: GrantRow, b: GrantRow): number {
  const ac = a.projectStatus === "CLOSED" || a.awardStatus === "CLOSED" ? 1 : 0;
  const bc = b.projectStatus === "CLOSED" || b.awardStatus === "CLOSED" ? 1 : 0;
  if (ac !== bc) return ac - bc;
  return (b.awardEnd ?? "").localeCompare(a.awardEnd ?? "");
}

async function grantQuery(params: Record<string, string>): Promise<GrantRow[]> {
  const body = await apiGet(`/api/grants_accounting/accounts?${new URLSearchParams({ pagesize: "25", ...params })}`);
  if (!Array.isArray(body)) throw new DartmouthUnavailableError("Dartmouth grants returned an unexpected body");
  return (body as RawGrant[])
    .map(toGrantRow)
    .filter((g): g is GrantRow => g !== null)
    .sort(closedLast);
}

export function grantSearchParams(query: string): Record<string, string> | null {
  const q = query.trim().replace(/[*|]/g, "");
  if (q.length < 2) return null;
  if (/^\d[\d.]*$/.test(q)) return { pta_str: `${q}*` };
  if (/^[A-Za-z]\d{2,}$/.test(q)) return { award_number: `${q.toUpperCase()}*` };
  return { project_name: `*${q}*` };
}

export async function searchGrants(query: string): Promise<GrantRow[]> {
  const params = grantSearchParams(query);
  return params ? grantQuery(params) : [];
}

export async function findGrant(pta: string): Promise<GrantRow | null> {
  const rows = await grantQuery({ pta_str: pta });
  return rows.find((r) => r.pta === pta) ?? rows[0] ?? null;
}

type CacheEntry<T> = { value: T; at: number };
const cache = new Map<string, CacheEntry<unknown>>();

async function cachedDaily<T>(key: string, load: () => Promise<T>, now = Date.now()): Promise<T> {
  const hit = cache.get(key) as CacheEntry<T> | undefined;
  if (hit && now - hit.at < DAY_MS) return hit.value;
  const value = await load();
  cache.set(key, { value, at: now });
  return value;
}

export function __resetDartmouthAccountsCacheForTests() {
  cache.clear();
}

export function daliGrants(): Promise<GrantRow[]> {
  return cachedDaily("dali-grants", () => grantQuery({ org: DALI_ORG_CODE }));
}

export type LabLine = { code: string; name: string };

export function sortLabLines(lines: LabLine[]): LabLine[] {
  const rank = (code: string) => (code === "4000" ? 0 : code.startsWith("3") ? 1 : 2);
  return [...lines].sort((a, b) => {
    const r = rank(a.code) - rank(b.code);
    if (r !== 0) return r;
    return rank(a.code) === 1 ? a.code.localeCompare(b.code) : b.code.localeCompare(a.code);
  });
}

export function labLines(): Promise<LabLine[]> {
  return cachedDaily("lab-lines", async () => {
    const body = await apiGet(`/api/general_ledger/subactivities?activity=${LAB_ACTIVITY}&pagesize=100`);
    if (!Array.isArray(body)) throw new DartmouthUnavailableError("Dartmouth subactivities returned an unexpected body");
    const lines = (body as { subactivity?: string; subactivity_description?: string }[])
      .filter((r) => r.subactivity && r.subactivity_description)
      .map((r) => ({ code: r.subactivity as string, name: (r.subactivity_description as string).trim() }));
    return sortLabLines(lines);
  });
}

type RawGl = {
  is_legal?: boolean;
  account_desc?: string | null;
  concatenated_desc?: string | null;
  parse_error_desc?: string | null;
  validation_error_desc?: string | null;
};

export function glDescription(raw: RawGl, segmentCount: number): string | null {
  const source = segmentCount >= 6 ? raw.concatenated_desc : raw.account_desc;
  const parts = (source ?? "").split(":").map((p) => p.trim()).filter(Boolean);
  if (parts.length < 3) return null;
  const [entity, org, , , subactivity] = parts;
  return [entity, org, subactivity].filter(Boolean).join(" · ");
}

export async function checkGl(normalized: string): Promise<GlSummary> {
  const body = (await apiGet(`/api/general_ledger/accounts/${encodeURIComponent(normalized)}`)) as RawGl;
  const segments = normalized.split(".");
  const legal = body.is_legal === true;
  return {
    kind: "GL",
    legal,
    description: glDescription(body, segments.length),
    dartmouthSays: legal ? null : cleanDartmouthMessage(body.validation_error_desc || body.parse_error_desc),
    reason: legal ? null : glReason(segments),
    suggestion: legal ? null : glSuggestion(segments),
  };
}

export async function checkPayroll(pta: string, org: string): Promise<{ ok: boolean; says: string | null }> {
  const body = (await apiGet(
    `/api/grants_accounting/accounts/${encodeURIComponent(`${pta}.${PAYROLL_EXPENDITURE_TYPE}.${org}`)}`,
  )) as RawGl;
  const ok = body.is_legal === true;
  return { ok, says: ok ? null : cleanDartmouthMessage(body.validation_error_desc || body.parse_error_desc) };
}

export async function checkPtaeo(segments: string[]): Promise<PtaeoSummary> {
  const pta = segments.slice(0, 3).join(".");
  const grant = await findGrant(pta);
  if (!grant) return { kind: "PTAEO", found: false, grant: null, payrollOk: null, payrollSays: null, suggestion: null };
  const org = segments[4] ?? grant.org;
  const payroll = org ? await checkPayroll(grant.pta, org) : null;
  return {
    kind: "PTAEO",
    found: true,
    grant,
    payrollOk: payroll ? payroll.ok : null,
    payrollSays: payroll?.says ?? null,
    suggestion: null,
  };
}

const UNAVAILABLE: LedgerCheck = { status: "unavailable", summary: null, warnings: [] };

/**
 * What Dartmouth says about a chart string. Never throws and never blocks:
 * a string Dartmouth rejects comes back as warnings, and Dartmouth being
 * unreachable comes back as `unavailable`. Returns null when no API key is
 * configured (dev), which callers treat as unchecked.
 */
export async function checkChartStringLedger(raw: string, now: Date = new Date()): Promise<LedgerCheck | null> {
  if (!dartmouthAccountsConfigured()) return null;
  const parsed = parseChartString(raw);
  try {
    if (parsed.errors.length > 0 || !parsed.type) {
      const fused = fusedPtaCandidate(parsed.normalized);
      if (!fused) return null;
      const grant = await findGrant(fused);
      if (!grant) return null;
      const rest = parsed.normalized.split(".").slice(2);
      const suggestion = [fused, ...rest].join(".");
      return {
        status: "warning",
        summary: { kind: "PTAEO", found: true, grant, payrollOk: null, payrollSays: null, suggestion },
        warnings: [],
      };
    }
    const summary = parsed.type === "GL" ? await checkGl(parsed.normalized) : await checkPtaeo(parsed.segments);
    return { status: ledgerStatusFor(summary, now), summary, warnings: ledgerWarnings(summary, now) };
  } catch (err) {
    if (err instanceof DartmouthUnavailableError) return UNAVAILABLE;
    throw err;
  }
}
