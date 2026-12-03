import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: { staffingCycle: { findMany: vi.fn(), findUnique: vi.fn() }, formSubmission: { findFirst: vi.fn() } },
}));
vi.mock("~/lib/roles", () => ({ currentTerm: vi.fn() }));
vi.mock("~/lib/terms", () => ({ resolveTermFilter: vi.fn() }));
vi.mock("../staffing-cycle", () => ({ ensureStaffingCycle: vi.fn() }));
vi.mock("../form-slots", () => ({ applySlotColumnOp: vi.fn() }));
vi.mock("../intent-validation", () => ({ resyncIntentSets: vi.fn() }));
vi.mock("../bid-validation", () => ({ resyncBidSets: vi.fn() }));
vi.mock("~/forms/lib/form-response.server", () => ({ deleteFormResponse: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { currentTerm } from "~/lib/roles";
import { resolveTermFilter } from "~/lib/terms";
import { ensureStaffingCycle } from "../staffing-cycle";
import { applySlotColumnOp } from "../form-slots";
import { resyncIntentSets } from "../intent-validation";
import { resyncBidSets } from "../bid-validation";
import { deleteFormResponse } from "~/forms/lib/form-response.server";
import { deleteBoardResponse, resolveBoardCycles, setBoardColumn } from "../slot-board.server";

const db = prisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;
const req = new Request("http://os.test/core/project-bids");
const terms = [
  { id: "t2", code: "26F", isCurrent: true },
  { id: "t1", code: "26X", isCurrent: false },
];
const filter = (over: Record<string, unknown> = {}) =>
  vi.mocked(resolveTermFilter).mockResolvedValue({
    terms,
    selected: "t2",
    termId: null,
    termIds: null,
    isAll: false,
    isUpcoming: false,
    ...over,
  } as never);

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(currentTerm).mockResolvedValue({ id: "t2", code: "26F" } as never);
});

describe("resolveBoardCycles", () => {
  it("is null when there are no terms at all", async () => {
    filter({ terms: [] });
    vi.mocked(currentTerm).mockResolvedValue(null as never);
    expect(await resolveBoardCycles(req, { create: true })).toBeNull();
  });

  it("reads every cycle for all terms", async () => {
    filter({ isAll: true, selected: "all" });
    db.staffingCycle.findMany.mockResolvedValue([{ id: "c1" }, { id: "c2" }]);
    expect(await resolveBoardCycles(req, { create: true })).toMatchObject({
      cycleIds: ["c1", "c2"],
      singleCycleId: null,
      cycleName: "all terms",
    });
  });

  it("creates the selected term's cycle for the board", async () => {
    filter({ termId: "t1", selected: "t1" });
    vi.mocked(ensureStaffingCycle).mockResolvedValue({ id: "c1", name: "26X staffing" } as never);
    expect(await resolveBoardCycles(req, { create: true })).toMatchObject({
      cycleIds: ["c1"],
      singleCycleId: "c1",
      cycleName: "26X staffing",
    });
    expect(ensureStaffingCycle).toHaveBeenCalledWith("t1", "26X");
  });

  it("never creates a cycle for a read-only caller, and reads nothing when there is none", async () => {
    filter();
    db.staffingCycle.findUnique.mockResolvedValue(null);
    expect(await resolveBoardCycles(req, { create: false })).toMatchObject({
      cycleIds: [],
      singleCycleId: null,
      cycleName: "26F",
    });
    expect(ensureStaffingCycle).not.toHaveBeenCalled();
    expect(db.staffingCycle.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { termId: "t2" } }));
  });
});

const MAPPING = { version: 1 as const, entries: [] };

describe("setBoardColumn", () => {
  const body = (op: unknown) => {
    const f = new FormData();
    f.set("op", JSON.stringify(op));
    return f;
  };

  it("rejects a malformed op", async () => {
    const res = await setBoardColumn(body({ op: "drop", id: "q:a" }), "c1", "project-bids", "u1");
    expect(res.status).toBe(400);
    expect(applySlotColumnOp).not.toHaveBeenCalled();
  });

  it("applies the op to the cycle's binding", async () => {
    vi.mocked(applySlotColumnOp).mockResolvedValue({ ok: true, mapping: MAPPING, questions: [] });
    const res = await setBoardColumn(body({ op: "move", id: "q:a", dir: 1 }), "c1", "level-up", "u1");
    expect(await res.json()).toEqual({ ok: true });
    expect(applySlotColumnOp).toHaveBeenCalledWith("c1", "level-up", { op: "move", id: "q:a", dir: 1 }, "u1");
  });

  it("rebuilds stored intent after a role or status answers change on Intent to Work", async () => {
    vi.mocked(applySlotColumnOp).mockResolvedValue({ ok: true, mapping: MAPPING, questions: [] });
    await setBoardColumn(body({ op: "role", id: "q:a", role: "intent-status", termId: null }), "c1", "intent-to-work", "u1");
    await setBoardColumn(body({ op: "statusMap", id: "q:a", statusMap: {} }), "c1", "intent-to-work", "u1");
    expect(resyncIntentSets).toHaveBeenCalledTimes(2);
    expect(resyncIntentSets).toHaveBeenCalledWith("c1", MAPPING);
  });

  it("doesn't rebuild intent for other changes or other boards", async () => {
    vi.mocked(applySlotColumnOp).mockResolvedValue({ ok: true, mapping: MAPPING, questions: [] });
    await setBoardColumn(body({ op: "rename", id: "q:a", label: "x" }), "c1", "intent-to-work", "u1");
    await setBoardColumn(body({ op: "role", id: "q:a", role: "project", termId: null }), "c1", "project-bids", "u1");
    expect(resyncIntentSets).not.toHaveBeenCalled();
  });

  it("passes back the reason an op can't apply", async () => {
    vi.mocked(applySlotColumnOp).mockResolvedValue({ ok: false, error: "Unknown column." });
    const res = await setBoardColumn(body({ op: "hide", id: "q:gone" }), "c1", "project-bids", "u1");
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Unknown column." });
    expect(resyncBidSets).not.toHaveBeenCalled();
  });

  it("rebuilds stored bids from the saved mapping after any change on Project Bids", async () => {
    const questions = [{ key: "p1", type: "reference", required: true, data: { label: "Pref 1" } }] as never;
    vi.mocked(applySlotColumnOp).mockResolvedValue({ ok: true, mapping: MAPPING, questions });
    await setBoardColumn(body({ op: "show", id: "builtin:hiredRoles" }), "c1", "project-bids", "u1");
    expect(resyncBidSets).toHaveBeenCalledWith("c1", MAPPING, questions);
  });

  it("doesn't rebuild bids for other boards", async () => {
    vi.mocked(applySlotColumnOp).mockResolvedValue({ ok: true, mapping: MAPPING, questions: [] });
    await setBoardColumn(body({ op: "role", id: "q:a", role: "intent-status", termId: null }), "c1", "intent-to-work", "u1");
    expect(resyncBidSets).not.toHaveBeenCalled();
  });
});

describe("deleteBoardResponse", () => {
  const body = (submissionId?: string) => {
    const f = new FormData();
    if (submissionId) f.set("submissionId", submissionId);
    return f;
  };

  it("needs a response id", async () => {
    expect((await deleteBoardResponse(body(), "c1", "intent-to-work", "u1", req)).status).toBe(400);
  });

  it("only deletes a response on this board's term", async () => {
    db.formSubmission.findFirst.mockResolvedValue(null);
    expect((await deleteBoardResponse(body("s1"), "c1", "intent-to-work", "u1", req)).status).toBe(404);
    expect(db.formSubmission.findFirst).toHaveBeenCalledWith({
      where: { id: "s1", staffingCycleId: "c1", slot: "intent-to-work" },
      select: { formId: true },
    });
    expect(deleteFormResponse).not.toHaveBeenCalled();
  });

  it("deletes it with what it fed, as the manager", async () => {
    db.formSubmission.findFirst.mockResolvedValue({ formId: "f1" });
    vi.mocked(deleteFormResponse).mockResolvedValue({ ok: true });
    const res = await deleteBoardResponse(body("s1"), "c1", "project-bids", "u1", req);
    expect(await res.json()).toEqual({ ok: true });
    expect(deleteFormResponse).toHaveBeenCalledWith({ formId: "f1", submissionId: "s1", actorId: "u1", request: req });
  });

  it("passes back a refusal", async () => {
    db.formSubmission.findFirst.mockResolvedValue({ formId: "f1" });
    vi.mocked(deleteFormResponse).mockResolvedValue({ error: "This response can't be deleted.", status: 409 });
    expect((await deleteBoardResponse(body("s1"), "c1", "project-bids", "u1", req)).status).toBe(409);
  });
});
