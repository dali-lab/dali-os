import { describe, it, expect, vi } from "vitest";
// form-slots.ts imports the real ~/lib/db.server at module load (for other helpers);
// stub it so importing this pure function doesn't pull in the generated Prisma
// client, which isn't built during the unit-test CI job. pickStaffingBinding
// never touches prisma, so the mock is inert.
vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/projects/lib/term-form-events.server", () => ({
  emitTermFormPublished: vi.fn(),
  emitTermFormClosed: vi.fn(),
  emitTermFormBindingChanged: vi.fn(),
}));
vi.mock("~/forms/lib/form-binding.server", () => ({ withFormLock: vi.fn(async (_id: string, fn: () => unknown) => fn()), claimForm: vi.fn(async () => ({ ok: true, movedFrom: [] })), listBindableForms: vi.fn() }));
import { claimForm, withFormLock, listBindableForms } from "~/forms/lib/form-binding.server";
import {
  pickStaffingBinding,
  boundSlotCycleIds,
  isGateAudience,
  listSelectableForms,
  setSlotBinding,
  setSlotGate,
  setSlotPublished,
  applySlotColumnOp,
} from "~/projects/lib/form-slots";
import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import {
  emitTermFormBindingChanged,
  emitTermFormClosed,
  emitTermFormPublished,
} from "~/projects/lib/term-form-events.server";

const mockPrisma = prisma as unknown as Record<
  string,
  Record<string, ReturnType<typeof vi.fn>>
> & { $transaction: ReturnType<typeof vi.fn> };

const armTx = () => mockPrisma.$transaction.mockImplementation(async (fn: unknown) => (fn as (t: unknown) => unknown)(mockPrisma));

const SEASON_ORDER: Record<string, number> = { W: 1, S: 2, X: 3, F: 4 };
const sortKeyOf = (termId: string) => {
  const [, yy, season] = termId.match(/^t-(\d{2})([WSXF])$/)!;
  return Number(yy) * 10 + SEASON_ORDER[season];
};

// Shape mirrors the subset of StaffingCycleFormBinding that submitMemberForm
// selects on. Dates are explicit so the tie-break order is unambiguous.
function binding(opts: {
  slot: string;
  termId: string;
  updatedAt: string;
  id?: string;
  formVersionId?: string | null;
}) {
  const pinned = opts.formVersionId?.match(/^v-(\d+)$/);
  return {
    id: opts.id ?? `${opts.slot}-${opts.termId}`,
    slot: opts.slot,
    termId: opts.termId,
    updatedAt: new Date(opts.updatedAt),
    formVersionId: opts.formVersionId ?? null,
    formVersion: pinned ? { versionNumber: Number(pinned[1]) } : null,
    staffingCycle: { id: `cyc-${opts.termId}`, termId: opts.termId, term: { sortKey: sortKeyOf(opts.termId) } },
  };
}

describe("pickStaffingBinding", () => {
  it("returns undefined when the form drives no staffing slot", () => {
    const bindings = [
      binding({ slot: "some-other-slot", termId: "t-26S", updatedAt: "2026-01-01" }),
    ];
    expect(pickStaffingBinding(bindings)).toBeUndefined();
  });

  it("picks the form's bound cycle even when it isn't the current term", () => {
    const bindings = [
      binding({ slot: "project-bids", termId: "t-26S", updatedAt: "2026-01-01" }),
    ];
    expect(pickStaffingBinding(bindings)?.termId).toBe("t-26S");
  });

  it("picks the newest term, whatever the input order", () => {
    const bindings = [
      binding({ slot: "intent-to-work", termId: "t-27W", updatedAt: "2026-09-29" }),
      binding({ slot: "intent-to-work", termId: "t-26F", updatedAt: "2026-09-20" }),
    ];
    expect(pickStaffingBinding(bindings)?.termId).toBe("t-27W");
    expect(pickStaffingBinding([...bindings].reverse())?.termId).toBe("t-27W");
  });

  it("keeps the newest term when an older term's link was edited later", () => {
    const bindings = [
      binding({ slot: "level-up", termId: "t-26F", updatedAt: "2026-12-15" }),
      binding({ slot: "level-up", termId: "t-27W", updatedAt: "2026-11-20" }),
    ];
    expect(pickStaffingBinding(bindings)?.termId).toBe("t-27W");
  });

  it("breaks a same-term tie across slots on the most recent edit", () => {
    const bindings = [
      binding({ slot: "project-bids", termId: "t-27W", updatedAt: "2026-11-01" }),
      binding({ slot: "intent-to-work", termId: "t-27W", updatedAt: "2026-11-05" }),
    ];
    expect(pickStaffingBinding(bindings)?.slot).toBe("intent-to-work");
  });

  it("considers intent-to-work bindings too, ignoring unrelated slots", () => {
    const bindings = [
      binding({ slot: "some-other-slot", termId: "t-26S", updatedAt: "2026-05-01" }),
      binding({ slot: "intent-to-work", termId: "t-26W", updatedAt: "2026-01-01" }),
    ];
    expect(pickStaffingBinding(bindings)?.slot).toBe("intent-to-work");
  });
});

describe("setSlotBinding moving between cycles", () => {
  // A form drives one cycle's slot at a time (a fill is addressed by token and
  // carries no cycle), so binding it where another cycle holds it is a move.
  function heldByOtherCycle(overrides: Record<string, unknown> = {}) {
    return {
      id: "b-27w",
      slot: "intent-to-work",
      columnMapping: { version: 1, entries: [] },
      gateAudience: "Members",
      gateAudienceGroupId: null,
      staffingCycle: { name: "27W Staffing" },
      ...overrides,
    };
  }

  it("refuses a trashed or missing form", async () => {
    vi.resetAllMocks();
    armTx();
    mockPrisma.form.findFirst.mockResolvedValue(null);
    expect(await setSlotBinding("cyc-27s", "intent-to-work", "gone", "u-1")).toEqual({
      ok: false,
      error: "That form no longer exists.",
    });
    expect(mockPrisma.form.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "gone", archivedAt: null } }),
    );
  });

  it("refuses a form another feature uses, unless the move is acknowledged", async () => {
    vi.resetAllMocks();
    armTx();
    mockPrisma.form.findFirst
      .mockResolvedValueOnce({ id: "form-1", versions: [{ id: "v-2" }] })
      .mockResolvedValue(null);
    mockPrisma.staffingCycleFormBinding.findFirst.mockResolvedValue(null);
    vi.mocked(claimForm).mockResolvedValue({ ok: false, error: "Used by Partner application", status: 409, needsMove: true });
    expect(await setSlotBinding("cyc-27s", "intent-to-work", "form-1", "u-1")).toEqual({
      ok: false,
      error: "Used by Partner application",
      needsMove: true,
    });
    expect(claimForm).toHaveBeenCalledWith(
      expect.objectContaining({ selfKey: "staffing:cyc-27s:intent-to-work", ignoreKind: "staffing" }),
    );
    expect(withFormLock).toHaveBeenCalledWith(expect.any(String), expect.any(Function));
    expect(mockPrisma.staffingCycleFormBinding.upsert).not.toHaveBeenCalled();
  });

  function armTransaction() {
    mockPrisma.$transaction.mockImplementation(async (fn: unknown) =>
      (fn as (tx: unknown) => Promise<unknown>)(mockPrisma),
    );
  }

  it("refuses the move without an acknowledgement, naming the cycle", async () => {
    vi.resetAllMocks();
    armTx();
    mockPrisma.form.findFirst.mockResolvedValue({ id: "form-1", versions: [{ id: "v-2" }] });
    mockPrisma.staffingCycleFormBinding.findFirst.mockResolvedValue(
      heldByOtherCycle(),
    );

    const result = await setSlotBinding("cyc-27s", "intent-to-work", "form-1", "u-1");

    expect(result).toEqual({
      ok: false,
      error:
        "This form is already used by 27W Staffing. Move it here to use it for this instead, or pick a different form.",
      needsMove: true,
    });
    expect(mockPrisma.staffingCycleFormBinding.upsert).not.toHaveBeenCalled();
    expect(mockPrisma.staffingCycleFormBinding.delete).not.toHaveBeenCalled();
  });

  it("moves the binding on acknowledgement, carrying mapping and app lock", async () => {
    vi.resetAllMocks();
    armTx();
    armTransaction();
    mockPrisma.form.findFirst.mockResolvedValue({ id: "form-1", versions: [{ id: "v-2" }] });
    mockPrisma.staffingCycleFormBinding.findFirst.mockResolvedValue(
      heldByOtherCycle(),
    );
    mockPrisma.staffingCycleFormBinding.delete.mockResolvedValue({});
    mockPrisma.staffingCycleFormBinding.upsert.mockResolvedValue({ id: "b-new" });

    const result = await setSlotBinding(
      "cyc-27s",
      "intent-to-work",
      "form-1",
      "u-1",
      { allowMove: true },
    );

    expect(result).toEqual({ ok: true, movedFrom: "27W Staffing" });
    expect(vi.mocked(emitTermFormBindingChanged).mock.calls.map(([, a]) => [a.binding.id, a.change])).toEqual([
      ["b-27w", "cleared"],
      ["b-new", "bound"],
    ]);
    expect(mockPrisma.staffingCycleFormBinding.delete).toHaveBeenCalledWith({
      where: { id: "b-27w" },
    });
    expect(mockPrisma.staffingCycleFormBinding.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({
          staffingCycleId: "cyc-27s",
          formId: "form-1",
          columnMapping: { version: 1, entries: [] },
          gateAudience: "Members",
        }),
      }),
    );
  });

  it("treats a binding on a DIFFERENT slot as a move too", async () => {
    // pickStaffingBinding arbitrates across all of a form's slot bindings, so
    // one form on 26F Project Bids and 27W Intent to Work is the same
    // ambiguity as one form on two cycles of a single slot.
    vi.resetAllMocks();
    armTx();
    mockPrisma.form.findFirst.mockResolvedValue({ id: "form-1", versions: [{ id: "v-2" }] });
    mockPrisma.staffingCycleFormBinding.findFirst.mockResolvedValue(
      heldByOtherCycle({ slot: "project-bids", staffingCycle: { name: "26F Staffing" } }),
    );

    const result = await setSlotBinding("cyc-27w", "intent-to-work", "form-1", "u-1");

    expect(result).toEqual({
      ok: false,
      error:
        "This form is already used by 26F Staffing (Project Bids). Move it here to use it for this instead, or pick a different form.",
      needsMove: true,
    });
    // The query spans every staffing slot, excluding only this cycle+slot.
    expect(mockPrisma.staffingCycleFormBinding.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          formId: "form-1",
          slot: { in: ["intent-to-work", "project-bids", "level-up"] },
          NOT: { staffingCycleId: "cyc-27w", slot: "intent-to-work" },
        }),
      }),
    );
  });

  it("pins the bound version on create and update", async () => {
    vi.resetAllMocks();
    armTx();
    armTransaction();
    mockPrisma.form.findFirst.mockResolvedValue({ id: "form-1", versions: [{ id: "v-2" }] });
    mockPrisma.staffingCycleFormBinding.findFirst.mockResolvedValue(null);
    mockPrisma.staffingCycleFormBinding.upsert.mockResolvedValue({});

    await setSlotBinding("cyc-27s", "intent-to-work", "form-1", "u-1");

    expect(mockPrisma.staffingCycleFormBinding.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ formVersionId: "v-2" }),
        update: expect.objectContaining({ formVersionId: "v-2" }),
      }),
    );
  });

  it("does not carry a slot-shaped mapping across slots", async () => {
    // A project-bids mapping names project/domain roles that intent-to-work
    // doesn't have, so it would fail validateMapping on arrival.
    vi.resetAllMocks();
    armTx();
    armTransaction();
    mockPrisma.form.findFirst.mockResolvedValue({ id: "form-1", versions: [{ id: "v-2" }] });
    mockPrisma.staffingCycleFormBinding.findFirst.mockResolvedValue(
      heldByOtherCycle({ slot: "project-bids" }),
    );
    mockPrisma.staffingCycleFormBinding.delete.mockResolvedValue({});
    mockPrisma.staffingCycleFormBinding.upsert.mockResolvedValue({});

    await setSlotBinding("cyc-27w", "intent-to-work", "form-1", "u-1", {
      allowMove: true,
    });

    const call = mockPrisma.staffingCycleFormBinding.upsert.mock.calls[0][0] as {
      create: Record<string, unknown>;
    };
    expect(call.create.columnMapping).toBeUndefined();
    expect(call.create.gateAudience).toBeUndefined();
  });

  it("needs no acknowledgement when no other cycle holds the form", async () => {
    vi.resetAllMocks();
    armTx();
    armTransaction();
    mockPrisma.form.findFirst.mockResolvedValue({ id: "form-1", versions: [{ id: "v-2" }] });
    mockPrisma.staffingCycleFormBinding.findFirst.mockResolvedValue(null);
    mockPrisma.staffingCycleFormBinding.upsert.mockResolvedValue({});

    expect(
      await setSlotBinding("cyc-27s", "intent-to-work", "form-1", "u-1"),
    ).toEqual({ ok: true });
    expect(mockPrisma.staffingCycleFormBinding.delete).not.toHaveBeenCalled();
  });
});

describe("listSelectableForms", () => {
  it("is the shared bindable-forms query", () => {
    expect(listSelectableForms).toBe(listBindableForms);
  });
});

describe("boundSlotCycleIds", () => {
  it("returns the newest term's cycle even when an older term's link was edited later", async () => {
    vi.resetAllMocks();
    armTx();
    mockPrisma.staffingCycleFormBinding.findMany.mockResolvedValue([
      { staffingCycleId: "cyc-26F", slot: "intent-to-work", updatedAt: new Date("2026-12-01"), staffingCycle: { term: { sortKey: 264 } } },
      { staffingCycleId: "cyc-27W", slot: "intent-to-work", updatedAt: new Date("2026-10-01"), staffingCycle: { term: { sortKey: 271 } } },
    ]);
    expect(await boundSlotCycleIds("form-1", "intent-to-work")).toEqual(["cyc-27W"]);
  });

  it("is empty when the form's live binding is on another slot or there is none", async () => {
    vi.resetAllMocks();
    armTx();
    mockPrisma.staffingCycleFormBinding.findMany.mockResolvedValue([
      { staffingCycleId: "cyc-27W", slot: "level-up", updatedAt: new Date("2026-10-01"), staffingCycle: { term: { sortKey: 271 } } },
    ]);
    expect(await boundSlotCycleIds("form-1", "project-bids")).toEqual([]);
    mockPrisma.staffingCycleFormBinding.findMany.mockResolvedValue([]);
    expect(await boundSlotCycleIds("form-1", "project-bids")).toEqual([]);
  });
});

describe("isGateAudience", () => {
  it("accepts the gate-audience subset and rejects everything else", () => {
    expect(isGateAudience("Members")).toBe(true);
    expect(isGateAudience("Group")).toBe(true);
    // Excluded from the staffing app-lock even though they're valid signing
    // audiences.
    expect(isGateAudience("Manual")).toBe(false);
    expect(isGateAudience("HiringParticipants")).toBe(false);
    expect(isGateAudience("nonsense")).toBe(false);
  });
});

describe("setSlotGate", () => {
  it("errors when no form is bound to the slot yet", async () => {
    vi.resetAllMocks();
    armTx();
    mockPrisma.staffingCycleFormBinding.findUnique.mockResolvedValue(null);
    const result = await setSlotGate("cyc-1", "intent-to-work", "Members", null, "u-1");
    expect(result.ok).toBe(false);
    expect(mockPrisma.staffingCycleFormBinding.update).not.toHaveBeenCalled();
  });

  it("clears gateAudienceGroupId for a non-Group audience", async () => {
    vi.resetAllMocks();
    armTx();
    mockPrisma.staffingCycleFormBinding.findUnique.mockResolvedValue({ id: "b-1" });
    mockPrisma.staffingCycleFormBinding.update.mockResolvedValue({});
    const result = await setSlotGate("cyc-1", "project-bids", "Members", "grp-1", "u-1");
    expect(result.ok).toBe(true);
    expect(mockPrisma.staffingCycleFormBinding.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          gateAudience: "Members",
          gateAudienceGroupId: null,
        }),
      }),
    );
    expect(emitTermFormBindingChanged).toHaveBeenCalledExactlyOnceWith(mockPrisma, {
      binding: { id: "b-1", slot: "project-bids", cycleId: "cyc-1" },
      change: "gate",
      actor: { kind: "member", userId: "u-1" },
    });
  });

  it("emits nothing when the gate write throws", async () => {
    vi.resetAllMocks();
    armTx();
    mockPrisma.staffingCycleFormBinding.findUnique.mockResolvedValue({ id: "b-1" });
    mockPrisma.staffingCycleFormBinding.update.mockRejectedValue(new Error("boom"));
    await expect(setSlotGate("cyc-1", "project-bids", "Members", null, "u-1")).rejects.toThrow("boom");
    expect(emitTermFormBindingChanged).not.toHaveBeenCalled();
  });

  it("keeps the group id for a Group audience, and null audience turns the lock off", async () => {
    vi.resetAllMocks();
    armTx();
    mockPrisma.staffingCycleFormBinding.findUnique.mockResolvedValue({ id: "b-1" });
    mockPrisma.staffingCycleFormBinding.update.mockResolvedValue({});

    await setSlotGate("cyc-1", "project-bids", "Group", "grp-1", "u-1");
    expect(mockPrisma.staffingCycleFormBinding.update).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          gateAudience: "Group",
          gateAudienceGroupId: "grp-1",
        }),
      }),
    );

    await setSlotGate("cyc-1", "project-bids", null, null, "u-1");
    expect(mockPrisma.staffingCycleFormBinding.update).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          gateAudience: null,
          gateAudienceGroupId: null,
        }),
      }),
    );
  });
});

describe("setSlotBinding", () => {
  it("unbinds the slot when the form id is empty, via clearSlotBinding", async () => {
    vi.resetAllMocks();
    armTx();
    mockPrisma.staffingCycleFormBinding.findMany.mockResolvedValue([{ id: "b-1" }]);
    mockPrisma.staffingCycleFormBinding.deleteMany.mockResolvedValue({ count: 1 });
    const result = await setSlotBinding("cyc-1", "intent-to-work", "", "u-1");
    expect(result.ok).toBe(true);
    expect(mockPrisma.staffingCycleFormBinding.deleteMany).toHaveBeenCalledWith({
      where: { staffingCycleId: "cyc-1", slot: "intent-to-work" },
    });
    expect(emitTermFormBindingChanged).toHaveBeenCalledExactlyOnceWith(mockPrisma, {
      binding: { id: "b-1", slot: "intent-to-work", cycleId: "cyc-1" },
      change: "cleared",
      actor: { kind: "member", userId: "u-1" },
    });
    // No form lookup, and nothing written back to the slot.
    expect(mockPrisma.form.findUnique).not.toHaveBeenCalled();
    expect(mockPrisma.staffingCycleFormBinding.upsert).not.toHaveBeenCalled();
  });

  it("still rejects a form id that doesn't resolve", async () => {
    vi.resetAllMocks();
    armTx();
    mockPrisma.form.findUnique.mockResolvedValue(null);
    const result = await setSlotBinding("cyc-1", "intent-to-work", "form-gone", "u-1");
    expect(result.ok).toBe(false);
    expect(mockPrisma.staffingCycleFormBinding.deleteMany).not.toHaveBeenCalled();
    expect(mockPrisma.staffingCycleFormBinding.upsert).not.toHaveBeenCalled();
  });

  it("binds the slot to a real form", async () => {
    vi.resetAllMocks();
    armTx();
    // The bind runs in a transaction (it may also release another cycle).
    mockPrisma.$transaction.mockImplementation(async (fn: unknown) =>
      (fn as (tx: unknown) => Promise<unknown>)(mockPrisma),
    );
    mockPrisma.form.findFirst.mockResolvedValue({ id: "form-1", versions: [{ id: "v-2" }] });
    mockPrisma.staffingCycleFormBinding.findFirst.mockResolvedValue(null);
    mockPrisma.staffingCycleFormBinding.upsert.mockResolvedValue({});
    const result = await setSlotBinding("cyc-1", "project-bids", "form-1", "u-1");
    expect(result.ok).toBe(true);
    expect(mockPrisma.staffingCycleFormBinding.deleteMany).not.toHaveBeenCalled();
    expect(mockPrisma.staffingCycleFormBinding.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ formId: "form-1", slot: "project-bids" }),
        update: expect.objectContaining({ formId: "form-1" }),
      }),
    );
  });
});

function wireTx() {
  mockPrisma.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(prisma));
  vi.mocked(emit).mockResolvedValue(undefined);
}

describe("setSlotPublished", () => {
  it("refuses when no form is connected to the slot", async () => {
    vi.resetAllMocks();
    wireTx();
    mockPrisma.staffingCycleFormBinding.findUnique.mockResolvedValue(null);

    const result = await setSlotPublished("cyc-1", "intent-to-work", true, "u1");

    expect(result.ok).toBe(false);
    expect(mockPrisma.form.update).not.toHaveBeenCalled();
  });

  it("opens the bound form and keeps its saved schedule", async () => {
    vi.resetAllMocks();
    wireTx();
    mockPrisma.staffingCycleFormBinding.findUnique.mockResolvedValue({ id: "b-1", formId: "form-1" });
    mockPrisma.form.findUnique.mockResolvedValue({
      publicToken: "tok",
      _count: { versions: 2 },
    });

    const result = await setSlotPublished("cyc-1", "intent-to-work", true, "u1");

    expect(result).toEqual({ ok: true });
    expect(mockPrisma.staffingCycleFormBinding.findUnique).toHaveBeenCalledWith({
      where: { staffingCycleId_slot: { staffingCycleId: "cyc-1", slot: "intent-to-work" } },
      select: { id: true, formId: true },
    });
    expect(mockPrisma.form.update).toHaveBeenCalledWith({
      where: { id: "form-1" },
      data: { published: true, publicToken: "tok" },
    });
    expect(emitTermFormPublished).toHaveBeenCalledExactlyOnceWith(mockPrisma, {
      binding: { id: "b-1", slot: "intent-to-work", cycleId: "cyc-1" },
      actor: { kind: "member", userId: "u1" },
      via: "slot",
    });
    expect(emitTermFormClosed).not.toHaveBeenCalled();
  });

  it("passes the acting member to the publish event", async () => {
    vi.resetAllMocks();
    wireTx();
    mockPrisma.staffingCycleFormBinding.findUnique.mockResolvedValue({ id: "b-1", formId: "form-1" });
    mockPrisma.form.findUnique.mockResolvedValue({ published: false, publicToken: "tok", _count: { versions: 2 } });

    await setSlotPublished("cyc-1", "intent-to-work", true, "u1");

    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "form.published",
      entityId: "form-1",
      actor: { kind: "member", userId: "u1" },
      data: {},
      request: undefined,
    });
  });

  it("saves the window it is given", async () => {
    vi.resetAllMocks();
    wireTx();
    mockPrisma.staffingCycleFormBinding.findUnique.mockResolvedValue({ id: "b-1", formId: "form-1" });
    mockPrisma.form.findUnique.mockResolvedValue({ publicToken: "tok", _count: { versions: 2 } });
    const closesAt = new Date("2099-01-01T00:00:00Z");

    await setSlotPublished("cyc-1", "intent-to-work", true, "u1", { closesAt });

    expect(mockPrisma.form.update).toHaveBeenCalledWith({
      where: { id: "form-1" },
      data: { published: true, publicToken: "tok", closesAt },
    });
  });

  it("closes the bound form", async () => {
    vi.resetAllMocks();
    wireTx();
    mockPrisma.staffingCycleFormBinding.findUnique.mockResolvedValue({ id: "b-1", formId: "form-1" });
    mockPrisma.form.findUnique.mockResolvedValue({
      publicToken: "tok",
      _count: { versions: 2 },
    });

    await setSlotPublished("cyc-1", "level-up", false, "u1");

    expect(mockPrisma.form.update).toHaveBeenCalledWith({
      where: { id: "form-1" },
      data: { published: false },
    });
    expect(emitTermFormClosed).toHaveBeenCalledExactlyOnceWith(mockPrisma, {
      binding: { id: "b-1", slot: "level-up", cycleId: "cyc-1" },
      actor: { kind: "member", userId: "u1" },
    });
    expect(emitTermFormPublished).not.toHaveBeenCalled();
  });

  it("passes the publish error through", async () => {
    vi.resetAllMocks();
    wireTx();
    mockPrisma.staffingCycleFormBinding.findUnique.mockResolvedValue({ id: "b-1", formId: "form-1" });
    mockPrisma.form.findUnique.mockResolvedValue({
      publicToken: null,
      _count: { versions: 0 },
    });

    const result = await setSlotPublished("cyc-1", "project-bids", true, "u1");

    expect(result).toEqual({
      ok: false,
      error: "Add at least one question version before publishing.",
    });
  });
});

describe("applySlotColumnOp", () => {
  const QUESTIONS = [
    { key: "back", type: "select", required: false, data: { label: "Coming back?", options: ["Returning"] } },
  ];

  it("refuses a board with no form connected", async () => {
    mockPrisma.staffingCycleFormBinding.update.mockClear();
    mockPrisma.staffingCycleFormBinding.findUnique.mockResolvedValue(null);
    expect(await applySlotColumnOp("c1", "project-bids", { op: "show", id: "builtin:termsInLab" }, "u1")).toEqual({
      ok: false,
      error: "Connect a form before changing columns.",
    });
    expect(mockPrisma.staffingCycleFormBinding.update).not.toHaveBeenCalled();
  });

  it("applies the op against the form's latest questions and saves it", async () => {
    mockPrisma.staffingCycleFormBinding.update.mockClear();
    mockPrisma.staffingCycleFormBinding.findUnique.mockResolvedValue({ id: "b1", formId: "f1", columnMapping: null });
    mockPrisma.formVersion.findFirst.mockResolvedValue({ questions: QUESTIONS });
    expect(await applySlotColumnOp("c1", "intent-to-work", { op: "show", id: "q:back" }, "u1")).toMatchObject({
      ok: true,
      mapping: { version: 1 },
    });
    expect(mockPrisma.formVersion.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { formId: "f1" }, orderBy: { versionNumber: "desc" } }),
    );
    expect(mockPrisma.staffingCycleFormBinding.update).toHaveBeenCalledWith({
      where: { id: "b1" },
      data: {
        columnMapping: {
          version: 1,
          entries: [{ role: "display", label: "Coming back?", source: "question", questionKey: "back", order: 0 }],
        },
        updatedById: "u1",
      },
    });
  });

  it("looks up the term a role names for its label", async () => {
    mockPrisma.staffingCycleFormBinding.update.mockClear();
    mockPrisma.staffingCycleFormBinding.findUnique.mockResolvedValue({
      id: "b1",
      formId: "f1",
      columnMapping: {
        version: 1,
        entries: [{ role: "display", label: "Coming back?", source: "question", questionKey: "back", order: 0 }],
      },
    });
    mockPrisma.formVersion.findFirst.mockResolvedValue({ questions: QUESTIONS });
    mockPrisma.term.findUnique.mockResolvedValue({ id: "t27w", code: "27W" });
    const r = await applySlotColumnOp(
      "c1",
      "intent-to-work",
      { op: "role", id: "q:back", role: "intent-status", termId: "t27w" },
      "u1",
    );
    expect(r).toMatchObject({ ok: true });
    expect(mockPrisma.term.findUnique).toHaveBeenCalledWith({ where: { id: "t27w" }, select: { id: true, code: true } });
    expect(mockPrisma.staffingCycleFormBinding.update.mock.calls[0][0].data.columnMapping.entries[0]).toMatchObject({
      label: "Status — 27W",
      termId: "t27w",
    });
  });

  it("passes back why an op can't apply without saving", async () => {
    mockPrisma.staffingCycleFormBinding.update.mockClear();
    mockPrisma.staffingCycleFormBinding.findUnique.mockResolvedValue({ id: "b1", formId: "f1", columnMapping: null });
    mockPrisma.formVersion.findFirst.mockResolvedValue({ questions: QUESTIONS });
    expect(await applySlotColumnOp("c1", "project-bids", { op: "hide", id: "q:back" }, "u1")).toEqual({
      ok: false,
      error: "Unknown column.",
    });
    expect(mockPrisma.staffingCycleFormBinding.update).not.toHaveBeenCalled();
  });
});
