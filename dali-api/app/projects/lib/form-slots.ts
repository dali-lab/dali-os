import { prisma } from "~/lib/db.server";
import type { SigningAudience } from "~/generated/prisma/enums";
import {
  applyBoardColumnOp,
  parseColumnMapping,
  type ColumnMapping,
} from "./slot-roles";
import type { ColumnOp } from "~/forms/lib/column-ops";
import type { Question } from "~/types";
import { claimForm, withFormLock } from "~/forms/lib/form-binding.server";
import { setFormPublished } from "~/forms/lib/form-publish.server";
import { memberActor, withEvents } from "~/lib/events/emit.server";
import { emitTermFormBindingChanged, emitTermFormClosed, emitTermFormPublished } from "./term-form-events.server";

// Audiences an operator can lock a bound form to (a subset of the signing
// SigningAudience enum, whose resolvers the gate reuses). Manual/HiringParticipants
// are excluded — Manual means "off" (represented as a null gateAudience) and
// hiring participation is gated inside hiring, not the staffing app-lock.
export const GATE_AUDIENCES = [
  "NewMembers",
  "Members",
  "Mentors",
  "Group",
] as const satisfies readonly SigningAudience[];

export type GateAudience = (typeof GATE_AUDIENCES)[number];

export function isGateAudience(value: string): value is GateAudience {
  return (GATE_AUDIENCES as readonly string[]).includes(value);
}

// A "form slot" is a named place in the app that expects an admin-chosen
// generic Form, scoped to one staffing cycle (i.e. per term). Intent to Work
// and Project Bids are the first two slots; the binding table keys on a free
// string so adding a slot later needs no migration. No binding for a slot =
// nothing selected yet (callers fall back to their default behavior).
export const SLOTS = {
  "intent-to-work": "Intent to Work",
  "project-bids": "Project Bids",
  "level-up": "Level Up",
} as const;

export type Slot = keyof typeof SLOTS;

export function isSlot(value: string): value is Slot {
  return value in SLOTS;
}

// Which of a form's cycle bindings a submission should feed. A form is bound
// per-cycle, so the binding names the cycle. Bound forms always serve the
// latest version; a form held by several cycles (legacy rows) routes fills to
// the most recently bound one.
export function pickStaffingBinding<B extends { slot: string; updatedAt: Date }>(
  bindings: B[],
): B | undefined {
  return bindings
    .filter(
      (b) =>
        b.slot === "project-bids" ||
        b.slot === "intent-to-work" ||
        b.slot === "level-up",
    )
    .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())[0];
}

// The cycle a fill of this form for one slot records against: the most
// recently bound staffing binding, when it is on this slot.
export async function boundSlotCycleIds(
  formId: string,
  slot: string,
): Promise<string[]> {
  const rows = await prisma.staffingCycleFormBinding.findMany({
    where: { formId, slot: { in: Object.keys(SLOTS) } },
    select: { staffingCycleId: true, slot: true, updatedAt: true },
  });
  const picked = pickStaffingBinding(rows);
  return picked && picked.slot === slot ? [picked.staffingCycleId] : [];
}

// The form bound to a slot for a cycle, with just enough of its latest
// version to surface it to members. `null` when no form is bound.
export type SlotBinding = {
  formId: string;
  formName: string;
  published: boolean;
  publicToken: string | null;
  updatedAt: string;
  // The saved question→column mapping for this binding, parsed/defended.
  // null = not mapped yet (the slot can't interpret submissions).
  mapping: ColumnMapping | null;
  // App-lock config: null = not gated. When set, members in this audience are
  // hard-gated into filling the form before using the app (see gate.server.ts).
  gateAudience: SigningAudience | null;
  gateAudienceGroupId: string | null;
} | null;

export async function getSlotBinding(
  staffingCycleId: string,
  slot: Slot,
): Promise<SlotBinding> {
  const row = await prisma.staffingCycleFormBinding.findUnique({
    where: { staffingCycleId_slot: { staffingCycleId, slot } },
    select: {
      updatedAt: true,
      columnMapping: true,
      gateAudience: true,
      gateAudienceGroupId: true,
      form: {
        select: { id: true, name: true, published: true, publicToken: true },
      },
    },
  });
  if (!row) return null;
  return {
    formId: row.form.id,
    formName: row.form.name,
    published: row.form.published,
    publicToken: row.form.publicToken,
    updatedAt: row.updatedAt.toISOString(),
    mapping: parseColumnMapping(row.columnMapping),
    gateAudience: row.gateAudience,
    gateAudienceGroupId: row.gateAudienceGroupId,
  };
}

// Save the question→column mapping for a binding. The binding must already
// exist (a form is bound first). Shape is validated against the bound form's
// latest version by the caller before this is reached.
export async function setSlotColumnMapping(
  staffingCycleId: string,
  slot: Slot,
  mapping: ColumnMapping,
  userId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const binding = await prisma.staffingCycleFormBinding.findUnique({
    where: { staffingCycleId_slot: { staffingCycleId, slot } },
    select: { id: true },
  });
  if (!binding)
    return { ok: false, error: "Bind a form before mapping its columns." };

  await withEvents(async (tx) => {
    await tx.staffingCycleFormBinding.update({
      where: { id: binding.id },
      data: { columnMapping: mapping as object, updatedById: userId },
    });
    await emitTermFormBindingChanged(tx, {
      binding: { id: binding.id, slot, cycleId: staffingCycleId },
      change: "mapping",
      actor: memberActor(userId),
    });
  });
  return { ok: true };
}

// One column change from the board's table, saved on the binding's mapping.
// Skips the completeness check the full mapper runs, so a board whose mapping
// is still missing roles can change its columns.
export async function applySlotColumnOp(
  staffingCycleId: string,
  slot: Slot,
  op: ColumnOp,
  userId: string,
): Promise<{ ok: true; mapping: ColumnMapping; questions: Question[] } | { ok: false; error: string }> {
  const binding = await prisma.staffingCycleFormBinding.findUnique({
    where: { staffingCycleId_slot: { staffingCycleId, slot } },
    select: { id: true, formId: true, columnMapping: true },
  });
  if (!binding) return { ok: false, error: "Connect a form before changing columns." };
  const [latest, term] = await Promise.all([
    prisma.formVersion.findFirst({
      where: { formId: binding.formId },
      orderBy: { versionNumber: "desc" },
      select: { questions: true },
    }),
    op.op === "role" && op.termId
      ? prisma.term.findUnique({ where: { id: op.termId }, select: { id: true, code: true } })
      : null,
  ]);
  const questions = (latest?.questions as unknown as Question[]) ?? [];
  const result = applyBoardColumnOp(parseColumnMapping(binding.columnMapping), op, {
    slot,
    questions,
    termCodes: new Map(term ? [[term.id, term.code]] : []),
  });
  if (!result.ok) return { ok: false, error: result.reason };
  await withEvents(async (tx) => {
    await tx.staffingCycleFormBinding.update({
      where: { id: binding.id },
      data: { columnMapping: result.mapping as object, updatedById: userId },
    });
    await emitTermFormBindingChanged(tx, {
      binding: { id: binding.id, slot, cycleId: staffingCycleId },
      change: "mapping",
      actor: memberActor(userId),
    });
  });
  return { ok: true, mapping: result.mapping, questions };
}

// Upsert the binding for (cycle, slot). `formId` is validated against an
// existing form so a stale/forged id can't create a dangling binding.
// `allowMove` is the caller's acknowledgement that binding this form here
// will take it off whatever cycle currently holds it. Defaults to false so a
// non-interactive caller (MCP, a stale picker) can't silently stop another
// cycle's collection; the picker asks first and then passes it.
async function bindSlot(
  staffingCycleId: string,
  slot: Slot,
  formId: string,
  userId: string,
  opts?: { allowMove?: boolean },
): Promise<{ ok: true; movedFrom?: string } | { ok: false; error: string; needsMove?: boolean }> {
  if (!formId.trim()) {
    await clearSlotBinding(staffingCycleId, slot, userId);
    return { ok: true };
  }

  const form = await prisma.form.findFirst({
    where: { id: formId, archivedAt: null },
    select: {
      id: true,
      versions: {
        orderBy: { versionNumber: "desc" },
        take: 1,
        select: { id: true },
      },
    },
  });
  if (!form) return { ok: false, error: "That form no longer exists." };
  const versionId = form.versions[0]?.id ?? null;

  const held = await prisma.staffingCycleFormBinding.findFirst({
    where: {
      formId,
      slot: { in: Object.keys(SLOTS) },
      NOT: { staffingCycleId, slot },
    },
    orderBy: { updatedAt: "desc" },
    select: {
      id: true,
      slot: true,
      staffingCycleId: true,
      columnMapping: true,
      gateAudience: true,
      gateAudienceGroupId: true,
      staffingCycle: { select: { name: true } },
    },
  });
  const heldLabel = held
    ? `${held.staffingCycle.name}${
        held.slot === slot
          ? ""
          : ` (${isSlot(held.slot) ? SLOTS[held.slot] : held.slot})`
      }`
    : null;
  if (held && !opts?.allowMove) {
    return {
      ok: false,
      error: `This form is already used by ${heldLabel}. Move it here to use it for this instead, or pick a different form.`,
      needsMove: true,
    };
  }
  const claimed = await claimForm({
    formId,
    selfKey: `staffing:${staffingCycleId}:${slot}`,
    allowMove: opts?.allowMove,
    actorId: userId,
    ignoreKind: "staffing",
  });
  if (!claimed.ok) return { ok: false, error: claimed.error, needsMove: claimed.needsMove };

  // The mapping and app lock only travel within the same slot: a mapping's
  // roles are slot-shaped (a project-bids mapping can't validate as
  // intent-to-work), so a cross-slot move starts clean rather than carrying
  // something the new slot would reject.
  const carried =
    held && held.slot === slot
      ? {
          columnMapping: held.columnMapping ?? undefined,
          gateAudience: held.gateAudience,
          gateAudienceGroupId: held.gateAudienceGroupId,
        }
      : {};

  await withEvents(async (tx) => {
    if (held) {
      await tx.staffingCycleFormBinding.delete({ where: { id: held.id } });
      await emitTermFormBindingChanged(tx, {
        binding: { id: held.id, slot: held.slot, cycleId: held.staffingCycleId },
        change: "cleared",
        actor: memberActor(userId),
      });
    }
    const bound = await tx.staffingCycleFormBinding.upsert({
      where: { staffingCycleId_slot: { staffingCycleId, slot } },
      create: {
        staffingCycleId,
        slot,
        formId,
        formVersionId: versionId,
        updatedById: userId,
        ...carried,
      },
      update: {
        formId,
        formVersionId: versionId,
        updatedById: userId,
        ...carried,
      },
      select: { id: true },
    });
    await emitTermFormBindingChanged(tx, {
      binding: { id: bound.id, slot, cycleId: staffingCycleId },
      change: "bound",
      actor: memberActor(userId),
    });
  });
  return heldLabel ? { ok: true, movedFrom: heldLabel } : { ok: true };
}

export async function setSlotBinding(
  ...args: Parameters<typeof bindSlot>
): ReturnType<typeof bindSlot> {
  const formId = args[2];
  return formId.trim() ? withFormLock(formId, () => bindSlot(...args)) : bindSlot(...args);
}

// Set (or clear) the app-lock audience for a bound slot. `audience === null`
// turns the lock off. The binding must already exist — you lock the app to a
// form only after binding one. gateAudienceGroupId is reserved for a future
// specific-group option; it's cleared unless the audience is Group.
export async function setSlotGate(
  staffingCycleId: string,
  slot: Slot,
  audience: GateAudience | null,
  groupId: string | null,
  userId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const binding = await prisma.staffingCycleFormBinding.findUnique({
    where: { staffingCycleId_slot: { staffingCycleId, slot } },
    select: { id: true },
  });
  if (!binding)
    return { ok: false, error: "Bind a form before locking the app to it." };

  await withEvents(async (tx) => {
    await tx.staffingCycleFormBinding.update({
      where: { id: binding.id },
      data: {
        gateAudience: audience,
        gateAudienceGroupId: audience === "Group" ? groupId : null,
        updatedById: userId,
      },
    });
    await emitTermFormBindingChanged(tx, {
      binding: { id: binding.id, slot, cycleId: staffingCycleId },
      change: "gate",
      actor: memberActor(userId),
    });
  });
  return { ok: true };
}

// Open or close the bound form for submissions. The form is managed, so Forms
// refuses to publish it; this is the only place a staffing manager can.
export async function setSlotPublished(
  staffingCycleId: string,
  slot: Slot,
  published: boolean,
  actorId: string,
  window?: { opensAt?: Date | null; closesAt?: Date | null },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const binding = await prisma.staffingCycleFormBinding.findUnique({
    where: { staffingCycleId_slot: { staffingCycleId, slot } },
    select: { id: true, formId: true },
  });
  if (!binding)
    return { ok: false, error: "Connect a form before opening it." };
  return withEvents(async (tx) => {
    const result = await setFormPublished(binding.formId, published, { window, actor: memberActor(actorId), tx });
    if ("error" in result) return { ok: false as const, error: result.error };
    const ref = { id: binding.id, slot, cycleId: staffingCycleId };
    if (published) await emitTermFormPublished(tx, { binding: ref, actor: memberActor(actorId), via: "slot" });
    else await emitTermFormClosed(tx, { binding: ref, actor: memberActor(actorId) });
    return { ok: true as const };
  });
}

// Clearing a slot returns it to default (no form surfaced to members).
export async function clearSlotBinding(
  staffingCycleId: string,
  slot: Slot,
  actorId: string,
): Promise<void> {
  const bindings = await prisma.staffingCycleFormBinding.findMany({
    where: { staffingCycleId, slot },
    select: { id: true },
  });
  if (bindings.length === 0) return;
  await withEvents(async (tx) => {
    await tx.staffingCycleFormBinding.deleteMany({ where: { staffingCycleId, slot } });
    for (const b of bindings) {
      await emitTermFormBindingChanged(tx, {
        binding: { id: b.id, slot, cycleId: staffingCycleId },
        change: "cleared",
        actor: memberActor(actorId),
      });
    }
  });
}

export { listBindableForms as listSelectableForms } from "~/forms/lib/form-binding.server";
export type { BindableForm as SelectableForm } from "~/forms/lib/form-binding.server";
