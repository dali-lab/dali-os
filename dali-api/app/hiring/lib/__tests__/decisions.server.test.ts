import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
  emitMany: vi.fn().mockResolvedValue(undefined),
}));

import { prisma } from "~/lib/db.server";
import { emit, emitMany, type EventTx } from "~/lib/events/emit.server";
import {
  AlreadyFinalizedError,
  createDecision,
  createDraftDecisions,
  finalizeDecision,
} from "~/hiring/lib/decisions.server";

const db = prisma as any;
const tx = {
  decision: { create: vi.fn(), findFirst: vi.fn(), findMany: vi.fn(async () => []) },
  $queryRaw: vi.fn(),
} as unknown as EventTx & { decision: { create: ReturnType<typeof vi.fn>; findFirst: ReturnType<typeof vi.fn> } };

const parent = {
  id: "d-draft",
  domainApplicationId: "da1",
  type: "Accepted",
  stage: "Draft",
  notes: null,
  waitlistRank: null,
  interviewRoundId: null,
} as any;

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction = vi.fn((fn: (t: unknown) => unknown) => fn(db));
  tx.decision.create.mockResolvedValue({ id: "d-new" });
  tx.decision.findFirst.mockResolvedValue(null);
});

describe("finalizeDecision", () => {
  it("creates the Final row and emits hiring.decision.finalized on the passed tx", async () => {
    const res = await finalizeDecision({ decision: parent, cycleId: "c1", actorId: "u1" }, tx);
    expect(res).toEqual({ id: "d-new" });
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(tx.decision.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ stage: "Final", madeById: "u1", parentDecisionId: "d-draft" }),
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(tx, {
      type: "hiring.decision.finalized",
      entityId: "d-new",
      actor: { kind: "member", userId: "u1" },
      data: { cycleId: "c1", domainApplicationId: "da1", decisionType: "Accepted", parentDecisionId: "d-draft" },
      auditMetadata: { decisionId: "d-new" },
      request: undefined,
    });
  });

  it("writes and emits nothing when a Final or Released decision already exists", async () => {
    tx.decision.findFirst.mockResolvedValue({ id: "other" });
    await expect(finalizeDecision({ decision: parent, cycleId: "c1", actorId: "u1" }, tx)).rejects.toBeInstanceOf(
      AlreadyFinalizedError,
    );
    expect(tx.decision.create).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("opens its own transaction when none is passed", async () => {
    db.decision = tx.decision;
    await finalizeDecision({ decision: parent, cycleId: "c1", actorId: "u1" });
    expect(db.$transaction).toHaveBeenCalledOnce();
  });
});

describe("createDecision", () => {
  it("omits a null waitlist rank from the event data", async () => {
    await createDecision(
      {
        cycleId: "c1",
        domainApplicationId: "da1",
        actorId: "u1",
        type: "Rejected",
        stage: "Draft",
        notes: null,
        waitlistRank: null,
        interviewRoundId: null,
      },
      tx,
    );
    expect(emit).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        type: "hiring.decision.created",
        data: expect.objectContaining({ waitlistRank: undefined, stage: "Draft", decisionType: "Rejected" }),
      }),
    );
  });
});

describe("createDraftDecisions", () => {
  it("emits one event per created row in chunks of 200", async () => {
    let n = 0;
    tx.decision.create.mockImplementation(async () => ({ id: `d${n++}` }));
    const rows = Array.from({ length: 450 }, (_, i) => ({
      domainApplicationId: `da${i}`,
      type: "Rejected" as const,
      waitlistRank: null,
      interviewRoundId: null,
    }));
    await createDraftDecisions(tx, { cycleId: "c1", actorId: "u1", rows });
    expect(vi.mocked(emitMany).mock.calls.map((c) => c[1].length)).toEqual([200, 200, 50]);
    expect(vi.mocked(emitMany).mock.calls[0]![1][0]).toMatchObject({
      type: "hiring.decision.created",
      entityId: "d0",
      data: { cycleId: "c1", domainApplicationId: "da0", stage: "Draft" },
    });
  });

  it("emits nothing for an empty board", async () => {
    await createDraftDecisions(tx, { cycleId: "c1", actorId: "u1", rows: [] });
    expect(emitMany).not.toHaveBeenCalled();
  });
});
