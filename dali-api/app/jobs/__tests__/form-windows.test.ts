import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
  emitMany: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/projects/lib/term-form-events.server", () => ({
  emitTermFormPublished: vi.fn(),
  emitTermFormClosed: vi.fn(),
  emitTermFormBindingChanged: vi.fn(),
}));

vi.mock("~/forms/lib/form-usages.server", () => ({
  formUsages: vi.fn().mockResolvedValue([]),
  schedulesApply: vi.fn().mockReturnValue(true),
}));

import { prisma } from "~/lib/db.server";
import { schedulesApply } from "~/forms/lib/form-usages.server";
import { emit, emitMany } from "~/lib/events/emit.server";
import { emitTermFormClosed, emitTermFormPublished } from "~/projects/lib/term-form-events.server";
import { runFormWindows } from "~/jobs/form-windows.server";

const mockPrisma = prisma as unknown as Record<
  string,
  Record<string, ReturnType<typeof vi.fn>>
> & { $transaction: ReturnType<typeof vi.fn> };

const NOW = new Date("2026-07-15T12:00:00Z");
const LAST = new Date("2026-07-15T11:59:00Z");

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(schedulesApply).mockReturnValue(true);
  mockPrisma.$transaction.mockImplementation(async (fn: (t: unknown) => unknown) => fn(mockPrisma));
  mockPrisma.form.findMany.mockResolvedValue([]);
  mockPrisma.form.update.mockResolvedValue({});
  mockPrisma.form.updateMany.mockResolvedValue({ count: 0 });
  mockPrisma.form.updateManyAndReturn = vi.fn().mockResolvedValue([]);
  (prisma as unknown as { $transaction: ReturnType<typeof vi.fn> }).$transaction.mockImplementation(
    (fn: (tx: unknown) => unknown) => fn(prisma),
  );
  mockPrisma.formVersion.findFirst.mockResolvedValue({ id: "v2" });
  mockPrisma.staffingCycleFormBinding.findMany.mockResolvedValue([]);
  mockPrisma.staffingCycleFormBinding.update.mockResolvedValue({});
  mockPrisma.staffingCycleFormBinding.updateMany.mockResolvedValue({ count: 0 });
  mockPrisma.user.findMany.mockResolvedValue([]);
});

describe("form-windows on managed forms", () => {
  it("leaves a form a feature controls alone, for opens and closes", async () => {
    vi.mocked(schedulesApply).mockReturnValue(false);
    mockPrisma.form.findMany.mockResolvedValue([
      { id: "f1", publicToken: null, _count: { versions: 1 } },
    ]);
    const result = await runFormWindows({ now: NOW, lastSuccessAt: LAST, settings: {} });
    expect(result.items).toBe(0);
    expect(mockPrisma.form.update).not.toHaveBeenCalled();
    expect(mockPrisma.form.updateMany).not.toHaveBeenCalled();
  });
});

describe("form-windows", () => {
  it("publishes forms whose opensAt crossed since the last run, minting a token", async () => {
    mockPrisma.form.findMany.mockResolvedValue([
      { id: "f1", publicToken: null, _count: { versions: 2 } },
      { id: "f2", publicToken: "tok-existing", _count: { versions: 1 } },
    ]);

    const result = await runFormWindows({
      now: NOW,
      lastSuccessAt: LAST,
      settings: {},
    });

    expect(mockPrisma.form.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { published: false, opensAt: { gt: LAST, lte: NOW } },
      }),
    );
    expect(mockPrisma.form.update).toHaveBeenCalledTimes(2);
    const first = mockPrisma.form.update.mock.calls[0][0];
    expect(first.where).toEqual({ id: "f1" });
    expect(first.data.published).toBe(true);
    expect(first.data.publicToken).toMatch(/^[0-9a-f]{48}$/); // freshly minted
    const second = mockPrisma.form.update.mock.calls[1][0];
    expect(second.data.publicToken).toBe("tok-existing"); // link stays stable
    expect(result.items).toBe(2);
    expect(emit).toHaveBeenCalledTimes(2);
    expect(emit).toHaveBeenCalledWith(prisma, {
      type: "form.published",
      entityId: "f1",
      actor: { kind: "system" },
      data: {},
      request: undefined,
    });
  });

  it("skips forms with no versions, names them in the note and a warning, and does not fail the run", async () => {
    mockPrisma.form.findMany.mockResolvedValueOnce([
      { id: "f1", name: "Intake", publicToken: null, _count: { versions: 0 } },
    ]);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    const result = await runFormWindows({
      now: NOW,
      lastSuccessAt: LAST,
      settings: {},
    });

    expect(mockPrisma.form.update).not.toHaveBeenCalled();
    expect(result).toEqual({
      items: 0,
      note: "opened=0 closed=0; not opened, no saved version: Intake",
    });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('form "Intake" (f1)'));
    warn.mockRestore();
  });

  it("selects the form name so a skipped form can be named", async () => {
    await runFormWindows({ now: NOW, lastSuccessAt: LAST, settings: {} });
    expect(mockPrisma.form.findMany.mock.calls[0][0].select).toMatchObject({ name: true });
  });

  it("unpublishes forms whose closesAt crossed", async () => {
    mockPrisma.form.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: "f1" }, { id: "f2" }, { id: "f3" }]);
    mockPrisma.form.updateManyAndReturn.mockResolvedValue([{ id: "f1" }, { id: "f2" }, { id: "f3" }]);

    const result = await runFormWindows({
      now: NOW,
      lastSuccessAt: LAST,
      settings: {},
    });

    expect(mockPrisma.form.updateManyAndReturn).toHaveBeenCalledWith({
      where: { id: { in: ["f1", "f2", "f3"] }, published: true },
      data: { published: false },
      select: { id: true },
    });
    expect(emitMany).toHaveBeenCalledExactlyOnceWith(prisma, [
      { type: "form.unpublished", entityId: "f1", actor: { kind: "system" }, data: {} },
      { type: "form.unpublished", entityId: "f2", actor: { kind: "system" }, data: {} },
      { type: "form.unpublished", entityId: "f3", actor: { kind: "system" }, data: {} },
    ]);
    expect(result.items).toBe(3);
  });

  it("bounds the first run to a 24h lookback instead of all history", async () => {
    await runFormWindows({ now: NOW, lastSuccessAt: null, settings: {} });

    const where = mockPrisma.form.findMany.mock.calls[0][0].where;
    expect(where.opensAt.gt).toEqual(new Date("2026-07-14T12:00:00Z"));
  });

  it("stamps openedAt on the binding collecting the latest version when a form opens", async () => {
    mockPrisma.form.findMany.mockResolvedValueOnce([
      { id: "f1", publicToken: "tok", _count: { versions: 2 } },
    ]);
    mockPrisma.staffingCycleFormBinding.findMany.mockResolvedValue([
      { id: "b-bids", slot: "project-bids", staffingCycleId: "cyc-1" },
    ]);

    await runFormWindows({ now: NOW, lastSuccessAt: LAST, settings: {} });

    expect(mockPrisma.staffingCycleFormBinding.findMany).toHaveBeenCalledWith({
      where: { formId: "f1", openedAt: null, formVersionId: "v2" },
      select: { id: true, slot: true, staffingCycleId: true },
    });
    expect(mockPrisma.staffingCycleFormBinding.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ["b-bids"] } },
      data: { openedAt: NOW },
    });
    expect(emitTermFormPublished).toHaveBeenCalledExactlyOnceWith(mockPrisma, {
      binding: { id: "b-bids", slot: "project-bids", cycleId: "cyc-1" },
      actor: { kind: "system" },
      via: "schedule",
    });
  });

  it("emits no term form event when an opened form has no waiting binding", async () => {
    mockPrisma.form.findMany.mockResolvedValueOnce([{ id: "f1", publicToken: "tok", _count: { versions: 2 } }]);
    await runFormWindows({ now: NOW, lastSuccessAt: LAST, settings: {} });
    expect(mockPrisma.staffingCycleFormBinding.updateMany).not.toHaveBeenCalled();
    expect(emitTermFormPublished).not.toHaveBeenCalled();
  });

  it("emits nothing and writes no binding when the form update throws", async () => {
    mockPrisma.form.findMany.mockResolvedValueOnce([{ id: "f1", publicToken: "tok", _count: { versions: 2 } }]);
    mockPrisma.form.update.mockRejectedValue(new Error("boom"));
    await expect(runFormWindows({ now: NOW, lastSuccessAt: LAST, settings: {} })).rejects.toThrow("boom");
    expect(emitTermFormPublished).not.toHaveBeenCalled();
    expect(mockPrisma.staffingCycleFormBinding.updateMany).not.toHaveBeenCalled();
  });

  it("writes closedAt and the expected roster on a staffing binding when its form closes", async () => {
    mockPrisma.form.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: "f1" }]);
    mockPrisma.form.updateManyAndReturn.mockResolvedValue([{ id: "f1" }]);
    mockPrisma.staffingCycleFormBinding.findMany.mockResolvedValue([
      { id: "b-bids", slot: "project-bids", staffingCycleId: "cyc-1", formId: "f1", formVersionId: "v2" },
    ]);
    mockPrisma.user.findMany.mockResolvedValue([{ id: "ada" }, { id: "grace" }]);

    await runFormWindows({ now: NOW, lastSuccessAt: LAST, settings: {} });

    expect(mockPrisma.staffingCycleFormBinding.update).toHaveBeenCalledWith({
      where: { id: "b-bids" },
      data: { closedAt: NOW, expectedUserIds: ["ada", "grace"] },
    });
    expect(emitTermFormClosed).toHaveBeenCalledExactlyOnceWith(mockPrisma, {
      binding: { id: "b-bids", slot: "project-bids", cycleId: "cyc-1" },
      actor: { kind: "system" },
    });
  });

  it("leaves a binding pinned to an older version alone and snapshots no roster for level up", async () => {
    mockPrisma.form.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: "f1" }]);
    mockPrisma.staffingCycleFormBinding.findMany.mockResolvedValue([
      { id: "b-old", slot: "level-up", staffingCycleId: "cyc-1", formId: "f1", formVersionId: "v1" },
      { id: "b-new", slot: "level-up", staffingCycleId: "cyc-1", formId: "f1", formVersionId: "v2" },
    ]);

    await runFormWindows({ now: NOW, lastSuccessAt: LAST, settings: {} });

    expect(mockPrisma.staffingCycleFormBinding.update).toHaveBeenCalledTimes(1);
    expect(mockPrisma.staffingCycleFormBinding.update).toHaveBeenCalledWith({
      where: { id: "b-new" },
      data: { closedAt: NOW, expectedUserIds: [] },
    });
    expect(mockPrisma.user.findMany).not.toHaveBeenCalled();
    expect(emitTermFormClosed).toHaveBeenCalledExactlyOnceWith(mockPrisma, expect.objectContaining({ binding: expect.objectContaining({ id: "b-new" }) }));
  });

  it("a manual change sticks: nothing is touched when no boundary crossed", async () => {
    await runFormWindows({ now: NOW, lastSuccessAt: LAST, settings: {} });
    expect(mockPrisma.form.update).not.toHaveBeenCalled();
    expect(mockPrisma.staffingCycleFormBinding.update).not.toHaveBeenCalled();
  });
});
