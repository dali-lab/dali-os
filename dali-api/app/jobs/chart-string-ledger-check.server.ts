import { prisma } from "~/lib/db.server";
import { notify } from "~/lib/notify.server";
import { adminRecipientIds } from "~/lib/promotion-notify.server";
import { currentTermStrict, nextTerm } from "~/lib/roles";
import { isFeatureSwitchedOn } from "~/lib/feature-flags.server";
import { jobFailures } from "~/lib/job-failures.server";
import { checkChartStringLedger, dartmouthAccountsConfigured } from "~/lib/dartmouth-accounts.server";
import { LEDGER_FLAG, ledgerColumns } from "~/lib/chart-string-ledger.server";
import { isLedgerStatus, type LedgerCheck, type LedgerStatus } from "~/lib/chart-string-ledger";
import type { JobContext, JobResult } from "~/jobs/registry";

const MISSING_LEAD_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

type Target = {
  kind: "project" | "category";
  id: string;
  chartString: string;
  title: string;
  link: string;
  termCode: string | null;
  previous: LedgerStatus | null;
};

/** One line on what changed, or null when the change isn't worth a notification. */
export function changeDetail(previous: LedgerStatus | null, check: LedgerCheck): string | null {
  if (!previous || previous === "unavailable" || check.status === "unavailable") return null;
  if (previous === check.status) return null;
  if (check.status === "ok") {
    return previous === "not_found"
      ? "Dartmouth has the grant now, and it can take payroll."
      : "Dartmouth's ledger shows no problems with it anymore.";
  }
  if (check.status === "not_found") return "Dartmouth no longer lists this grant.";
  return check.warnings.map((w) => w.message).join(" ") || "Dartmouth's ledger flagged it.";
}

async function targets(maxPerRun: number): Promise<{ list: Target[]; termIds: string[] }> {
  const [current, upcoming] = await Promise.all([currentTermStrict(), nextTerm()]);
  const termIds = [current?.id, upcoming?.id].filter((id): id is string => Boolean(id));
  const [rows, categories] = await Promise.all([
    prisma.projectChartString.findMany({
      where: { isCurrent: true, OR: [{ termId: { in: termIds } }, { ledgerCheckedAt: null }] },
      orderBy: [{ ledgerCheckedAt: { sort: "asc", nulls: "first" } }],
      take: maxPerRun,
      select: {
        id: true,
        projectId: true,
        normalized: true,
        ledgerStatus: true,
        term: { select: { code: true } },
        project: { select: { name: true } },
      },
    }),
    prisma.expenseCategory.findMany({
      where: { archivedAt: null, chartString: { not: null } },
      select: { id: true, label: true, chartString: true, ledgerStatus: true },
    }),
  ]);
  const list: Target[] = [
    ...rows.map((r) => ({
      kind: "project" as const,
      id: r.id,
      chartString: r.normalized,
      title: r.project ? `${r.project.name} (${r.term.code})` : `Lab default (${r.term.code})`,
      link: r.projectId ? `/projects/${r.projectId}` : "/admin/payroll",
      termCode: r.term.code,
      previous: isLedgerStatus(r.ledgerStatus) ? r.ledgerStatus : null,
    })),
    ...categories.map((c) => ({
      kind: "category" as const,
      id: c.id,
      chartString: c.chartString as string,
      title: `Expense category ${c.label}`,
      link: "/expenses",
      termCode: null,
      previous: isLedgerStatus(c.ledgerStatus) ? c.ledgerStatus : null,
    })),
  ];
  return { list, termIds };
}

/** Sponsored projects (own PTAEO row in an earlier term) with no row for the
 *  next term, once that term is close. Payroll would charge them the lab GL. */
async function missingNextTerm(now: Date): Promise<{ projectId: string; name: string; termCode: string; lastCode: string }[]> {
  const upcoming = await nextTerm(now);
  if (!upcoming || upcoming.startDate.getTime() - now.getTime() > MISSING_LEAD_DAYS * DAY_MS) return [];
  const rows = await prisma.projectChartString.findMany({
    where: { isCurrent: true, projectId: { not: null }, type: "PTAEO", term: { sortKey: { lt: upcoming.sortKey } } },
    select: { projectId: true, term: { select: { code: true, sortKey: true } }, project: { select: { name: true } } },
    orderBy: { term: { sortKey: "desc" } },
  });
  const covered = new Set(
    (
      await prisma.projectChartString.findMany({
        where: { isCurrent: true, termId: upcoming.id, projectId: { not: null } },
        select: { projectId: true },
      })
    ).map((r) => r.projectId),
  );
  const staffed = new Set(
    (
      await prisma.project.findMany({
        where: { assignments: { some: { termId: upcoming.id } } },
        select: { id: true },
      })
    ).map((p) => p.id),
  );
  const seen = new Set<string>();
  const out: { projectId: string; name: string; termCode: string; lastCode: string }[] = [];
  for (const r of rows) {
    const id = r.projectId as string;
    if (seen.has(id) || covered.has(id) || !staffed.has(id)) continue;
    seen.add(id);
    out.push({ projectId: id, name: r.project?.name ?? "A project", termCode: upcoming.code, lastCode: r.term.code });
  }
  return out;
}

export async function runChartStringLedgerCheck(ctx: JobContext): Promise<JobResult> {
  if (!(await isFeatureSwitchedOn(LEDGER_FLAG))) return { note: "The chart-string-ledger flag is off." };
  if (!dartmouthAccountsConfigured()) throw new Error("DARTMOUTH_API_KEY is not set, so chart strings can't be checked.");

  const failures = jobFailures("chart-string-ledger-check");
  const { list } = await targets(ctx.settings.maxPerRun ?? 150);
  const admins = await adminRecipientIds();
  let items = 0;

  for (const t of list) {
    let check: LedgerCheck | null;
    try {
      check = await checkChartStringLedger(t.chartString, ctx.now);
    } catch (err) {
      failures.record(`${t.kind} ${t.id}`, err);
      continue;
    }
    if (!check) continue;
    if (check.status === "unavailable") {
      failures.record(`${t.kind} ${t.id}`, new Error("Dartmouth's ledger didn't answer"));
      continue;
    }
    const data = ledgerColumns(check, ctx.now);
    if (t.kind === "project") await prisma.projectChartString.update({ where: { id: t.id }, data });
    else await prisma.expenseCategory.update({ where: { id: t.id }, data });
    items += 1;

    const detail = changeDetail(t.previous, check);
    if (detail && admins.length > 0) {
      try {
        await notify({
          eventType: "chart_string.ledger",
          message: {
            copyKey: "chart_string.ledger_changed",
            vars: { itemTitle: t.title, itemDetail: `${t.chartString}. ${detail}` },
            link: t.link,
            dedupKey: `chart-string-ledger:${t.kind}:${t.id}:${check.status}`,
          },
          recipients: admins.map((userId) => ({ userId })),
        });
      } catch (err) {
        failures.record(`notice for ${t.kind} ${t.id}`, err);
      }
    }
  }

  if (admins.length > 0) {
    for (const m of await missingNextTerm(ctx.now)) {
      try {
        await notify({
          eventType: "chart_string.ledger",
          message: {
            copyKey: "chart_string.missing_next_term",
            vars: {
              itemTitle: `${m.name} (${m.termCode})`,
              itemDetail: `${m.name} had its own chart string in ${m.lastCode} and has none for ${m.termCode}, so payroll will charge the lab GL.`,
            },
            link: `/projects/${m.projectId}`,
            dedupKey: `chart-string-missing:${m.projectId}:${m.termCode}`,
          },
          recipients: admins.map((userId) => ({ userId })),
        });
        items += 1;
      } catch (err) {
        failures.record(`missing-term notice for ${m.projectId}`, err);
      }
    }
  }

  return { items, ...failures.result() };
}
