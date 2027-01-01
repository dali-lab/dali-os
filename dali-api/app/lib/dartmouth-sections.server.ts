import { normalizeCourseNumber } from "~/calendar/lib/class-format";
import { normalizeCulture, normalizeDistributive } from "~/calendar/lib/distributives";
import {
  sessionLocation,
  sessionsPeriodText,
  type OfferingInstructor,
  type OfferingLevel,
  type OfferingSession,
} from "~/calendar/lib/offering";
import { getDartmouthJwt } from "~/lib/dartmouth-jwt";
import { peopleByNetId } from "~/lib/dartmouth-people";

const API_ORIGIN = "https://api.dartmouth.edu";
const REQUEST_TIMEOUT_MS = 30_000;
const PAGE_SIZE = 1000;
const MAX_PAGES = 50;
const LOOKUP_CONCURRENCY = 8;
const UNLIMITED_ENROLL_LIMIT = 999;

const LEVEL_BY_PTRM: Record<string, OfferingLevel> = { U: "Undergrad", G: "Grad" };
const PERIOD_ALIASES: Record<string, string> = { TA: "10A" };

export type SectionSession = {
  start_date?: string | null;
  end_date?: string | null;
  local_begin_time?: string | null;
  local_end_time?: string | null;
  class_days?: { id: string }[] | null;
  is_x_session?: boolean | null;
  location?: { building?: { code?: string | null; name?: string | null } | null; room?: string | null } | null;
};

export type DartmouthSection = {
  id: string;
  name?: string | null;
  subject_id: string;
  course_number: string;
  section_number: string;
  crn?: string | null;
  course_id?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  enroll_limit?: number | null;
  type_id?: string | null;
  instructors?: { netid: string; is_primary?: boolean | null }[] | null;
  term?: { sis_term_code?: string | null; sis_ptrm_code?: string | null } | null;
  crosslist?: { sections?: { id: string }[] | null } | null;
  schedule?: { type_id?: string | null; sessions?: SectionSession[] | null } | null;
};

export type CourseInfo = {
  fullTitle: string | null;
  description: string | null;
  prerequisites: string | null;
  distributives: string[];
  worldCulture: string | null;
};

export type OfferingRow = {
  termId: string;
  sisTerm: string;
  crn: string;
  subject: string;
  number: string;
  section: string;
  title: string;
  shortTitle: string | null;
  level: OfferingLevel;
  sectionType: string | null;
  periodCode: string | null;
  periodText: string | null;
  building: string | null;
  room: string | null;
  instructor: string | null;
  instructors: OfferingInstructor[];
  crosslist: string | null;
  crosslistIds: string[];
  courseId: string | null;
  description: string | null;
  prerequisites: string | null;
  distributive: string | null;
  distributives: string[];
  worldCulture: string | null;
  sessions: OfferingSession[];
  startDate: Date | null;
  endDate: Date | null;
  enrollLimit: number | null;
  courseSyncedAt: Date | null;
  searchText: string;
  syncedAt: Date;
};

export type MapContext = {
  termId: string;
  sisTerm: string;
  now: Date;
  sectionTypes: Map<string, string>;
  courses: Map<string, CourseInfo>;
  courseSyncedAt: Map<string, Date>;
  names: Map<string, string>;
};

async function apiGet(pathOrUrl: string, signal?: AbortSignal): Promise<Response> {
  const url = new URL(pathOrUrl, API_ORIGIN);
  if (url.origin !== API_ORIGIN) throw new Error(`dartmouth-sections: refusing to follow ${url.origin}`);
  const jwt = await getDartmouthJwt();
  return fetch(url, {
    headers: { Accept: "application/json", Authorization: `Bearer ${jwt}` },
    signal: signal ?? AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
}

export class SectionsNotFoundError extends Error {
  constructor() {
    super("Dartmouth sections returned 404");
  }
}

export async function fetchTermSections(sisTerm: string, signal?: AbortSignal): Promise<DartmouthSection[]> {
  const out: DartmouthSection[] = [];
  let next: string | null =
    `/api/academic/sections?${new URLSearchParams({
      "term.sis_term_code": sisTerm,
      is_active: "true",
      pagesize: String(PAGE_SIZE),
    })}`;
  for (let page = 0; next && page < MAX_PAGES; page += 1) {
    const res = await apiGet(next, signal);
    if (page === 0 && res.status === 404) return [];
    if (res.status === 404) throw new SectionsNotFoundError();
    if (!res.ok) throw new Error(`Dartmouth sections returned ${res.status}`);
    const body: unknown = await res.json();
    if (!Array.isArray(body)) throw new Error("Dartmouth sections returned an unexpected body");
    out.push(...(body as DartmouthSection[]));
    next = res.headers.get("X-Next-Page")?.trim() || null;
  }
  return out;
}

export async function fetchSectionTypes(signal?: AbortSignal): Promise<Map<string, string>> {
  const res = await apiGet("/api/academic/section_types", signal);
  if (!res.ok) throw new Error(`Dartmouth section types returned ${res.status}`);
  const body = (await res.json()) as { id: string; name?: string | null }[];
  return new Map(body.filter((t) => t.id && t.name).map((t) => [t.id, t.name as string]));
}

function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;?/gi, " ")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/&amp;/gi, "&");
}

export function htmlToPlainText(html: string): string {
  let out = html.replace(/<\s*br\s*\/?>|<\/(p|div|li|h\d)>/gi, "\n");
  let prev: string;
  do {
    prev = out;
    out = out.replace(/<[^>]*>/g, "");
  } while (out !== prev);
  return decodeEntities(out)
    .split("\n")
    .map((l) => l.replace(/[ \t]+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

type DartmouthCourse = {
  id?: string | null;
  orc_title?: string | null;
  orc_description?: string | null;
  prerequisites?: string | null;
  distributives?: { id: string }[] | null;
  culture_options?: { id: string }[] | null;
};

export function toCourseInfo(c: DartmouthCourse): CourseInfo {
  const description = text(c.orc_description);
  return {
    fullTitle: text(c.orc_title),
    description: description ? htmlToPlainText(description) || null : null,
    prerequisites: text(c.prerequisites),
    distributives: [
      ...new Set((c.distributives ?? []).map((d) => normalizeDistributive(d.id ?? "")).filter((d): d is string => !!d)),
    ],
    worldCulture:
      [...new Set((c.culture_options ?? []).map((d) => normalizeCulture(d.id ?? "")).filter((d): d is string => !!d))].join(", ") ||
      null,
  };
}

export const COURSE_BATCH = 100;

// Undocumented but verified on prod (Dec 2026): a "|"-prefixed comma list is an IN filter.
export async function fetchCourseBatch(courseIds: string[], signal?: AbortSignal): Promise<Map<string, CourseInfo>> {
  const filter = encodeURIComponent(`|${courseIds.join(",")}`);
  const res = await apiGet(`/api/academic/courses?id=${filter}&pagesize=${courseIds.length}`, signal);
  if (!res.ok) throw new Error(`Dartmouth courses returned ${res.status}`);
  const body: unknown = await res.json();
  if (!Array.isArray(body)) throw new Error("Dartmouth courses returned an unexpected body");
  const out = new Map<string, CourseInfo>();
  for (const c of body as DartmouthCourse[]) if (c.id) out.set(c.id, toCourseInfo(c));
  return out;
}

async function pool<T>(items: T[], run: (item: T) => Promise<void>): Promise<void> {
  let i = 0;
  const worker = async () => {
    while (i < items.length) await run(items[i++]);
  };
  await Promise.all(Array.from({ length: Math.min(LOOKUP_CONCURRENCY, items.length) }, worker));
}

export async function fetchCourseInfos(
  courseIds: string[],
  signal?: AbortSignal,
): Promise<{ found: Map<string, CourseInfo>; attempted: Set<string>; failed: number }> {
  const found = new Map<string, CourseInfo>();
  const attempted = new Set<string>();
  let failed = 0;
  const batches: string[][] = [];
  for (let i = 0; i < courseIds.length; i += COURSE_BATCH) batches.push(courseIds.slice(i, i + COURSE_BATCH));
  await pool(batches, async (batch) => {
    try {
      const infos = await fetchCourseBatch(batch, signal);
      for (const id of batch) {
        attempted.add(id);
        const info = infos.get(id);
        if (info) found.set(id, info);
      }
    } catch {
      failed += batch.length;
    }
  });
  return { found, attempted, failed };
}

export async function fetchInstructorNames(
  netids: string[],
): Promise<{ names: Map<string, string>; failed: number }> {
  const names = new Map<string, string>();
  let failed = 0;
  await pool(netids, async (netid) => {
    try {
      const person = await peopleByNetId(netid);
      if (person?.name) names.set(netid, person.name);
    } catch {
      failed += 1;
    }
  });
  return { names, failed };
}

export function isSyncedSection(s: DartmouthSection): boolean {
  return Boolean(s.crn) && LEVEL_BY_PTRM[s.term?.sis_ptrm_code ?? ""] !== undefined;
}

const toMinutes = (t: string | null | undefined): number | null => {
  const m = /^(\d{1,2}):(\d{2})/.exec(t ?? "");
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

const DAY_NUMBER: Record<string, number> = { U: 0, M: 1, T: 2, W: 3, R: 4, F: 5, S: 6 };

export function normalizeSessions(raw: SectionSession[] | null | undefined): OfferingSession[] {
  const out: OfferingSession[] = [];
  for (const s of raw ?? []) {
    const days = [...new Set((s.class_days ?? []).map((d) => DAY_NUMBER[d.id]).filter((d) => d !== undefined))].sort(
      (a, b) => a - b,
    );
    const startMin = toMinutes(s.local_begin_time);
    const endMin = toMinutes(s.local_end_time);
    if (days.length === 0 || startMin === null || endMin === null || endMin <= startMin) continue;
    out.push({
      days,
      startMin,
      endMin,
      isXHour: s.is_x_session === true,
      building: text(s.location?.building?.name) ?? text(s.location?.building?.code),
      room: text(s.location?.room),
      startDate: text(s.start_date),
      endDate: text(s.end_date),
    });
  }
  return out.sort((a, b) => Number(a.isXHour) - Number(b.isXHour));
}

export function crosslistLabel(sectionId: string): string | null {
  const parts = sectionId.split("-")[0].split(".");
  if (parts.length < 3) return null;
  const subject = parts[0];
  const number = parts.slice(1, -1).join(".");
  const section = parts[parts.length - 1];
  return `${subject} ${normalizeCourseNumber(number)}.${section}`;
}

const toDate = (v: string | null | undefined) => {
  const d = v ? new Date(v) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
};

export function sectionToOffering(s: DartmouthSection, ctx: MapContext): OfferingRow | null {
  const level = LEVEL_BY_PTRM[s.term?.sis_ptrm_code ?? ""];
  if (!level || !s.crn) return null;

  const sessions = normalizeSessions(s.schedule?.sessions);
  const located = sessions.find((x) => !x.isXHour && sessionLocation(x)) ?? sessions.find((x) => sessionLocation(x));
  const rawPeriod = text(s.schedule?.type_id);
  const periodCode = rawPeriod ? (PERIOD_ALIASES[rawPeriod] ?? rawPeriod) : null;

  const course = s.course_id ? ctx.courses.get(s.course_id) : undefined;
  const shortTitle = text(s.name);
  const title = course?.fullTitle ?? shortTitle ?? `${s.subject_id} ${normalizeCourseNumber(s.course_number)}`;

  const instructors: OfferingInstructor[] = (s.instructors ?? [])
    .filter((i) => i.netid)
    .map((i) => ({ netid: i.netid, name: ctx.names.get(i.netid) ?? null, isPrimary: i.is_primary === true }))
    .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary));

  const others = (s.crosslist?.sections ?? []).map((x) => x.id).filter((id) => id !== s.id);
  const distributives = course?.distributives ?? [];
  const limit = s.enroll_limit ?? null;
  const subject = s.subject_id;
  const number = normalizeCourseNumber(s.course_number);

  return {
    termId: ctx.termId,
    sisTerm: ctx.sisTerm,
    crn: s.crn,
    subject,
    number,
    section: s.section_number,
    title,
    shortTitle,
    level,
    sectionType: s.type_id ? (ctx.sectionTypes.get(s.type_id) ?? s.type_id) : null,
    periodCode,
    periodText: sessionsPeriodText(sessions),
    building: located?.building ?? null,
    room: located?.room ?? null,
    instructor: instructors.map((i) => i.name ?? i.netid).join(", ") || null,
    instructors,
    crosslist: others.map(crosslistLabel).filter(Boolean).join(", ") || null,
    crosslistIds: others,
    courseId: s.course_id ?? null,
    description: course?.description ?? null,
    prerequisites: course?.prerequisites ?? null,
    distributive: distributives.join(", ") || null,
    distributives,
    worldCulture: course?.worldCulture ?? null,
    sessions,
    startDate: toDate(s.start_date),
    endDate: toDate(s.end_date),
    enrollLimit: limit === null || limit >= UNLIMITED_ENROLL_LIMIT ? null : limit,
    courseSyncedAt: s.course_id ? (ctx.courseSyncedAt.get(s.course_id) ?? null) : null,
    searchText: [...new Set([`${subject} ${number}`, title, shortTitle ?? ""])].join(" ").trim().toLowerCase(),
    syncedAt: ctx.now,
  };
}

export type KnownTermData = {
  names: Map<string, string>;
  courses: Map<string, { info: CourseInfo; syncedAt: Date }>;
};

export const COURSE_REUSE_MS = 7 * 24 * 60 * 60 * 1000;

export async function loadTermOfferings(
  termId: string,
  sisTerm: string,
  now: Date,
  known: KnownTermData,
  signal?: AbortSignal,
): Promise<{ rows: OfferingRow[]; courseLookupsFailed: number; nameLookupsFailed: number }> {
  const sections = (await fetchTermSections(sisTerm, signal)).filter(
    (s) => isSyncedSection(s) && s.term?.sis_term_code === sisTerm,
  );
  const byCrn = new Map<string, DartmouthSection>();
  for (const s of sections) byCrn.set(s.crn as string, s);
  const kept = [...byCrn.values()];

  const sectionTypes = await fetchSectionTypes(signal).catch(() => new Map<string, string>());

  const courses = new Map<string, CourseInfo>();
  const courseSyncedAt = new Map<string, Date>();
  const toFetch: string[] = [];
  for (const id of new Set(kept.map((s) => s.course_id).filter((id): id is string => Boolean(id)))) {
    const prior = known.courses.get(id);
    if (prior && now.getTime() - prior.syncedAt.getTime() < COURSE_REUSE_MS) {
      courses.set(id, prior.info);
      courseSyncedAt.set(id, prior.syncedAt);
    } else {
      toFetch.push(id);
    }
  }
  const fetched = await fetchCourseInfos(toFetch, signal);
  for (const [id, info] of fetched.found) courses.set(id, info);
  for (const id of fetched.attempted) courseSyncedAt.set(id, now);
  for (const id of toFetch) {
    const prior = known.courses.get(id);
    if (!fetched.attempted.has(id) && prior) {
      courses.set(id, prior.info);
      courseSyncedAt.set(id, prior.syncedAt);
    }
  }

  const names = new Map(known.names);
  const missing = [
    ...new Set(kept.flatMap((s) => (s.instructors ?? []).map((i) => i.netid)).filter((n) => n && !names.has(n))),
  ];
  const looked = await fetchInstructorNames(missing);
  for (const [netid, name] of looked.names) names.set(netid, name);

  const ctx: MapContext = { termId, sisTerm, now, sectionTypes, courses, courseSyncedAt, names };
  const rows = kept.map((s) => sectionToOffering(s, ctx)).filter((r): r is OfferingRow => r !== null);
  return { rows, courseLookupsFailed: fetched.failed, nameLookupsFailed: looked.failed };
}
