import { prisma } from "~/lib/db.server";
import type { Question } from "~/types";
import {
  getSlotBinding,
  setSlotBinding,
  setSlotColumnMapping,
  setSlotGate,
  setSlotPublished,
  type GateAudience,
  type Slot,
} from "./form-slots";
import { validateMapping, type ColumnMapping } from "./slot-roles";
import { resyncIntentSets } from "./intent-validation";
import { termFormsEnabled } from "./term-forms-flag.server";
import { PAST_TERM_LOCKED } from "./term-forms-copy";

export type SlotRefusal = { ok: false; error: string; status: number; needsMove?: boolean };

const refuse = (error: string, status = 400): SlotRefusal => ({ ok: false, error, status });

export async function newerTermHasForm(cycleId: string, slot: Slot): Promise<boolean> {
  const cycle = await prisma.staffingCycle.findUnique({
    where: { id: cycleId },
    select: { term: { select: { sortKey: true } } },
  });
  if (!cycle?.term) return false;
  const newer = await prisma.staffingCycleFormBinding.findFirst({
    where: { slot, staffingCycle: { term: { sortKey: { gt: cycle.term.sortKey } } } },
    select: { id: true },
  });
  return newer !== null;
}

async function pastTermRefusal(cycleId: string, slot: Slot): Promise<SlotRefusal | null> {
  return (await newerTermHasForm(cycleId, slot)) ? refuse(PAST_TERM_LOCKED, 409) : null;
}

export async function changeSlotForm(
  cycleId: string,
  slot: Slot,
  formId: string,
  userId: string,
  opts: { allowMove: boolean },
): Promise<{ ok: true; movedFrom?: string } | SlotRefusal> {
  const locked = await pastTermRefusal(cycleId, slot);
  if (locked) return locked;
  const result = await setSlotBinding(cycleId, slot, formId, userId, { allowMove: opts.allowMove });
  if (!result.ok) {
    return { ok: false, error: result.error, status: result.needsMove ? 409 : 400, needsMove: result.needsMove ?? false };
  }
  return result.movedFrom ? { ok: true, movedFrom: result.movedFrom } : { ok: true };
}

export async function changeSlotOpen(
  cycleId: string,
  slot: Slot,
  published: boolean,
  userId: string,
  request?: Request,
): Promise<{ ok: true } | SlotRefusal> {
  const locked = await pastTermRefusal(cycleId, slot);
  if (locked) return locked;
  if (await termFormsEnabled(request, userId)) {
    const cycle = await prisma.staffingCycle.findUnique({ where: { id: cycleId }, select: { termId: true } });
    if (!cycle) return refuse("No active staffing term.");
    const { closeTermForm, reopenTermForm } = await import("./term-forms-actions.server");
    const args = { actorId: userId, slot, termId: cycle.termId };
    const done = published ? await reopenTermForm(args) : await closeTermForm(args);
    return done.ok ? { ok: true } : refuse(done.error, done.status);
  }
  const result = await setSlotPublished(cycleId, slot, published, userId);
  return result.ok ? { ok: true } : refuse(result.error);
}

export async function changeSlotLock(
  cycleId: string,
  slot: Slot,
  audience: GateAudience | null,
  userId: string,
): Promise<{ ok: true } | SlotRefusal> {
  const locked = await pastTermRefusal(cycleId, slot);
  if (locked) return locked;
  const result = await setSlotGate(cycleId, slot, audience, null, userId);
  return result.ok ? { ok: true } : refuse(result.error);
}

export async function saveSlotMapping(
  cycleId: string,
  slot: Slot,
  mapping: ColumnMapping,
  userId: string,
): Promise<({ ok: true } & Partial<{ synced: number; failed: number }>) | SlotRefusal> {
  const binding = await getSlotBinding(cycleId, slot);
  if (!binding) return refuse("Bind a form before mapping its columns.");
  const latest = await prisma.formVersion.findFirst({
    where: { form: { id: binding.formId } },
    orderBy: { versionNumber: "desc" },
    select: { questions: true },
  });
  const qs = (latest?.questions as unknown as Question[]) ?? [];
  const check = validateMapping(slot, qs, mapping);
  if (!check.ok) return refuse(check.reason);
  const result = await setSlotColumnMapping(cycleId, slot, mapping, userId);
  if (!result.ok) return refuse(result.error);
  if (slot === "intent-to-work") return { ok: true, ...(await resyncIntentSets(cycleId, mapping)) };
  return { ok: true };
}
