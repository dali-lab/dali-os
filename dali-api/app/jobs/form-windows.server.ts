// Scheduled form open/close: flips Form.published when an opensAt/closesAt
// boundary passes. Boundary-crossing semantics — each boundary is acted on
// exactly once, when it falls inside (lastSuccessAt, now]. An operator who
// publishes or unpublishes by hand after the boundary stays in charge; the
// job never revisits a boundary it already processed.

import { prisma } from "~/lib/db.server";
import { SYSTEM, withEvents } from "~/lib/events/emit.server";
import { emitTermFormClosed, emitTermFormPublished } from "~/projects/lib/term-form-events.server";
import { closeFormsFromWindow, openFormFromWindow } from "~/forms/lib/form-publish.server";
import { formUsages, schedulesApply } from "~/forms/lib/form-usages.server";
import { isRosterSlot, loadExpectedRoster } from "~/projects/lib/term-forms.server";
import type { JobContext, JobResult } from "~/jobs/registry";

// First run (or a rebuilt jobs table) has no cursor; sweeping all history
// would republish long-dead forms, so look back one day at most.
const FIRST_RUN_LOOKBACK_MS = 24 * 60 * 60_000;

export async function runFormWindows({
  now,
  lastSuccessAt,
}: JobContext): Promise<JobResult> {
  const since =
    lastSuccessAt ?? new Date(now.getTime() - FIRST_RUN_LOOKBACK_MS);

  // Opens before closes, so a window that opens and closes inside the same
  // gap ends closed.
  const toOpen = await keepScheduled(
    await prisma.form.findMany({
      where: { published: false, opensAt: { gt: since, lte: now } },
      select: { id: true, name: true, publicToken: true, _count: { select: { versions: true } } },
    }),
  );
  let opened = 0;
  const noVersions: string[] = [];
  for (const f of toOpen) {
    if (f._count.versions === 0) {
      console.warn(`[jobs] form-windows: form "${f.name}" (${f.id}) reached its open time with no versions; left unpublished`);
      noVersions.push(f.name);
      continue;
    }
    const latest = await latestVersionId(f.id);
    await withEvents(async (tx) => {
      await openFormFromWindow(f.id, f.publicToken, tx);
      const bindings = await tx.staffingCycleFormBinding.findMany({
        where: { formId: f.id, openedAt: null, formVersionId: latest },
        select: { id: true, slot: true, staffingCycleId: true },
      });
      if (bindings.length === 0) return;
      await tx.staffingCycleFormBinding.updateMany({
        where: { id: { in: bindings.map((b) => b.id) } },
        data: { openedAt: now },
      });
      for (const b of bindings) {
        await emitTermFormPublished(tx, {
          binding: { id: b.id, slot: b.slot, cycleId: b.staffingCycleId },
          actor: SYSTEM,
          via: "schedule",
        });
      }
    });
    opened++;
  }

  const closing = await keepScheduled(
    await prisma.form.findMany({
      where: { published: true, closesAt: { gt: since, lte: now } },
      select: { id: true },
    }),
  );
  const closingIds = closing.map((f) => f.id);
  const snapshots = await planClosedBindings(closingIds);
  const closedCount = await withEvents(async (tx) => {
    const count = await closeFormsFromWindow(closingIds, tx);
    for (const b of snapshots) {
      await tx.staffingCycleFormBinding.update({
        where: { id: b.id },
        data: { closedAt: now, expectedUserIds: b.expectedUserIds },
      });
      await emitTermFormClosed(tx, {
        binding: { id: b.id, slot: b.slot, cycleId: b.staffingCycleId },
        actor: SYSTEM,
      });
    }
    return count;
  });

  return {
    items: opened + closedCount,
    note:
      `opened=${opened} closed=${closedCount}` +
      (noVersions.length > 0 ? `; not opened, no saved version: ${noVersions.join(", ")}` : ""),
  };
}

async function keepScheduled<T extends { id: string }>(forms: T[]): Promise<T[]> {
  const keep = await Promise.all(forms.map(async (f) => schedulesApply(await formUsages(f.id))));
  return forms.filter((_, i) => keep[i]);
}

async function latestVersionId(formId: string): Promise<string | undefined> {
  const latest = await prisma.formVersion.findFirst({
    where: { formId },
    orderBy: { versionNumber: "desc" },
    select: { id: true },
  });
  return latest?.id;
}

// Finds the bindings that were collecting, so the term's close date and
// expected roster survive the form being reused for the next term.
async function planClosedBindings(
  formIds: string[],
): Promise<{ id: string; slot: string; staffingCycleId: string; expectedUserIds: string[] }[]> {
  if (formIds.length === 0) return [];
  const bindings = await prisma.staffingCycleFormBinding.findMany({
    where: { formId: { in: formIds }, closedAt: null },
    select: { id: true, slot: true, staffingCycleId: true, formId: true, formVersionId: true },
  });
  let roster: string[] | null = null;
  const plan: { id: string; slot: string; staffingCycleId: string; expectedUserIds: string[] }[] = [];
  for (const b of bindings) {
    const latest = await latestVersionId(b.formId);
    if (b.formVersionId && latest && b.formVersionId !== latest) continue;
    if (isRosterSlot(b.slot)) roster ??= await loadExpectedRoster();
    plan.push({ id: b.id, slot: b.slot, staffingCycleId: b.staffingCycleId, expectedUserIds: isRosterSlot(b.slot) ? roster! : [] });
  }
  return plan;
}
