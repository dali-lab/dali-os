import type { JobContext, JobResult } from "~/jobs/registry";
import { jobFailures, type JobFailures } from "~/lib/job-failures.server";
import { prisma } from "~/lib/db.server";
import { currentTerm } from "~/lib/roles";
import { dartmouthTermCode, daliTermCodeFromDartmouth } from "~/lib/terms.shared";
import { fetchTermCatalog } from "~/lib/dartmouth-timetable.server";
import { toOfferingRow } from "~/lib/timetable-cache.server";
import { formatCourseLocation } from "~/calendar/lib/class-format";
import { notify } from "~/lib/notify.server";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type OfferingSnapshot = { periodCode: string | null; building: string | null; room: string | null };
type FreshRow = OfferingSnapshot & { crn: string; subject: string; number: string };

async function notifyClassChanges(
  termId: string,
  freshRows: FreshRow[],
  oldByCrn: Map<string, OfferingSnapshot>,
  failures: JobFailures,
): Promise<number> {
  const freshByCrn = new Map(freshRows.map((r) => [r.crn, r]));
  const changedCrns = freshRows
    .filter((r) => {
      const old = oldByCrn.get(r.crn);
      return (
        old && (old.periodCode !== r.periodCode || old.building !== r.building || old.room !== r.room)
      );
    })
    .map((r) => r.crn);
  if (changedCrns.length === 0) return 0;

  const classes = await prisma.memberClass.findMany({
    where: { termId, offeringCrn: { in: changedCrns } },
    select: { id: true, userId: true, title: true, offeringCrn: true },
  });

  let sent = 0;
  for (const cls of classes) {
    const fresh = cls.offeringCrn ? freshByCrn.get(cls.offeringCrn) : undefined;
    const old = cls.offeringCrn ? oldByCrn.get(cls.offeringCrn) : undefined;
    if (!fresh || !old) continue;
    const newLoc = formatCourseLocation({ building: fresh.building, room: fresh.room });
    const oldLoc = formatCourseLocation({ building: old.building, room: old.room });
    const parts: string[] = [];
    if (old.periodCode !== fresh.periodCode)
      parts.push(`period ${old.periodCode || "—"} → ${fresh.periodCode || "—"}`);
    if (oldLoc !== newLoc) parts.push(`${oldLoc || "no room"} → ${newLoc || "no room"}`);
    try {
      await notify({
        eventType: "class.schedule_changed",
        message: {
          vars: { itemTitle: cls.title, itemDetail: parts.join("; ") },
          link: "/calendar",
          dedupKey: `class-change:${cls.id}:${fresh.periodCode ?? ""}:${newLoc}`,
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
  const ordered = [...terms].sort((a, b) => (lastSync.get(a.id) ?? 0) - (lastSync.get(b.id) ?? 0));
  const batch = ordered.slice(0, maxTerms);

  const failures = jobFailures("timetable-sync");
  let upserted = 0;
  let synced = 0;
  let changed = 0;

  for (let i = 0; i < batch.length; i += 1) {
    const term = batch[i];
    const oracleCode = dartmouthTermCode(term.code);
    if (!oracleCode) continue;

    try {
      if (i > 0 && spacingMs > 0) await sleep(spacingMs);
      const courses = await fetchTermCatalog(oracleCode);

      const byCrn = new Map<string, (typeof courses)[number]>();
      for (const c of courses) {
        if (!c.crn) continue;
        if (daliTermCodeFromDartmouth(c.term) !== term.code) continue;
        byCrn.set(c.crn, c);
      }

      const rows = [...byCrn.values()].map((c) => toOfferingRow(term.id, oracleCode, c, ctx.now));

      if (rows.length === 0) {
        failures.record(`term ${term.code}`, new Error(`${oracleCode} returned no rows`));
        continue;
      }

      const oldByCrn = new Map(
        (
          await prisma.courseOffering.findMany({
            where: { termId: term.id },
            select: { crn: true, periodCode: true, building: true, room: true },
          })
        ).map((o) => [o.crn, { periodCode: o.periodCode, building: o.building, room: o.room }]),
      );

      await prisma.$transaction([
        prisma.courseOffering.deleteMany({ where: { termId: term.id } }),
        prisma.courseOffering.createMany({ data: rows }),
      ]);
      upserted += rows.length;
      synced += 1;
      try {
        changed += await notifyClassChanges(term.id, rows, oldByCrn, failures);
      } catch (err) {
        failures.record(`term ${term.code} change alerts`, err);
      }
    } catch (err) {
      failures.record(`term ${term.code}`, err);
    }
  }

  const deferred = ordered.length - batch.length;
  return {
    items: upserted,
    ...failures.result(),
    note:
      `${synced}/${batch.length} term${batch.length === 1 ? "" : "s"} synced` +
      (changed > 0 ? `, ${changed} change alert${changed === 1 ? "" : "s"}` : "") +
      (deferred > 0 ? `, ${deferred} deferred` : ""),
  };
}
