import type { JobContext, JobResult } from "~/jobs/registry";
import { jobFailures, type JobFailures } from "~/lib/job-failures.server";
import { prisma } from "~/lib/db.server";
import { currentTerm } from "~/lib/roles";
import { dartmouthTermCode } from "~/lib/terms.shared";
import { loadTermOfferings, SectionsNotFoundError, type CourseInfo, type KnownTermData } from "~/lib/dartmouth-sections.server";
import { parseInstructors, type OfferingSession } from "~/calendar/lib/offering";
import { computePendingChange } from "~/lib/class-pending-change.server";
import { classChangeKey } from "~/lib/outbound-keys.server";
import { notify } from "~/lib/notify.server";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function notifyClassChanges(
  termId: string,
  freshRows: { crn: string; sessions: OfferingSession[] }[],
  failures: JobFailures,
): Promise<number> {
  const sessionsByCrn = new Map(freshRows.map((r) => [r.crn, r.sessions]));
  const classes = await prisma.memberClass.findMany({
    where: { termId, offeringCrn: { in: [...sessionsByCrn.keys()] } },
    select: { id: true, userId: true, title: true, offeringCrn: true, meetings: true, keptOfferingFingerprint: true },
  });

  let sent = 0;
  for (const cls of classes) {
    const sessions = cls.offeringCrn ? sessionsByCrn.get(cls.offeringCrn) : undefined;
    if (!sessions) continue;
    const { pendingChange } = computePendingChange(cls, sessions);
    if (!pendingChange) continue;
    try {
      await notify({
        eventType: "class.schedule_changed",
        message: {
          vars: { itemTitle: cls.title.replace(/\s+[\u2014\u2013]\s+/g, " "), itemDetail: pendingChange.summary },
          link: "/calendar?settings=classes",
          memberClassId: cls.id,
          dedupKey: classChangeKey(cls.id, pendingChange.offeringFingerprint),
        },
        recipients: [{ userId: cls.userId }],
      });
      sent += 1;
    } catch (err) {
      failures.record(`class ${cls.id} change alert`, err);
    }
  }
  return sent;
}

function knownFromRows(
  rows: {
    courseId: string | null;
    courseSyncedAt: Date | null;
    title: string;
    shortTitle: string | null;
    description: string | null;
    prerequisites: string | null;
    distributives: string[];
    worldCulture: string | null;
    instructors: unknown;
  }[],
): KnownTermData {
  const names = new Map<string, string>();
  const courses = new Map<string, { info: CourseInfo; syncedAt: Date }>();
  for (const r of rows) {
    for (const i of parseInstructors(r.instructors)) if (i.name) names.set(i.netid, i.name);
    if (r.courseId && r.courseSyncedAt) {
      courses.set(r.courseId, {
        syncedAt: r.courseSyncedAt,
        info: {
          fullTitle: r.title !== r.shortTitle ? r.title : null,
          description: r.description,
          prerequisites: r.prerequisites,
          distributives: r.distributives,
          worldCulture: r.worldCulture,
        },
      });
    }
  }
  return { names, courses };
}

export async function runTimetableSync(ctx: JobContext): Promise<JobResult> {
  const maxTerms = ctx.settings.maxTermsPerRun;
  const spacingMs = ctx.settings.requestSpacingMs;

  const current = await currentTerm();
  if (!current) return { items: 0, note: "no current term" };

  const terms = await prisma.term.findMany({
    where: { sortKey: { gte: current.sortKey } },
    orderBy: { sortKey: "asc" },
    select: { id: true, code: true },
  });
  if (terms.length === 0) return { items: 0, note: "no current/upcoming terms" };

  const freshness = await prisma.courseOffering.groupBy({
    by: ["termId"],
    _max: { syncedAt: true },
  });
  const lastSync = new Map(freshness.map((f) => [f.termId, f._max.syncedAt?.getTime() ?? 0]));
  const stalestFirst = (a: { id: string }, b: { id: string }) => (lastSync.get(a.id) ?? 0) - (lastSync.get(b.id) ?? 0);
  const ordered = [
    ...terms.filter((t) => t.id === current.id),
    ...terms.filter((t) => t.id !== current.id).sort(stalestFirst),
  ];
  const batch = ordered.slice(0, maxTerms);

  const failures = jobFailures("timetable-sync");
  let upserted = 0;
  let synced = 0;
  let changed = 0;
  let courseLookupsFailed = 0;
  const unpublished: string[] = [];

  for (let i = 0; i < batch.length; i += 1) {
    const term = batch[i];
    const sisTerm = dartmouthTermCode(term.code);
    if (!sisTerm) continue;

    try {
      if (i > 0 && spacingMs > 0) await sleep(spacingMs);
      const old = await prisma.courseOffering.findMany({
        where: { termId: term.id },
        select: {
          courseId: true,
          courseSyncedAt: true,
          title: true,
          shortTitle: true,
          description: true,
          prerequisites: true,
          distributives: true,
          worldCulture: true,
          instructors: true,
        },
      });

      const neverSynced = term.id !== current.id && old.length === 0;
      const loaded = await loadTermOfferings(term.id, sisTerm, ctx.now, knownFromRows(old)).catch((err: unknown) => {
        if (neverSynced && err instanceof SectionsNotFoundError) return null;
        throw err;
      });
      if (!loaded) {
        unpublished.push(term.code);
        continue;
      }
      const rows = loaded.rows;
      if (rows.length === 0) {
        if (term.id === current.id) failures.record(`term ${term.code}`, new Error(`${sisTerm} returned no rows`));
        else unpublished.push(term.code);
        continue;
      }
      courseLookupsFailed += loaded.courseLookupsFailed;

      await prisma.$transaction([
        prisma.courseOffering.deleteMany({ where: { termId: term.id } }),
        prisma.courseOffering.createMany({ data: rows }),
      ]);
      upserted += rows.length;
      synced += 1;
      try {
        changed += await notifyClassChanges(term.id, rows, failures);
      } catch (err) {
        failures.record(`term ${term.code} change alerts`, err);
      }
    } catch (err) {
      failures.record(`term ${term.code}`, err);
    }
  }

  if (synced === 0 && failures.result().failed > 0) {
    throw new Error(`Timetable sync failed: ${failures.result().errors.join("; ")}`);
  }

  const deferred = ordered.length - batch.length;
  return {
    items: upserted,
    ...failures.result(),
    note:
      `${synced}/${batch.length} term${batch.length === 1 ? "" : "s"} synced` +
      (courseLookupsFailed > 0 ? `, ${courseLookupsFailed} course lookup${courseLookupsFailed === 1 ? "" : "s"} failed` : "") +
      (changed > 0 ? `, ${changed} change alert${changed === 1 ? "" : "s"}` : "") +
      (unpublished.length > 0 ? `, not published yet: ${unpublished.join(", ")}` : "") +
      (deferred > 0 ? `, ${deferred} deferred` : ""),
  };
}
