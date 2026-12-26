import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  canManage: vi.fn(),
  getUserRoles: vi.fn(),
  nextTerm: vi.fn(),
  requireAuth: vi.fn(),
  setFormPublished: vi.fn(),
  sendFormReminder: vi.fn(),
  ensureCycle: vi.fn(),
  audit: vi.fn(),
  claimForm: vi.fn(),
}));

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/roles", () => ({ canManageStaffing: m.canManage, getUserRoles: m.getUserRoles, nextTerm: m.nextTerm }));
vi.mock("~/lib/auth", () => ({ requireAuth: m.requireAuth }));
vi.mock("~/lib/audit", () => ({ logAuditEvent: m.audit }));
vi.mock("~/projects/lib/term-form-events.server", () => ({
  emitTermFormPublished: vi.fn(),
  emitTermFormClosed: vi.fn(),
  emitTermFormBindingChanged: vi.fn(),
}));
vi.mock("~/forms/lib/form-publish.server", async () => ({
  setFormPublished: m.setFormPublished,
  isFormOpen: (f: { published: boolean; closesAt: Date | null }, now = new Date()) =>
    f.published && (!f.closesAt || f.closesAt > now),
}));
vi.mock("~/forms/lib/form-tracker.server", () => ({ sendFormReminder: m.sendFormReminder }));
vi.mock("~/projects/lib/staffing-cycle", () => ({ ensureStaffingCycle: m.ensureCycle }));
vi.mock("~/forms/lib/form-binding.server", () => ({
  claimForm: m.claimForm,
  withFormLock: (_id: string, fn: () => unknown) => fn(),
}));

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import {
  emitTermFormBindingChanged,
  emitTermFormClosed,
  emitTermFormPublished,
} from "~/projects/lib/term-form-events.server";
import {
  changeTermForm,
  closeTermForm,
  dismissLevelUpRequest,
  handleTermFormsAction,
  openForTerm,
  reopenTermForm,
  setTermFormCloseDate,
  setTermFormLock,
  undoTermFormOpening,
} from "~/projects/lib/term-forms-actions.server";

const db = prisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>> & {
  $transaction: ReturnType<typeof vi.fn>;
};

const ACTOR = { kind: "member", userId: "core" };
const NOW = new Date("2026-12-04T12:00:00Z");
const T26F = { id: "t26f", code: "26F", sortKey: 20264, startDate: new Date("2026-09-14"), endDate: new Date("2026-11-25") };
const T27W = { id: "t27w", code: "27W", sortKey: 20271, startDate: new Date("2027-01-04"), endDate: new Date("2027-03-12") };

function bindingRow(o: { id: string; slot?: string; term: typeof T26F; formId?: string; versionId?: string; published?: boolean; closedAt?: Date | null; updatedAt?: string }) {
  return {
    id: o.id,
    slot: o.slot ?? "intent-to-work",
    staffingCycleId: `cyc-${o.term.id}`,
    formId: o.formId ?? "form-1",
    formVersionId: o.versionId ?? "v2",
    updatedAt: new Date(o.updatedAt ?? "2026-10-01"),
    openedAt: null,
    closedAt: o.closedAt ?? null,
    expectedUserIds: [],
    columnMapping: null,
    staffingCycle: { term: o.term },
    form: {
      name: "Intent",
      published: o.published ?? false,
      publicToken: "tok",
      opensAt: null,
      closesAt: null,
      versions: [{ id: "v2" }],
    },
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  m.canManage.mockResolvedValue(true);
  m.setFormPublished.mockResolvedValue({ ok: true });
  m.ensureCycle.mockResolvedValue({ id: "cyc-t27w" });
  m.audit.mockResolvedValue(undefined);
  m.claimForm.mockResolvedValue({ ok: true, movedFrom: [] });
  db.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(db));
  db.term.findUnique.mockResolvedValue(T27W);
  db.staffingCycleFormBinding.findMany.mockResolvedValue([bindingRow({ id: "old", term: T26F, published: true })]);
  db.staffingCycleFormBinding.findUnique.mockResolvedValue({
    columnMapping: { version: 1, entries: [] },
    gateAudience: "Members",
    gateAudienceGroupId: null,
  });
  db.staffingCycleFormBinding.create.mockResolvedValue({ id: "new" });
  db.staffingCycleFormBinding.update.mockResolvedValue({});
  db.formVersion.findFirst.mockResolvedValue({ versionNumber: 2, questions: [{ key: "q1" }], intro: "Hi" });
  db.formVersion.create.mockResolvedValue({ id: "v3", versionNumber: 3 });
  db.user.findMany.mockResolvedValue([{ id: "ada" }]);
  db.form.update.mockResolvedValue({});
});

describe("openForTerm", () => {
  const args = { actorId: "core", slot: "intent-to-work", termId: "t27w", now: NOW };

  it("refuses anyone who can't manage staffing, before touching anything", async () => {
    m.canManage.mockResolvedValue(false);
    expect(await openForTerm(args)).toMatchObject({ ok: false, status: 403 });
    expect(m.ensureCycle).not.toHaveBeenCalled();
    expect(db.formVersion.create).not.toHaveBeenCalled();
  });

  it("rejects an unknown slot and an unknown term", async () => {
    expect(await openForTerm({ ...args, slot: "vibes" })).toMatchObject({ ok: false, status: 400 });
    db.term.findUnique.mockResolvedValue(null);
    expect(await openForTerm(args)).toMatchObject({ ok: false, status: 404 });
  });

  it("creates the cycle, cuts a new version, binds it with the column mapping, and publishes with the window", async () => {
    const closesAt = new Date("2027-01-20T05:00:00Z");
    const out = await openForTerm({ ...args, window: { closesAt, remindBeforeClose: true } });

    expect(out).toEqual({ ok: true, cycleId: "cyc-t27w", bindingId: "new", formVersionId: "v3", scheduled: false });
    expect(m.ensureCycle).toHaveBeenCalledWith("t27w", "27W");
    expect(emit).toHaveBeenCalledWith(db, {
      type: "form.version_created",
      entityId: "form-1",
      actor: ACTOR,
      data: { versionId: "v3", versionNumber: 3 },
      request: undefined,
    });
    expect(db.formVersion.create).toHaveBeenCalledWith({
      data: { formId: "form-1", versionNumber: 3, questions: [{ key: "q1" }], intro: "Hi", createdById: "core" },
      select: { id: true, versionNumber: true },
    });
    expect(db.staffingCycleFormBinding.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        staffingCycleId: "cyc-t27w",
        slot: "intent-to-work",
        formId: "form-1",
        formVersionId: "v3",
        columnMapping: { version: 1, entries: [] },
        gateAudience: "Members",
      }),
      select: { id: true },
    });
    expect(m.setFormPublished).toHaveBeenCalledWith("form-1", true, { actor: ACTOR, window: { opensAt: null, closesAt }, tx: db });
    expect(db.form.update).toHaveBeenCalledWith({ where: { id: "form-1" }, data: { remindBeforeClose: true } });
    expect(db.staffingCycleFormBinding.update).toHaveBeenCalledWith({
      where: { id: "new" },
      data: { closedAt: null, expectedUserIds: [], openedAt: NOW },
    });
    expect(emitTermFormBindingChanged).toHaveBeenCalledWith(db, {
      binding: { id: "new", slot: "intent-to-work", cycleId: "cyc-t27w" },
      change: "bound",
      actor: { kind: "member", userId: "core" },
    });
    expect(emitTermFormPublished).toHaveBeenCalledExactlyOnceWith(db, {
      binding: expect.objectContaining({ id: "new", slot: "intent-to-work", cycleId: "cyc-t27w" }),
      actor: { kind: "member", userId: "core" },
      via: "open",
    });
    expect(m.audit).not.toHaveBeenCalled();
  });

  it("keeps the previous term's binding: nothing is deleted or moved (regression for setSlotBinding's move)", async () => {
    await openForTerm(args);
    expect(db.staffingCycleFormBinding.delete).not.toHaveBeenCalled();
    expect(db.staffingCycleFormBinding.deleteMany).not.toHaveBeenCalled();
    expect(db.staffingCycleFormBinding.upsert).not.toHaveBeenCalled();
    const oldWrites = db.staffingCycleFormBinding.update.mock.calls.filter((c) => c[0].where.id === "old");
    for (const [{ data }] of oldWrites) {
      expect(Object.keys(data).sort()).toEqual(["closedAt", "expectedUserIds"]);
    }
    expect(db.staffingCycleFormBinding.create.mock.calls[0][0].data.formVersionId).not.toBe("v2");
  });

  it("closes the old term's record when its form was still open, with the roster snapshot", async () => {
    await openForTerm(args);
    expect(db.staffingCycleFormBinding.update).toHaveBeenCalledWith({
      where: { id: "old" },
      data: { closedAt: NOW, expectedUserIds: ["ada"] },
    });
    expect(m.setFormPublished).not.toHaveBeenCalledWith("form-1", false, { actor: ACTOR, tx: db });
    expect(emitTermFormClosed).toHaveBeenCalledExactlyOnceWith(db, {
      binding: expect.objectContaining({ id: "old" }),
      actor: { kind: "member", userId: "core" },
    });
  });

  it("unpublishes the old form when opening from a different one", async () => {
    db.formVersion.findFirst.mockResolvedValue({ versionNumber: 1, questions: [], intro: null });
    await openForTerm({ ...args, formId: "form-2" });
    expect(m.setFormPublished).toHaveBeenCalledWith("form-1", false, { actor: ACTOR, tx: db });
    expect(m.setFormPublished).toHaveBeenCalledWith("form-2", true, expect.anything());
    const data = db.staffingCycleFormBinding.create.mock.calls[0][0].data;
    expect(data).not.toHaveProperty("columnMapping");
  });

  it("schedules instead of publishing when the open date is ahead", async () => {
    const opensAt = new Date("2026-12-10T00:00:00Z");
    const out = await openForTerm({ ...args, window: { opensAt } });
    expect(out).toMatchObject({ ok: true, scheduled: true });
    expect(m.setFormPublished).toHaveBeenCalledWith("form-1", false, { actor: ACTOR, window: { opensAt, closesAt: null }, tx: db });
    expect(db.staffingCycleFormBinding.update).toHaveBeenCalledWith({
      where: { id: "new" },
      data: { closedAt: null, expectedUserIds: [] },
    });
  });

  it("refuses a term that already has this slot's form, pointing at reopen", async () => {
    db.staffingCycleFormBinding.findMany.mockResolvedValue([bindingRow({ id: "b", term: T27W })]);
    const out = await openForTerm(args);
    expect(out).toMatchObject({ ok: false, status: 409 });
    expect(db.formVersion.create).not.toHaveBeenCalled();
  });

  it("refuses a term that is over, or one older than the form's current term, before anything changes", async () => {
    db.term.findUnique.mockResolvedValue({ ...T26F, id: "t26x" });
    expect(await openForTerm({ ...args, termId: "t26x" })).toMatchObject({ ok: false, status: 409 });
    db.term.findUnique.mockResolvedValue(T27W);
    const later = { ...T27W, id: "t27s", code: "27S", sortKey: 20272 };
    db.staffingCycleFormBinding.findMany.mockResolvedValue([bindingRow({ id: "s", term: later, published: true })]);
    expect(await openForTerm(args)).toMatchObject({ ok: false, status: 409 });
    expect(m.ensureCycle).not.toHaveBeenCalled();
    expect(db.staffingCycleFormBinding.create).not.toHaveBeenCalled();
    expect(db.staffingCycleFormBinding.update).not.toHaveBeenCalled();
  });

  it("needs a form to start from", async () => {
    db.staffingCycleFormBinding.findMany.mockResolvedValue([]);
    expect(await openForTerm(args)).toMatchObject({ ok: false, error: "Connect a form before opening it." });
    db.formVersion.findFirst.mockResolvedValue(null);
    expect(await openForTerm({ ...args, formId: "empty" })).toMatchObject({ ok: false });
    expect(m.ensureCycle).not.toHaveBeenCalled();
  });

  it("surfaces a publish refusal", async () => {
    m.setFormPublished.mockResolvedValue({ error: "Add at least one question version before publishing.", status: 400 });
    expect(await openForTerm(args)).toMatchObject({ ok: false, status: 400 });
  });
});

describe("closeTermForm", () => {
  const args = { actorId: "core", slot: "intent-to-work", termId: "t26f", now: NOW };

  it("unpublishes keeping the close date, and writes closedAt with the expected roster", async () => {
    expect(await closeTermForm(args)).toEqual({ ok: true });
    expect(m.setFormPublished).toHaveBeenCalledWith("form-1", false, { actor: ACTOR, tx: db });
    expect(db.staffingCycleFormBinding.update).toHaveBeenCalledWith({
      where: { id: "old" },
      data: { closedAt: NOW, expectedUserIds: ["ada"] },
    });
    expect(emitTermFormClosed).toHaveBeenCalledExactlyOnceWith(db, {
      binding: expect.objectContaining({ id: "old", slot: "intent-to-work" }),
      actor: { kind: "member", userId: "core" },
    });
    expect(m.audit).not.toHaveBeenCalled();
  });

  it("emits nothing when the form can't be unpublished", async () => {
    m.setFormPublished.mockResolvedValue({ error: "nope", status: 400 });
    expect(await closeTermForm(args)).toMatchObject({ ok: false, status: 400 });
    expect(emitTermFormClosed).not.toHaveBeenCalled();
    expect(db.staffingCycleFormBinding.update).not.toHaveBeenCalled();
  });

  it("snapshots no roster for level up", async () => {
    db.staffingCycleFormBinding.findMany.mockResolvedValue([bindingRow({ id: "lu", slot: "level-up", term: T26F, published: true })]);
    await closeTermForm({ ...args, slot: "level-up" });
    expect(db.user.findMany).not.toHaveBeenCalled();
    expect(db.staffingCycleFormBinding.update).toHaveBeenCalledWith({
      where: { id: "lu" },
      data: { closedAt: NOW, expectedUserIds: [] },
    });
  });

  it("is Core only", async () => {
    m.canManage.mockResolvedValue(false);
    expect(await closeTermForm(args)).toMatchObject({ ok: false, status: 403 });
    expect(m.setFormPublished).not.toHaveBeenCalled();
  });

  it("won't unpublish a form that a newer term is collecting on", async () => {
    db.staffingCycleFormBinding.findMany.mockResolvedValue([
      bindingRow({ id: "old", term: T26F, versionId: "v1", published: true }),
      bindingRow({ id: "new", term: T27W, versionId: "v2", published: true }),
    ]);
    expect(await closeTermForm(args)).toMatchObject({ ok: false, status: 409 });
    expect(m.setFormPublished).not.toHaveBeenCalled();
  });

  it("404s a term with no form", async () => {
    expect(await closeTermForm({ ...args, termId: "t27w" })).toMatchObject({ ok: false, status: 404 });
  });
});

describe("reopenTermForm", () => {
  const args = { actorId: "core", slot: "intent-to-work", termId: "t26f", now: NOW };

  it("publishes with the new close date and clears closedAt and the snapshot", async () => {
    const closesAt = new Date("2026-12-20T00:00:00Z");
    expect(await reopenTermForm({ ...args, window: { closesAt } })).toMatchObject({ ok: true });
    expect(m.setFormPublished).toHaveBeenCalledWith("form-1", true, { actor: ACTOR, window: { opensAt: null, closesAt }, tx: db });
    expect(db.staffingCycleFormBinding.update).toHaveBeenCalledWith({
      where: { id: "old" },
      data: { closedAt: null, expectedUserIds: [], openedAt: NOW },
    });
    expect(emitTermFormPublished).toHaveBeenCalledExactlyOnceWith(db, {
      binding: expect.objectContaining({ id: "old", slot: "intent-to-work" }),
      actor: { kind: "member", userId: "core" },
      via: "reopen",
    });
    expect(m.audit).not.toHaveBeenCalled();
  });

  it("emits no publish event for a scheduled reopen", async () => {
    await reopenTermForm({ ...args, window: { opensAt: new Date("2027-01-01T00:00:00Z") } });
    expect(emitTermFormPublished).not.toHaveBeenCalled();
  });

  it("clears the close date when none is given", async () => {
    await reopenTermForm(args);
    expect(m.setFormPublished).toHaveBeenCalledWith("form-1", true, { actor: ACTOR, window: { opensAt: null, closesAt: null }, tx: db });
  });

  it("sets close reminders from the dialog toggle", async () => {
    await reopenTermForm({ ...args, window: { remindBeforeClose: false } });
    expect(db.form.update).toHaveBeenCalledWith({ where: { id: "form-1" }, data: { remindBeforeClose: false } });
  });

  it("is Core only", async () => {
    m.canManage.mockResolvedValue(false);
    expect(await reopenTermForm(args)).toMatchObject({ ok: false, status: 403 });
  });
});

describe("changeTermForm", () => {
  const args = { actorId: "core", slot: "intent-to-work", termId: "t26f", formId: "form-2" };

  beforeEach(() => {
    db.staffingCycleFormBinding.findFirst.mockResolvedValue(null);
  });

  it("rebinds the term to a new version of the chosen form and moves the open state across", async () => {
    expect(await changeTermForm(args)).toEqual({ ok: true });
    expect(db.formVersion.create).toHaveBeenCalledWith({
      data: { formId: "form-2", versionNumber: 3, questions: [{ key: "q1" }], intro: "Hi", createdById: "core" },
      select: { id: true, versionNumber: true },
    });
    expect(db.staffingCycleFormBinding.update).toHaveBeenCalledWith({
      where: { id: "old" },
      data: { formId: "form-2", formVersionId: "v3", updatedById: "core" },
    });
    expect(m.setFormPublished).toHaveBeenCalledWith("form-1", false, { actor: ACTOR, tx: db });
    expect(m.setFormPublished).toHaveBeenCalledWith("form-2", true, {
      actor: ACTOR,
      window: { opensAt: null, closesAt: null },
      tx: db,
    });
    expect(emitTermFormBindingChanged).toHaveBeenCalledWith(db, {
      binding: { id: "old", slot: "intent-to-work", cycleId: "cyc-t26f" },
      change: "bound",
      actor: ACTOR,
    });
    expect(db.staffingCycleFormBinding.delete).not.toHaveBeenCalled();
  });

  it("keeps a closed term closed and carries the columns from the form's last use in this slot", async () => {
    db.staffingCycleFormBinding.findMany.mockResolvedValue([bindingRow({ id: "old", term: T26F, published: false })]);
    db.staffingCycleFormBinding.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ columnMapping: { version: 1, entries: [{ key: "q1" }] } });
    await changeTermForm(args);
    expect(m.setFormPublished).not.toHaveBeenCalledWith("form-1", false, expect.anything());
    expect(m.setFormPublished).toHaveBeenCalledWith("form-2", false, expect.objectContaining({ tx: db }));
    expect(db.staffingCycleFormBinding.update.mock.calls[0][0].data.columnMapping).toEqual({
      version: 1,
      entries: [{ key: "q1" }],
    });
  });

  it("refuses the same form, a form with no questions, and a form another term form uses", async () => {
    expect(await changeTermForm({ ...args, formId: "form-1" })).toMatchObject({ ok: false, status: 400 });
    expect(await changeTermForm({ ...args, formId: "" })).toMatchObject({ ok: false, error: "Pick a form." });
    db.formVersion.findFirst.mockResolvedValueOnce(null);
    expect(await changeTermForm(args)).toMatchObject({ ok: false, error: "That form has no questions yet." });
    db.staffingCycleFormBinding.findFirst.mockResolvedValueOnce({ slot: "project-bids" });
    expect(await changeTermForm(args)).toMatchObject({
      ok: false,
      status: 409,
      error: "That form is already used for Project Bids. Pick a different form.",
    });
    expect(db.staffingCycleFormBinding.update).not.toHaveBeenCalled();
  });

  it("asks before taking the form from another feature, then moves it when allowed", async () => {
    m.claimForm.mockResolvedValueOnce({ ok: false, error: "This form is already used by Partner survey.", status: 409, needsMove: true });
    expect(await changeTermForm(args)).toMatchObject({ ok: false, status: 409, needsMove: true });
    expect(db.staffingCycleFormBinding.update).not.toHaveBeenCalled();
    await changeTermForm({ ...args, allowMove: true });
    expect(m.claimForm).toHaveBeenLastCalledWith(expect.objectContaining({ allowMove: true, selfKey: "staffing:cyc-t26f:intent-to-work" }));
  });

  it("is Core only and only changes the collecting term", async () => {
    m.canManage.mockResolvedValue(false);
    expect(await changeTermForm(args)).toMatchObject({ ok: false, status: 403 });
    m.canManage.mockResolvedValue(true);
    db.staffingCycleFormBinding.findMany.mockResolvedValue([
      bindingRow({ id: "old", term: T26F, published: false }),
      bindingRow({ id: "new", term: T27W, published: true, updatedAt: "2026-12-01" }),
    ]);
    expect(await changeTermForm(args)).toMatchObject({ ok: false, status: 409 });
  });
});

describe("setTermFormCloseDate", () => {
  const args = { actorId: "core", slot: "intent-to-work", termId: "t26f", now: NOW };

  it("sets the close date and leaves the form open", async () => {
    const closesAt = new Date("2026-12-19T04:59:00Z");
    expect(await setTermFormCloseDate({ ...args, closesAt })).toEqual({ ok: true });
    expect(m.setFormPublished).toHaveBeenCalledExactlyOnceWith("form-1", true, { actor: ACTOR, window: { closesAt } });
    expect(emitTermFormPublished).not.toHaveBeenCalled();
  });

  it("clears the close date", async () => {
    await setTermFormCloseDate({ ...args, closesAt: null });
    expect(m.setFormPublished).toHaveBeenCalledWith("form-1", true, { actor: ACTOR, window: { closesAt: null } });
  });

  it("refuses a past date and a closed form", async () => {
    expect(await setTermFormCloseDate({ ...args, closesAt: new Date("2026-12-01") })).toMatchObject({
      ok: false,
      error: "Pick a close date in the future.",
    });
    db.staffingCycleFormBinding.findMany.mockResolvedValue([bindingRow({ id: "old", term: T26F, published: false })]);
    expect(await setTermFormCloseDate({ ...args, closesAt: null })).toMatchObject({ ok: false, status: 409 });
    expect(m.setFormPublished).not.toHaveBeenCalled();
  });

  it("is Core only", async () => {
    m.canManage.mockResolvedValue(false);
    expect(await setTermFormCloseDate({ ...args, closesAt: null })).toMatchObject({ ok: false, status: 403 });
  });
});

describe("setTermFormLock", () => {
  const args = { actorId: "core", slot: "intent-to-work", termId: "t26f" };

  beforeEach(() => {
    db.staffingCycleFormBinding.findUnique.mockResolvedValue({ id: "old" });
  });

  it("locks the app for an audience on the term's binding", async () => {
    expect(await setTermFormLock({ ...args, audience: "Group" })).toEqual({ ok: true });
    expect(db.staffingCycleFormBinding.update).toHaveBeenCalledWith({
      where: { id: "old" },
      data: { gateAudience: "Group", gateAudienceGroupId: null, updatedById: "core" },
    });
    expect(emitTermFormBindingChanged).toHaveBeenCalledWith(db, expect.objectContaining({ change: "gate" }));
  });

  it("unlocks with an empty audience", async () => {
    await setTermFormLock({ ...args, audience: "" });
    expect(db.staffingCycleFormBinding.update).toHaveBeenCalledWith({
      where: { id: "old" },
      data: { gateAudience: null, gateAudienceGroupId: null, updatedById: "core" },
    });
  });

  it("rejects an unknown audience and non-Core", async () => {
    expect(await setTermFormLock({ ...args, audience: "Everyone" })).toMatchObject({ ok: false, status: 400 });
    m.canManage.mockResolvedValue(false);
    expect(await setTermFormLock({ ...args, audience: "Group" })).toMatchObject({ ok: false, status: 403 });
    expect(db.staffingCycleFormBinding.update).not.toHaveBeenCalled();
  });
});

describe("undoTermFormOpening", () => {
  const args = { actorId: "core", slot: "intent-to-work", termId: "t26f" };

  it("unpublishes and removes the binding when nobody has responded", async () => {
    db.formSubmission.count.mockResolvedValue(0);
    expect(await undoTermFormOpening(args)).toEqual({ ok: true });
    expect(db.formSubmission.count).toHaveBeenCalledWith({ where: { staffingCycleId: "cyc-t26f", slot: "intent-to-work" } });
    expect(m.setFormPublished).toHaveBeenCalledWith("form-1", false, { actor: ACTOR, tx: db });
    expect(db.staffingCycleFormBinding.delete).toHaveBeenCalledWith({ where: { id: "old" } });
    expect(emitTermFormBindingChanged).toHaveBeenCalledWith(db, {
      binding: { id: "old", slot: "intent-to-work", cycleId: "cyc-t26f" },
      change: "cleared",
      actor: ACTOR,
    });
  });

  it("refuses once anyone has responded", async () => {
    db.formSubmission.count.mockResolvedValue(1);
    expect(await undoTermFormOpening(args)).toMatchObject({ ok: false, status: 409 });
    expect(db.staffingCycleFormBinding.delete).not.toHaveBeenCalled();
    expect(m.setFormPublished).not.toHaveBeenCalled();
  });

  it("is Core only", async () => {
    m.canManage.mockResolvedValue(false);
    expect(await undoTermFormOpening(args)).toMatchObject({ ok: false, status: 403 });
    expect(db.formSubmission.count).not.toHaveBeenCalled();
  });
});

describe("dismissLevelUpRequest", () => {
  it("writes reviewedAt and reviewedById", async () => {
    db.formSubmission.findUnique.mockResolvedValue({ slot: "level-up", reviewedAt: null });
    expect(await dismissLevelUpRequest({ actorId: "core", submissionId: "s1", now: NOW })).toEqual({ ok: true });
    expect(db.formSubmission.update).toHaveBeenCalledWith({
      where: { id: "s1" },
      data: { reviewedAt: NOW, reviewedById: "core" },
    });
  });

  it("keeps the first dismissal", async () => {
    db.formSubmission.findUnique.mockResolvedValue({ slot: "level-up", reviewedAt: new Date("2026-11-01") });
    await dismissLevelUpRequest({ actorId: "core", submissionId: "s1" });
    expect(db.formSubmission.update).not.toHaveBeenCalled();
  });

  it("only applies to level up responses", async () => {
    db.formSubmission.findUnique.mockResolvedValue({ slot: "project-bids", reviewedAt: null });
    expect(await dismissLevelUpRequest({ actorId: "core", submissionId: "s1" })).toMatchObject({ ok: false, status: 404 });
    db.formSubmission.findUnique.mockResolvedValue(null);
    expect(await dismissLevelUpRequest({ actorId: "core", submissionId: "gone" })).toMatchObject({ ok: false, status: 404 });
    expect(db.formSubmission.update).not.toHaveBeenCalled();
  });

  it("is Core only", async () => {
    m.canManage.mockResolvedValue(false);
    expect(await dismissLevelUpRequest({ actorId: "ada", submissionId: "s1" })).toMatchObject({ ok: false, status: 403 });
    expect(db.formSubmission.update).not.toHaveBeenCalled();
  });
});

describe("handleTermFormsAction", () => {
  const post = (fields: Record<string, string>) => {
    const body = new FormData();
    for (const [k, v] of Object.entries(fields)) body.set(k, v);
    return new Request("https://os.example/core/term-forms", { method: "POST", body });
  };

  beforeEach(() => {
    m.requireAuth.mockResolvedValue({ ok: true, user: { sub: "core" } });
    m.getUserRoles.mockResolvedValue({ canViewStaffing: true });
  });

  it("passes the sign-in refusal through", async () => {
    m.requireAuth.mockResolvedValue({ ok: false, response: new Response(null, { status: 401 }) });
    expect((await handleTermFormsAction(post({ intent: "close" }))).status).toBe(401);
  });

  it("403s non-Core", async () => {
    m.getUserRoles.mockResolvedValue({ canViewStaffing: false });
    expect((await handleTermFormsAction(post({ intent: "close" }))).status).toBe(403);
    expect(m.setFormPublished).not.toHaveBeenCalled();
  });

  it("rejects an unknown intent", async () => {
    expect((await handleTermFormsAction(post({ intent: "nope" }))).status).toBe(400);
  });

  it("passes needsMove back so the picker can ask before moving a form", async () => {
    db.staffingCycleFormBinding.findFirst.mockResolvedValue(null);
    m.claimForm.mockResolvedValueOnce({ ok: false, error: "Used by Partner survey.", status: 409, needsMove: true });
    const res = await handleTermFormsAction(post({ intent: "change-form", slot: "intent-to-work", termId: "t26f", formId: "form-2" }));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "Used by Partner survey.", needsMove: true });
  });

  it("sets a close date, rejecting one that isn't a date", async () => {
    const bad = await handleTermFormsAction(post({ intent: "set-close-date", slot: "intent-to-work", termId: "t26f", closesAt: "soon" }));
    expect(bad.status).toBe(400);
    const res = await handleTermFormsAction(
      post({ intent: "set-close-date", slot: "intent-to-work", termId: "t26f", closesAt: "2099-01-20T05:00:00.000Z" }),
    );
    expect(res.status).toBe(200);
    expect(m.setFormPublished).toHaveBeenCalledWith("form-1", true, {
      actor: ACTOR,
      window: { closesAt: new Date("2099-01-20T05:00:00.000Z") },
    });
  });

  it("routes set-lock and undo-open", async () => {
    db.staffingCycleFormBinding.findUnique.mockResolvedValue({ id: "old" });
    const lock = await handleTermFormsAction(post({ intent: "set-lock", slot: "intent-to-work", termId: "t26f", gateAudience: "Mentors" }));
    expect(lock.status).toBe(200);
    expect(db.staffingCycleFormBinding.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ gateAudience: "Mentors" }) }),
    );
    db.formSubmission.count.mockResolvedValue(2);
    const undo = await handleTermFormsAction(post({ intent: "undo-open", slot: "intent-to-work", termId: "t26f" }));
    expect(undo.status).toBe(409);
  });

  it("opens with the dates and reminder toggle from the form", async () => {
    const res = await handleTermFormsAction(
      post({ intent: "open", slot: "intent-to-work", termId: "t27w", closesAt: "2027-01-20T05:00:00.000Z", remindBeforeClose: "1" }),
    );
    expect(res.status).toBe(200);
    expect(m.setFormPublished).toHaveBeenCalledWith("form-1", true, {
      actor: expect.objectContaining({ kind: "member" }),
      window: { opensAt: null, closesAt: new Date("2027-01-20T05:00:00.000Z") },
      tx: db,
    });
    expect(db.form.update).toHaveBeenCalledWith({ where: { id: "form-1" }, data: { remindBeforeClose: true } });
  });

  it("returns an action failure as its status", async () => {
    const res = await handleTermFormsAction(post({ intent: "close", slot: "intent-to-work", termId: "t27w" }));
    expect(res.status).toBe(404);
  });

  it("reminds through the tracker's send path with the binding's form", async () => {
    m.sendFormReminder.mockResolvedValue({ ok: true, sent: 3 });
    const res = await handleTermFormsAction(post({ intent: "remind", slot: "intent-to-work", termId: "t26f", message: "Please fill" }));
    expect(await res.json()).toEqual({ ok: true, sent: 3 });
    expect(m.sendFormReminder).toHaveBeenCalledWith(
      expect.objectContaining({ formId: "form-1", actorId: "core", message: "Please fill" }),
    );
  });

  it("passes a reminder refusal (cooldown) through", async () => {
    m.sendFormReminder.mockResolvedValue({ error: "A reminder went out in the last 24 hours. Try again later.", status: 429 });
    const res = await handleTermFormsAction(post({ intent: "remind", slot: "intent-to-work", termId: "t26f", message: "x" }));
    expect(res.status).toBe(429);
  });

  it("dismisses a level up request", async () => {
    db.formSubmission.findUnique.mockResolvedValue({ slot: "level-up", reviewedAt: null });
    const res = await handleTermFormsAction(post({ intent: "dismiss", submissionId: "s1" }));
    expect(res.status).toBe(200);
    expect(db.formSubmission.update).toHaveBeenCalled();
  });

  describe("reminding one intent group on project bids", () => {
    beforeEach(() => {
      db.staffingCycleFormBinding.findMany.mockResolvedValue([
        bindingRow({ id: "bids", slot: "project-bids", term: T27W, formId: "main", published: true }),
      ]);
      db.intentToWork.findMany.mockResolvedValue([
        { userId: "ada", status: "Returning" },
        { userId: "lin", status: "Unsure" },
      ]);
      m.sendFormReminder.mockResolvedValue({ ok: true, sent: 1 });
    });

    it("narrows recipients on the server to the chosen group", async () => {
      await handleTermFormsAction(post({ intent: "remind", slot: "project-bids", termId: "t27w", message: "Bid", intentGroup: "yes" }));
      const { include, formId } = m.sendFormReminder.mock.calls[0][0];
      expect(formId).toBe("main");
      expect(["ada", "lin", "nobody"].filter(include)).toEqual(["ada"]);
    });

    it("reminds everyone missing for the 'all' group, an unknown group, or another slot", async () => {
      for (const intentGroup of ["all", "bogus"]) {
        await handleTermFormsAction(post({ intent: "remind", slot: "project-bids", termId: "t27w", message: "Bid", intentGroup }));
      }
      expect(m.sendFormReminder.mock.calls.map((c) => c[0].include)).toEqual([undefined, undefined]);
      expect(db.intentToWork.findMany).not.toHaveBeenCalled();
    });
  });

  describe("other bid forms", () => {
    const postForms = (formIds: string[]) => {
      const body = new FormData();
      body.set("intent", "other-bid-forms");
      body.set("termId", "t27w");
      for (const id of formIds) body.append("formId", id);
      return new Request("https://os.example/core/term-forms", { method: "POST", body });
    };

    beforeEach(() => {
      db.staffingCycleFormBinding.findMany.mockResolvedValue([
        bindingRow({ id: "bids", slot: "project-bids", term: T27W, formId: "main", published: true }),
      ]);
      db.form.findMany.mockImplementation(async ({ where }: any) => where.id.in.map((id: string) => ({ id })));
      db.staffingCycleFormBinding.findFirst.mockResolvedValue(null);
    });

    it("saves the listed forms once each", async () => {
      const res = await handleTermFormsAction(postForms(["engs", "engs", "design"]));
      expect(await res.json()).toEqual({ ok: true, otherBidFormIds: ["engs", "design"] });
      expect(db.staffingCycleFormBinding.update).toHaveBeenCalledWith({
        where: { id: "bids" },
        data: { otherBidFormIds: ["engs", "design"] },
      });
    });

    it("clears the list when no form is sent", async () => {
      const res = await handleTermFormsAction(postForms([]));
      expect(res.status).toBe(200);
      expect(db.staffingCycleFormBinding.update).toHaveBeenCalledWith({ where: { id: "bids" }, data: { otherBidFormIds: [] } });
    });

    it("refuses members who can't manage staffing", async () => {
      m.canManage.mockResolvedValue(false);
      expect((await handleTermFormsAction(postForms(["engs"]))).status).toBe(403);
      expect(db.staffingCycleFormBinding.update).not.toHaveBeenCalled();
    });

    it("refuses a term with no bid form, the term's own form, a missing form, or one a term is bound to", async () => {
      db.staffingCycleFormBinding.findMany.mockResolvedValue([]);
      expect((await handleTermFormsAction(postForms(["engs"]))).status).toBe(404);

      db.staffingCycleFormBinding.findMany.mockResolvedValue([
        bindingRow({ id: "bids", slot: "project-bids", term: T27W, formId: "main", published: true }),
      ]);
      expect((await handleTermFormsAction(postForms(["main"]))).status).toBe(400);

      db.form.findMany.mockResolvedValue([]);
      expect((await handleTermFormsAction(postForms(["gone"]))).status).toBe(404);

      db.form.findMany.mockResolvedValue([{ id: "intent" }]);
      db.staffingCycleFormBinding.findFirst.mockResolvedValue({ form: { name: "Intent to Work" } });
      const res = await handleTermFormsAction(postForms(["intent"]));
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe("Intent to Work is already a term form, so its responses count there.");

      expect(db.staffingCycleFormBinding.update).not.toHaveBeenCalled();
    });

    it("caps the list", async () => {
      const ids = Array.from({ length: 11 }, (_, i) => `f${i}`);
      expect((await handleTermFormsAction(postForms(ids))).status).toBe(400);
    });
  });
});
