import { prisma } from "~/lib/db.server";
import { nextTerm } from "~/lib/roles";
import { ACTIVE_LAB_MEMBER_WHERE } from "~/lib/prisma-shapes";
import { isFormOpen } from "~/forms/lib/form-publish.server";
import { SLOTS, type Slot } from "./form-slots";
import { parseColumnMapping } from "./slot-roles";
import { resolveTargetPromotions } from "./level-up-targets.server";
import { bidExpectedIds, loadBidderIds, loadTermIntents } from "./bid-intent.server";

export const TERM_FORM_SLOTS: Slot[] = ["intent-to-work", "level-up", "project-bids"];
export const ROSTER_SLOTS: readonly Slot[] = ["intent-to-work", "project-bids"];

export const isRosterSlot = (slot: string): slot is Slot =>
  (ROSTER_SLOTS as readonly string[]).includes(slot);

export type TermFormState = "not-open" | "scheduled" | "open" | "closed";

export type TermFormBindingView = {
  bindingId: string;
  cycleId: string;
  formId: string;
  formName: string;
  published: boolean;
  publicToken: string | null;
  opensAt: string | null;
  closesAt: string | null;
  openedAt: string | null;
  closedAt: string | null;
  hasMapping: boolean;
  otherBidFormIds: string[];
};

export type TermFormCounts = {
  responded: number;
  /** Null when no total can be known (a term closed before snapshots existed, or never opened). */
  expected: number | null;
  missing: number | null;
  missingUserIds: string[];
  /** Level up only. `unmapped` rows have no resolved target and stay out of Needs Core. */
  levelUp: { decided: number; pending: number; unmapped: number } | null;
};

export type TermFormRow = {
  slot: Slot;
  label: string;
  term: { id: string; code: string } | null;
  nextTermMissing: boolean;
  termStarted: boolean;
  state: TermFormState;
  /** Open with no close date after its term started: it never rolls to the next term. */
  stillOpen: boolean;
  /** Nothing to open: the term is over, or a later term already has this form. */
  tooLate: boolean;
  collecting: boolean;
  binding: TermFormBindingView | null;
  counts: TermFormCounts | null;
};

export type BindingRecord = {
  id: string;
  slot: string;
  cycleId: string;
  term: { id: string; code: string; startDate: Date; endDate: Date; sortKey: number };
  formId: string;
  formName: string;
  formVersionId: string | null;
  updatedAt: Date;
  published: boolean;
  publicToken: string | null;
  opensAt: Date | null;
  closesAt: Date | null;
  openedAt: Date | null;
  closedAt: Date | null;
  expectedUserIds: string[];
  otherBidFormIds: string[];
  columnMapping: unknown;
};

export async function loadSlotBindings(slots: readonly string[] = TERM_FORM_SLOTS): Promise<BindingRecord[]> {
  const rows = await prisma.staffingCycleFormBinding.findMany({
    where: { slot: { in: [...slots] } },
    select: {
      id: true,
      slot: true,
      staffingCycleId: true,
      formId: true,
      formVersionId: true,
      updatedAt: true,
      openedAt: true,
      closedAt: true,
      expectedUserIds: true,
      otherBidFormIds: true,
      columnMapping: true,
      staffingCycle: {
        select: {
          term: { select: { id: true, code: true, startDate: true, endDate: true, sortKey: true } },
        },
      },
      form: {
        select: {
          name: true,
          published: true,
          publicToken: true,
          opensAt: true,
          closesAt: true,
        },
      },
    },
  });
  return rows.map((r) => ({
    id: r.id,
    slot: r.slot,
    cycleId: r.staffingCycleId,
    term: r.staffingCycle.term,
    formId: r.formId,
    formName: r.form.name,
    formVersionId: r.formVersionId,
    updatedAt: r.updatedAt,
    published: r.form.published,
    publicToken: r.form.publicToken,
    opensAt: r.form.opensAt,
    closesAt: r.form.closesAt,
    openedAt: r.openedAt,
    closedAt: r.closedAt,
    expectedUserIds: r.expectedUserIds,
    otherBidFormIds: r.otherBidFormIds,
    columnMapping: r.columnMapping,
  }));
}

export function pickCollecting(bindings: BindingRecord[], slot: string): BindingRecord | null {
  return bindings.filter((b) => b.slot === slot).sort((a, b) => b.term.sortKey - a.term.sortKey)[0] ?? null;
}

export function bindingState(b: BindingRecord, collecting: boolean, now: Date): TermFormState {
  if (collecting && b.publicToken && isFormOpen(b, now)) return "open";
  if (collecting && !b.published && b.opensAt && b.opensAt > now && !b.closedAt) return "scheduled";
  return "closed";
}

/** Active lab members who aren't staff. Alumni are never Active, so they're out. */
export async function loadExpectedRoster(): Promise<string[]> {
  const users = await prisma.user.findMany({
    where: {
      ...ACTIVE_LAB_MEMBER_WHERE,
      OR: [{ adminMembership: { is: null } }, { adminMembership: { isStaff: false } }],
    },
    select: { id: true },
  });
  return users.map((u) => u.id);
}

/** Who a term's form expected. Live while open or scheduled, the snapshot once
 *  closed, and unknown for terms that closed before snapshots existed. */
export function expectedIdsFor(
  b: Pick<BindingRecord, "closedAt" | "expectedUserIds">,
  state: TermFormState,
  live: string[],
): string[] | null {
  if (b.closedAt) return b.expectedUserIds.length > 0 ? b.expectedUserIds : null;
  return state === "open" || state === "scheduled" ? live : null;
}

type RosterCache = { get(): Promise<string[]> };

function lazyRoster(): RosterCache {
  let pending: Promise<string[]> | null = null;
  return { get: () => (pending ??= loadExpectedRoster()) };
}

export async function computeCounts(
  b: BindingRecord,
  state: TermFormState,
  roster: RosterCache,
): Promise<TermFormCounts> {
  const subs = await prisma.formSubmission.findMany({
    where: { staffingCycleId: b.cycleId, slot: b.slot },
    select: { userId: true, reviewedAt: true },
  });
  let submitterIds = new Set(subs.flatMap((s) => (s.userId ? [s.userId] : [])));

  let expected: number | null = null;
  let missingUserIds: string[] = [];
  let missing: number | null = null;
  if (isRosterSlot(b.slot)) {
    let ids = expectedIdsFor(b, state, state === "open" || state === "scheduled" ? await roster.get() : []);
    if (b.slot === "project-bids") {
      const [intents, bidders] = await Promise.all([loadTermIntents(b.term.id), loadBidderIds(b)]);
      ids = bidExpectedIds(ids, intents);
      submitterIds = bidders;
    }
    if (ids) {
      expected = ids.length;
      missingUserIds = ids.filter((id) => !submitterIds.has(id));
      missing = missingUserIds.length;
    }
  }

  let levelUp: TermFormCounts["levelUp"] = null;
  if (b.slot === "level-up") {
    const userIds = [...submitterIds];
    const targets = await resolveTargetPromotions(userIds, [b.cycleId], {
      mapping: parseColumnMapping(b.columnMapping),
    });
    const reviewed = new Set(subs.flatMap((s) => (s.userId && s.reviewedAt ? [s.userId] : [])));
    levelUp = { decided: 0, pending: 0, unmapped: 0 };
    for (const id of userIds) {
      const target = targets.get(id) ?? null;
      if (target?.alreadyPromoted || reviewed.has(id)) levelUp.decided++;
      else if (target) levelUp.pending++;
      else levelUp.unmapped++;
    }
  }

  return { responded: subs.length, expected, missing, missingUserIds, levelUp };
}

function viewOf(b: BindingRecord): TermFormBindingView {
  return {
    bindingId: b.id,
    cycleId: b.cycleId,
    formId: b.formId,
    formName: b.formName,
    published: b.published,
    publicToken: b.publicToken,
    opensAt: b.opensAt?.toISOString() ?? null,
    closesAt: b.closesAt?.toISOString() ?? null,
    openedAt: b.openedAt?.toISOString() ?? null,
    closedAt: b.closedAt?.toISOString() ?? null,
    hasMapping: parseColumnMapping(b.columnMapping) !== null,
    otherBidFormIds: b.otherBidFormIds,
  };
}

type Ctx = { bindings: BindingRecord[]; next: { id: string; code: string } | null; now: Date; roster: RosterCache };

type RowTerm = { id: string; code: string; startDate?: Date; endDate?: Date; sortKey?: number };

async function rowFor(slot: Slot, term: RowTerm | null, ctx: Ctx): Promise<TermFormRow> {
  const collectingRec = pickCollecting(ctx.bindings, slot);
  const rec = term ? (ctx.bindings.find((b) => b.slot === slot && b.term.id === term.id) ?? null) : null;
  const collecting = !!rec && rec.id === collectingRec?.id;
  const state = rec ? bindingState(rec, collecting, ctx.now) : "not-open";
  const startDate = rec?.term.startDate ?? term?.startDate ?? null;
  const termStarted = !!startDate && startDate <= ctx.now;
  return {
    slot,
    label: SLOTS[slot],
    term: term ? { id: term.id, code: term.code } : null,
    nextTermMissing: term === null,
    termStarted,
    state,
    stillOpen: state === "open" && termStarted && !rec?.closesAt,
    tooLate:
      !rec &&
      ((!!term?.endDate && term.endDate < ctx.now) ||
        (term?.sortKey !== undefined && !!collectingRec && collectingRec.term.sortKey > term.sortKey)),
    collecting,
    binding: rec ? viewOf(rec) : null,
    counts: rec ? await computeCounts(rec, state, ctx.roster) : null,
  };
}

async function loadCtx(now: Date): Promise<Ctx> {
  const [bindings, next] = await Promise.all([loadSlotBindings(), nextTerm(now)]);
  return { bindings, next, now, roster: lazyRoster() };
}

/** The term a slot's row is about: its collecting binding's term while that
 *  form is open or its term hasn't started, else the next term. */
export function rowTerm(
  collecting: BindingRecord | null,
  next: { id: string; code: string } | null,
  now: Date,
): { id: string; code: string } | null {
  if (collecting) {
    const state = bindingState(collecting, true, now);
    if (state === "open" || state === "scheduled" || collecting.term.startDate > now) return collecting.term;
  }
  return next;
}

/** One row per slot, each for its own term. Reads only; never creates a cycle. */
export async function loadTermFormsOverview(now = new Date()): Promise<TermFormRow[]> {
  return (await loadTermFormsForTerm(null, now)).rows;
}

/** The overview for the page's term picker: each form's own round, or one term's three forms. */
export async function loadTermFormsForTerm(
  termId: string | null,
  now = new Date(),
): Promise<{ rows: TermFormRow[]; terms: { id: string; code: string }[]; termId: string | null }> {
  const ctx = await loadCtx(now);
  const byId = new Map<string, RowTerm>(ctx.bindings.map((b) => [b.term.id, b.term]));
  const ordered = [...byId.values()].sort((a, b) => (b.sortKey ?? 0) - (a.sortKey ?? 0));
  const terms = ctx.next && !byId.has(ctx.next.id) ? [ctx.next, ...ordered] : ordered;
  const picked = terms.find((t) => t.id === termId) ?? null;
  const rows: TermFormRow[] = [];
  for (const slot of TERM_FORM_SLOTS) {
    rows.push(await rowFor(slot, picked ?? rowTerm(pickCollecting(ctx.bindings, slot), ctx.next, now), ctx));
  }
  return { rows, terms: terms.map((t) => ({ id: t.id, code: t.code })), termId: picked?.id ?? null };
}

export type TermFormPicker = {
  upcoming: { id: string; code: string } | null;
  collected: {
    term: { id: string; code: string };
    state: TermFormState;
    openedAt: string | null;
    closedAt: string | null;
    closesAt: string | null;
    counts: TermFormCounts;
  }[];
};

/** The form page for one slot. `termId` comes from the row link or the picker;
 *  a term with no cycle comes back as "not-open" and nothing is created. */
export async function loadTermFormPage(
  slot: Slot,
  termId: string | null,
  now = new Date(),
): Promise<{ row: TermFormRow; picker: TermFormPicker } | null> {
  const ctx = await loadCtx(now);
  let term: { id: string; code: string; startDate?: Date } | null;
  if (termId) {
    term = await prisma.term.findUnique({
      where: { id: termId },
      select: { id: true, code: true, startDate: true },
    });
    if (!term) return null;
  } else {
    term = rowTerm(pickCollecting(ctx.bindings, slot), ctx.next, now);
  }
  const row = await rowFor(slot, term, ctx);

  const slotBindings = ctx.bindings
    .filter((b) => b.slot === slot)
    .sort((a, b) => b.term.sortKey - a.term.sortKey);
  const collectingRec = pickCollecting(ctx.bindings, slot);
  const collected: TermFormPicker["collected"] = [];
  for (const b of slotBindings) {
    const state = bindingState(b, b.id === collectingRec?.id, now);
    collected.push({
      term: { id: b.term.id, code: b.term.code },
      state,
      openedAt: b.openedAt?.toISOString() ?? null,
      closedAt: b.closedAt?.toISOString() ?? null,
      closesAt: b.closesAt?.toISOString() ?? null,
      counts: await computeCounts(b, state, ctx.roster),
    });
  }
  const upcoming = ctx.next && !slotBindings.some((b) => b.term.id === ctx.next!.id) ? ctx.next : null;
  return { row, picker: { upcoming, collected } };
}

export type OpenSlotForm = {
  slot: Slot;
  slotLabel: string;
  formName: string;
  publicToken: string;
  closesAt: string | null;
  cycleId: string;
};

/** What a member can fill right now, one per slot: the collecting binding of
 *  each slot's row, only when open. The same rows Core sees. */
export async function listOpenSlotForms(now = new Date()): Promise<OpenSlotForm[]> {
  const ctx = await loadCtx(now);
  const out: OpenSlotForm[] = [];
  for (const slot of TERM_FORM_SLOTS) {
    const collecting = pickCollecting(ctx.bindings, slot);
    if (!collecting) continue;
    if (rowTerm(collecting, ctx.next, now)?.id !== collecting.term.id) continue;
    if (bindingState(collecting, true, now) !== "open" || !collecting.publicToken) continue;
    out.push({
      slot,
      slotLabel: SLOTS[slot],
      formName: collecting.formName,
      publicToken: collecting.publicToken,
      closesAt: collecting.closesAt?.toISOString() ?? null,
      cycleId: collecting.cycleId,
    });
  }
  return out;
}

/** Expected members for a form's collecting binding, from only a form id. */
export async function resolveFormRoster(
  formId: string,
): Promise<{ slot: Slot; cycleId: string; userIds: string[]; respondedIds: Set<string> } | null> {
  const all = await loadSlotBindings();
  const mine = all.filter((b) => b.formId === formId && isRosterSlot(b.slot));
  if (mine.length === 0) return null;
  const slot = mine[0].slot as Slot;
  const collecting = pickCollecting(mine, slot);
  if (!collecting) return null;
  const state = bindingState(collecting, true, new Date());
  const roster = expectedIdsFor(collecting, state, state === "open" || state === "scheduled" ? await loadExpectedRoster() : []);
  if (slot === "project-bids") {
    const [intents, bidders] = await Promise.all([loadTermIntents(collecting.term.id), loadBidderIds(collecting)]);
    const userIds = bidExpectedIds(roster, intents);
    return userIds ? { slot, cycleId: collecting.cycleId, userIds, respondedIds: bidders } : null;
  }
  if (!roster) return null;
  const subs = await prisma.formSubmission.findMany({
    where: { staffingCycleId: collecting.cycleId, slot },
    select: { userId: true },
  });
  return {
    slot,
    cycleId: collecting.cycleId,
    userIds: roster,
    respondedIds: new Set(subs.flatMap((s) => (s.userId ? [s.userId] : []))),
  };
}
