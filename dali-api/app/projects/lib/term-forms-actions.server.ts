import { PAST_TERM_LOCKED } from "./term-forms-copy";
import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { canManageStaffing, getUserRoles } from "~/lib/roles";
import { memberActor, withEvents, type EventTx } from "~/lib/events/emit.server";
import { emitTermFormBindingChanged, emitTermFormClosed, emitTermFormPublished } from "./term-form-events.server";
import { setFormPublished } from "~/forms/lib/form-publish.server";
import { updateFormFields } from "~/forms/lib/form-page.server";
import { createFormVersion } from "~/forms/lib/form-version.server";
import { sendFormReminder } from "~/forms/lib/form-tracker.server";
import { claimForm } from "~/forms/lib/form-binding.server";
import { ensureStaffingCycle } from "./staffing-cycle";
import { loadTermIntents } from "./bid-intent.server";
import { isIntentFilter, matchesIntentFilter } from "./bid-intent";
import { isGateAudience, isSlot, setSlotGate, SLOTS, type GateAudience, type Slot } from "./form-slots";
import {
  bindingState,
  isRosterSlot,
  loadExpectedRoster,
  loadSlotBindings,
  pickCollecting,
  type BindingRecord,
} from "./term-forms.server";

export type TermFormWindow = {
  opensAt?: Date | null;
  closesAt?: Date | null;
  remindBeforeClose?: boolean;
};

type Failure = { ok: false; error: string; status: number; needsMove?: boolean };
type Result<T = object> = ({ ok: true } & T) | Failure;

const fail = (error: string, status = 400): Failure => ({
  ok: false,
  error,
  status,
});

async function guard(actorId: string): Promise<Failure | null> {
  return (await canManageStaffing(actorId)) ? null : fail("Forbidden", 403);
}

async function findBinding(slot: Slot, termId: string): Promise<BindingRecord | null> {
  const all = await loadSlotBindings([slot]);
  return all.find((b) => b.term.id === termId) ?? null;
}

async function publishForTerm(
  binding: Pick<BindingRecord, "id" | "formId" | "openedAt" | "slot" | "cycleId">,
  window: TermFormWindow,
  now: Date,
  actorId: string,
  via: "open" | "reopen",
): Promise<Result<{ scheduled: boolean }>> {
  const scheduled = !!window.opensAt && window.opensAt > now;
  return withEvents(async (tx) => {
    const published = await setFormPublished(
      binding.formId,
      !scheduled,
      { actor: memberActor(actorId), window: { opensAt: window.opensAt ?? null, closesAt: window.closesAt ?? null }, tx },
    );
    if ("error" in published) return fail(published.error, published.status);
    if (window.remindBeforeClose !== undefined) {
      await updateFormFields(binding.formId, { remindBeforeClose: window.remindBeforeClose }, actorId, { tx });
    }
    await tx.staffingCycleFormBinding.update({
      where: { id: binding.id },
      data: { closedAt: null, expectedUserIds: [], ...(scheduled || binding.openedAt ? {} : { openedAt: now }) },
    });
    if (!scheduled) await emitTermFormPublished(tx, { binding, actor: memberActor(actorId), via });
    return { ok: true as const, scheduled };
  });
}

async function closeRecord(tx: EventTx, b: BindingRecord, now: Date, roster: string[], actorId: string): Promise<void> {
  await tx.staffingCycleFormBinding.update({
    where: { id: b.id },
    data: { closedAt: now, expectedUserIds: isRosterSlot(b.slot) ? roster : [] },
  });
  await emitTermFormClosed(tx, { binding: b, actor: memberActor(actorId) });
}

/** Open a slot for a term: creates the term's cycle if needed, snapshots the
 *  form's latest version as a new one, binds it (the old term's binding stays),
 *  then publishes with the window. `formId` picks a different form to start from. */
export async function openForTerm(args: {
  actorId: string;
  slot: string;
  termId: string;
  formId?: string;
  window?: TermFormWindow;
  now?: Date;
}): Promise<Result<{ cycleId: string; bindingId: string; formVersionId: string; scheduled: boolean }>> {
  const denied = await guard(args.actorId);
  if (denied) return denied;
  if (!isSlot(args.slot)) return fail("Unknown form.");
  const slot = args.slot;
  const now = args.now ?? new Date();

  const term = await prisma.term.findUnique({
    where: { id: args.termId },
    select: { id: true, code: true, endDate: true, sortKey: true },
  });
  if (!term) return fail("That term doesn't exist.", 404);

  const all = await loadSlotBindings([slot]);
  if (all.some((b) => b.term.id === term.id)) {
    return fail(`${SLOTS[slot]} already has a form for ${term.code}. Reopen it instead.`, 409);
  }
  const previous = pickCollecting(all, slot);
  if (term.endDate < now) return fail(`${term.code} is over, so its form can't be opened.`, 409);
  if (previous && previous.term.sortKey > term.sortKey) {
    return fail(`${previous.term.code} already has this form, so ${term.code}'s can't be opened.`, 409);
  }
  const formId = args.formId ?? previous?.formId;
  if (!formId) return fail("Connect a form before opening it.");

  const source = await prisma.formVersion.findFirst({
    where: { formId },
    orderBy: { versionNumber: "desc" },
    select: { versionNumber: true, questions: true, intro: true },
  });
  if (!source) return fail("That form has no questions yet.");

  const carried = previous && previous.formId === formId ? previous : null;
  const prevRow = carried
    ? await prisma.staffingCycleFormBinding.findUnique({
        where: { id: carried.id },
        select: { columnMapping: true, gateAudience: true, gateAudienceGroupId: true },
      })
    : null;

  const cycle = await ensureStaffingCycle(term.id, term.code);
  const created = await withEvents(async (tx) => {
    const version = await createFormVersion(
      {
        actorId: args.actorId,
        data: {
          formId,
          versionNumber: source.versionNumber + 1,
          questions: source.questions as object,
          intro: source.intro,
          createdById: args.actorId,
        },
      },
      tx,
    );
    const binding = await tx.staffingCycleFormBinding.create({
      data: {
        staffingCycleId: cycle.id,
        slot,
        formId,
        formVersionId: version.id,
        updatedById: args.actorId,
        ...(prevRow?.columnMapping ? { columnMapping: prevRow.columnMapping as object } : {}),
        gateAudience: prevRow?.gateAudience ?? null,
        gateAudienceGroupId: prevRow?.gateAudienceGroupId ?? null,
      },
      select: { id: true },
    });
    await emitTermFormBindingChanged(tx, {
      binding: { id: binding.id, slot, cycleId: cycle.id },
      change: "bound",
      actor: memberActor(args.actorId),
    });
    return { versionId: version.id, bindingId: binding.id };
  });

  if (previous && bindingState(previous, true, now) === "open") {
    const roster = isRosterSlot(previous.slot) ? await loadExpectedRoster() : [];
    await withEvents(async (tx) => {
      if (previous.formId !== formId) await setFormPublished(previous.formId, false, { actor: memberActor(args.actorId), tx });
      await closeRecord(tx, previous, now, roster, args.actorId);
    });
  }

  const published = await publishForTerm(
    { id: created.bindingId, formId, openedAt: null, slot, cycleId: cycle.id },
    args.window ?? {},
    now,
    args.actorId,
    "open",
  );
  if (!published.ok) return published;

  return {
    ok: true,
    cycleId: cycle.id,
    bindingId: created.bindingId,
    formVersionId: created.versionId,
    scheduled: published.scheduled,
  };
}

async function collectingFor(slot: string, termId: string): Promise<Result<{ binding: BindingRecord }>> {
  if (!isSlot(slot)) return fail("Unknown form.");
  const binding = await findBinding(slot, termId);
  if (!binding) return fail("That term has no form to change.", 404);
  const all = await loadSlotBindings([slot]);
  if (pickCollecting(all, slot)?.id !== binding.id) {
    return fail(PAST_TERM_LOCKED, 409);
  }
  return { ok: true, binding };
}

/** Unpublish now, keep the close date for display, and snapshot who was expected. */
export async function closeTermForm(args: {
  actorId: string;
  slot: string;
  termId: string;
  now?: Date;
}): Promise<Result> {
  const denied = await guard(args.actorId);
  if (denied) return denied;
  const found = await collectingFor(args.slot, args.termId);
  if (!found.ok) return found;
  const now = args.now ?? new Date();
  const roster = isRosterSlot(found.binding.slot) ? await loadExpectedRoster() : [];
  return withEvents(async (tx) => {
    const published = await setFormPublished(found.binding.formId, false, { actor: memberActor(args.actorId), tx });
    if ("error" in published) return fail(published.error, published.status);
    await closeRecord(tx, found.binding, now, roster, args.actorId);
    return { ok: true as const };
  });
}

/** Publish again with a new or cleared close date. */
export async function reopenTermForm(args: {
  actorId: string;
  slot: string;
  termId: string;
  window?: TermFormWindow;
  now?: Date;
}): Promise<Result<{ scheduled: boolean }>> {
  const denied = await guard(args.actorId);
  if (denied) return denied;
  const found = await collectingFor(args.slot, args.termId);
  if (!found.ok) return found;
  return publishForTerm(found.binding, args.window ?? {}, args.now ?? new Date(), args.actorId, "reopen");
}

/** Swap the form a term collects with. Responses already in stay under the
 *  old form's questions; the new form gets the old one's open state and dates. */
export async function changeTermForm(args: {
  actorId: string;
  slot: string;
  termId: string;
  formId: string;
  allowMove?: boolean;
}): Promise<Result> {
  const denied = await guard(args.actorId);
  if (denied) return denied;
  const found = await collectingFor(args.slot, args.termId);
  if (!found.ok) return found;
  const { binding } = found;
  if (!args.formId) return fail("Pick a form.");
  if (args.formId === binding.formId) return fail("That's already this term's form.");

  const source = await prisma.formVersion.findFirst({
    where: { formId: args.formId, form: { archivedAt: null } },
    orderBy: { versionNumber: "desc" },
    select: { versionNumber: true, questions: true, intro: true },
  });
  if (!source) return fail("That form has no questions yet.");

  const otherSlot = await prisma.staffingCycleFormBinding.findFirst({
    where: { formId: args.formId, slot: { not: binding.slot } },
    select: { slot: true },
  });
  if (otherSlot) {
    const name = isSlot(otherSlot.slot) ? SLOTS[otherSlot.slot] : otherSlot.slot;
    return fail(`That form is already used for ${name}. Pick a different form.`, 409);
  }
  const claimed = await claimForm({
    formId: args.formId,
    selfKey: `staffing:${binding.cycleId}:${binding.slot}`,
    allowMove: args.allowMove,
    actorId: args.actorId,
    ignoreKind: "staffing",
  });
  if (!claimed.ok) return { ok: false, error: claimed.error, status: claimed.status, needsMove: claimed.needsMove };

  const earlier = await prisma.staffingCycleFormBinding.findFirst({
    where: { formId: args.formId, slot: binding.slot },
    orderBy: { updatedAt: "desc" },
    select: { columnMapping: true },
  });

  return withEvents(async (tx) => {
    const version = await createFormVersion(
      {
        actorId: args.actorId,
        data: {
          formId: args.formId,
          versionNumber: source.versionNumber + 1,
          questions: source.questions as object,
          intro: source.intro,
          createdById: args.actorId,
        },
      },
      tx,
    );
    await tx.staffingCycleFormBinding.update({
      where: { id: binding.id },
      data: {
        formId: args.formId,
        formVersionId: version.id,
        updatedById: args.actorId,
        ...(earlier?.columnMapping ? { columnMapping: earlier.columnMapping as object } : {}),
      },
    });
    const actor = memberActor(args.actorId);
    if (binding.published) {
      const closed = await setFormPublished(binding.formId, false, { actor, tx });
      if ("error" in closed) throw new Error(closed.error);
    }
    const opened = await setFormPublished(args.formId, binding.published, {
      actor,
      window: { opensAt: binding.opensAt, closesAt: binding.closesAt },
      tx,
    });
    if ("error" in opened) throw new Error(opened.error);
    await emitTermFormBindingChanged(tx, {
      binding: { id: binding.id, slot: binding.slot, cycleId: binding.cycleId },
      change: "bound",
      actor,
    });
    return { ok: true as const };
  }).catch((e: unknown) => fail(e instanceof Error ? e.message : "Couldn't change the form."));
}

/** Move or clear the close date without opening or closing the form. */
export async function setTermFormCloseDate(args: {
  actorId: string;
  slot: string;
  termId: string;
  closesAt: Date | null;
  now?: Date;
}): Promise<Result> {
  const denied = await guard(args.actorId);
  if (denied) return denied;
  const found = await collectingFor(args.slot, args.termId);
  if (!found.ok) return found;
  const now = args.now ?? new Date();
  const state = bindingState(found.binding, true, now);
  if (state !== "open" && state !== "scheduled") return fail("Reopen the form to give it a new close date.", 409);
  if (args.closesAt && args.closesAt <= now) return fail("Pick a close date in the future.");
  const saved = await setFormPublished(found.binding.formId, found.binding.published, {
    actor: memberActor(args.actorId),
    window: { closesAt: args.closesAt },
  });
  return "error" in saved ? fail(saved.error, saved.status) : { ok: true };
}

/** Lock the app for an audience until they fill this term's form, or unlock it. */
export async function setTermFormLock(args: {
  actorId: string;
  slot: string;
  termId: string;
  audience: string;
}): Promise<Result> {
  const denied = await guard(args.actorId);
  if (denied) return denied;
  if (args.audience && !isGateAudience(args.audience)) return fail("Pick who the lock applies to.");
  const found = await collectingFor(args.slot, args.termId);
  if (!found.ok) return found;
  const slot = found.binding.slot as Slot;
  const saved = await setSlotGate(
    found.binding.cycleId,
    slot,
    args.audience ? (args.audience as GateAudience) : null,
    null,
    args.actorId,
  );
  return saved.ok ? { ok: true } : fail(saved.error);
}

/** Take back an opening nobody has responded to: the term goes back to not open. */
export async function undoTermFormOpening(args: {
  actorId: string;
  slot: string;
  termId: string;
}): Promise<Result> {
  const denied = await guard(args.actorId);
  if (denied) return denied;
  const found = await collectingFor(args.slot, args.termId);
  if (!found.ok) return found;
  const { binding } = found;
  const responses = await prisma.formSubmission.count({
    where: { staffingCycleId: binding.cycleId, slot: binding.slot },
  });
  if (responses > 0) return fail("Members have already responded, so close the form instead.", 409);
  return withEvents(async (tx) => {
    const actor = memberActor(args.actorId);
    const closed = await setFormPublished(binding.formId, false, { actor, tx });
    if ("error" in closed) return fail(closed.error, closed.status);
    await tx.staffingCycleFormBinding.delete({ where: { id: binding.id } });
    await emitTermFormBindingChanged(tx, {
      binding: { id: binding.id, slot: binding.slot, cycleId: binding.cycleId },
      change: "cleared",
      actor,
    });
    return { ok: true as const };
  });
}

const MAX_OTHER_BID_FORMS = 10;

/** Other forms whose responses also count as a bid for this term. Each must be
 *  a form no term is bound to, so its responses aren't counted twice. */
export async function setOtherBidForms(args: {
  actorId: string;
  termId: string;
  formIds: string[];
}): Promise<Result<{ otherBidFormIds: string[] }>> {
  const denied = await guard(args.actorId);
  if (denied) return denied;
  const binding = await findBinding("project-bids", args.termId);
  if (!binding) return fail("That term has no project bids form.", 404);
  const formIds = [...new Set(args.formIds.filter(Boolean))];
  if (formIds.length > MAX_OTHER_BID_FORMS) return fail(`Pick at most ${MAX_OTHER_BID_FORMS} forms.`);
  if (formIds.includes(binding.formId)) return fail("That's already this term's bid form.");
  if (formIds.length > 0) {
    const [forms, bound] = await Promise.all([
      prisma.form.findMany({ where: { id: { in: formIds } }, select: { id: true } }),
      prisma.staffingCycleFormBinding.findFirst({
        where: { formId: { in: formIds } },
        select: { form: { select: { name: true } } },
      }),
    ]);
    if (forms.length !== formIds.length) return fail("One of those forms doesn't exist.", 404);
    if (bound) return fail(`${bound.form.name} is already a term form, so its responses count there.`);
  }
  await prisma.staffingCycleFormBinding.update({
    where: { id: binding.id },
    data: { otherBidFormIds: formIds },
  });
  return { ok: true, otherBidFormIds: formIds };
}

/** Level up triage: the request leaves Needs Core and the member isn't told. */
export async function dismissLevelUpRequest(args: {
  actorId: string;
  submissionId: string;
  now?: Date;
}): Promise<Result> {
  const denied = await guard(args.actorId);
  if (denied) return denied;
  const submission = await prisma.formSubmission.findUnique({
    where: { id: args.submissionId },
    select: { slot: true, reviewedAt: true },
  });
  if (!submission || submission.slot !== "level-up") return fail("That request wasn't found.", 404);
  if (!submission.reviewedAt) {
    await prisma.formSubmission.update({
      where: { id: args.submissionId },
      data: { reviewedAt: args.now ?? new Date(), reviewedById: args.actorId },
    });
  }
  return { ok: true };
}

const parseDate = (raw: FormDataEntryValue | null): Date | null | undefined => {
  if (raw === null || raw === undefined) return undefined;
  const s = String(raw).trim();
  if (!s) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? undefined : d;
};

function windowFrom(form: FormData): TermFormWindow {
  const remind = form.get("remindBeforeClose");
  return {
    opensAt: parseDate(form.get("opensAt")),
    closesAt: parseDate(form.get("closesAt")),
    ...(remind === null ? {} : { remindBeforeClose: remind === "1" }),
  };
}

export async function handleTermFormsAction(request: Request): Promise<Response> {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;
  const actorId = auth.user.sub;
  const roles = await getUserRoles(actorId, request);
  if (!roles.canViewStaffing) return Response.json({ error: "Forbidden" }, { status: 403 });

  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  const slot = String(form.get("slot") ?? "");
  const termId = String(form.get("termId") ?? "");
  const respond = (r: Result<object>) =>
    r.ok
      ? Response.json(r)
      : Response.json(r.needsMove ? { error: r.error, needsMove: true } : { error: r.error }, { status: r.status });

  if (intent === "open") {
    return respond(
      await openForTerm({
        actorId,
        slot,
        termId,
        formId: String(form.get("formId") ?? "") || undefined,
        window: windowFrom(form),
      }),
    );
  }
  if (intent === "close") return respond(await closeTermForm({ actorId, slot, termId }));
  if (intent === "reopen") return respond(await reopenTermForm({ actorId, slot, termId, window: windowFrom(form) }));
  if (intent === "change-form") {
    return respond(
      await changeTermForm({
        actorId,
        slot,
        termId,
        formId: String(form.get("formId") ?? ""),
        allowMove: form.get("allowMove") === "1",
      }),
    );
  }
  if (intent === "set-close-date") {
    const closesAt = parseDate(form.get("closesAt"));
    if (closesAt === undefined) return Response.json({ error: "That date isn't valid." }, { status: 400 });
    return respond(await setTermFormCloseDate({ actorId, slot, termId, closesAt }));
  }
  if (intent === "set-lock") {
    return respond(await setTermFormLock({ actorId, slot, termId, audience: String(form.get("gateAudience") ?? "") }));
  }
  if (intent === "undo-open") return respond(await undoTermFormOpening({ actorId, slot, termId }));
  if (intent === "dismiss") {
    return respond(await dismissLevelUpRequest({ actorId, submissionId: String(form.get("submissionId") ?? "") }));
  }
  if (intent === "other-bid-forms") {
    return respond(await setOtherBidForms({ actorId, termId, formIds: form.getAll("formId").map(String) }));
  }
  if (intent === "remind") {
    if (!isSlot(slot)) return Response.json({ error: "Unknown form." }, { status: 400 });
    const binding = await findBinding(slot, termId);
    if (!binding) return Response.json({ error: "That term has no form." }, { status: 404 });
    const group = form.get("intentGroup");
    let include: ((userId: string) => boolean) | undefined;
    if (slot === "project-bids" && isIntentFilter(group) && group !== "all") {
      const intents = await loadTermIntents(binding.term.id);
      include = (userId) => matchesIntentFilter(intents.get(userId) ?? "none", group);
    }
    const result = await sendFormReminder({
      formId: binding.formId,
      actorId,
      message: String(form.get("message") ?? ""),
      request,
      include,
    });
    return "error" in result
      ? Response.json({ error: result.error }, { status: result.status })
      : Response.json(result);
  }
  return Response.json({ error: "Unknown intent" }, { status: 400 });
}
