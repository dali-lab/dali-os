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
  addInterviewers,
  addReviewers,
  removeInterviewers,
  removeReviewers,
  updateReviewerDomain,
} from "~/hiring/lib/cycle-roster.server";

const db = prisma as any;
const tx = {
  cycleReviewer: { createManyAndReturn: vi.fn(), findMany: vi.fn(), deleteMany: vi.fn(), update: vi.fn() },
  cycleInterviewer: { createManyAndReturn: vi.fn(), findMany: vi.fn(), deleteMany: vi.fn() },
  applicationReview: { findMany: vi.fn(), deleteMany: vi.fn() },
  interviewAssignment: { deleteMany: vi.fn() },
} as unknown as EventTx & Record<string, Record<string, ReturnType<typeof vi.fn>>>;

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction = vi.fn((fn: (t: unknown) => unknown) => fn(db));
  tx.cycleReviewer.createManyAndReturn.mockResolvedValue([]);
  tx.cycleReviewer.findMany.mockResolvedValue([]);
  tx.cycleInterviewer.findMany.mockResolvedValue([]);
  tx.applicationReview.findMany.mockResolvedValue([]);
});

describe("addReviewers", () => {
  it("emits one event per newly created row on the passed tx, not for skipped duplicates", async () => {
    tx.cycleReviewer.createManyAndReturn.mockResolvedValue([{ id: "r1", userId: "u1", domainId: "d1" }]);
    const rows = await addReviewers(
      { cycleId: "c1", rows: [{ userId: "u1", domainId: "d1" }, { userId: "u2", domainId: "d1" }], source: "pool", actorId: "lead" },
      tx,
    );
    expect(rows).toHaveLength(1);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(emitMany).toHaveBeenCalledExactlyOnceWith(tx, [
      {
        type: "hiring.cycle.reviewer.added",
        entityId: "r1",
        actor: { kind: "member", userId: "lead" },
        data: { cycleId: "c1", userId: "u1", domainId: "d1", source: "pool" },
        request: undefined,
      },
    ]);
  });

  it("does nothing for an empty list and emits as the system without an actor", async () => {
    expect(await addReviewers({ cycleId: "c1", rows: [], source: "pool" }, tx)).toEqual([]);
    expect(tx.cycleReviewer.createManyAndReturn).not.toHaveBeenCalled();
    tx.cycleReviewer.createManyAndReturn.mockResolvedValue([{ id: "r1", userId: "u1", domainId: "d1" }]);
    await addReviewers({ cycleId: "c1", rows: [{ userId: "u1", domainId: "d1" }], source: "defaults" }, tx);
    expect(vi.mocked(emitMany).mock.calls[0]![1][0]).toMatchObject({ actor: { kind: "system" } });
  });

  it("emits in chunks of 200", async () => {
    tx.cycleReviewer.createManyAndReturn.mockResolvedValue(
      Array.from({ length: 250 }, (_, i) => ({ id: `r${i}`, userId: `u${i}`, domainId: "d1" })),
    );
    await addReviewers({ cycleId: "c1", rows: [{ userId: "x", domainId: "d1" }], source: "pool" }, tx);
    expect(vi.mocked(emitMany).mock.calls.map((c) => c[1].length)).toEqual([200, 50]);
  });

  it("opens its own transaction when none is passed and emits nothing if the insert throws", async () => {
    db.cycleReviewer = tx.cycleReviewer;
    tx.cycleReviewer.createManyAndReturn.mockRejectedValue(new Error("boom"));
    await expect(addReviewers({ cycleId: "c1", rows: [{ userId: "u1", domainId: "d1" }], source: "manual" })).rejects.toThrow("boom");
    expect(db.$transaction).toHaveBeenCalledOnce();
    expect(emitMany).not.toHaveBeenCalled();
  });
});

describe("removeReviewers", () => {
  it("deletes the rows, counts the deleted reviews and emits a removal per row", async () => {
    tx.cycleReviewer.findMany.mockResolvedValue([{ id: "r1", userId: "u1", domainId: "d1" }]);
    tx.applicationReview.findMany.mockResolvedValue([{ cycleReviewerId: "r1" }, { cycleReviewerId: "r1" }]);
    await removeReviewers({ cycleId: "c1", where: { id: "r1" }, source: "manual", actorId: "lead", deleteReviews: true }, tx);
    expect(tx.applicationReview.deleteMany).toHaveBeenCalledWith({ where: { cycleReviewerId: { in: ["r1"] } } });
    expect(tx.cycleReviewer.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ["r1"] } } });
    expect(vi.mocked(emitMany).mock.calls[0]![1][0]).toMatchObject({
      type: "hiring.cycle.reviewer.removed",
      data: { cycleId: "c1", userId: "u1", domainId: "d1", deletedReviews: 2, source: "manual" },
    });
  });

  it("leaves reviews alone unless asked and emits nothing when no row matches", async () => {
    expect(await removeReviewers({ cycleId: "c1", where: { id: "gone" }, source: "manual" }, tx)).toEqual([]);
    expect(tx.cycleReviewer.deleteMany).not.toHaveBeenCalled();
    expect(emitMany).not.toHaveBeenCalled();
    tx.cycleReviewer.findMany.mockResolvedValue([{ id: "r1", userId: "u1", domainId: "d1" }]);
    await removeReviewers({ cycleId: "c1", where: {}, source: "defaults" }, tx);
    expect(tx.applicationReview.deleteMany).not.toHaveBeenCalled();
  });
});

describe("updateReviewerDomain", () => {
  it("updates the row and emits hiring.cycle.reviewer.updated", async () => {
    tx.cycleReviewer.update.mockResolvedValue({ id: "r1", userId: "u1", domainId: "d2" });
    db.cycleReviewer = tx.cycleReviewer;
    await updateReviewerDomain({ cycleId: "c1", reviewerId: "r1", domainId: "d2", actorId: "lead" });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "hiring.cycle.reviewer.updated",
      entityId: "r1",
      actor: { kind: "member", userId: "lead" },
      data: { cycleId: "c1", userId: "u1", domainId: "d2" },
      request: undefined,
    });
  });
});

describe("interviewers", () => {
  it("emits the round on add and removes assignments before the rows on remove", async () => {
    tx.cycleInterviewer.createManyAndReturn.mockResolvedValue([
      { id: "i1", userId: "u1", domainId: "d1", interviewRoundId: "iv2" },
    ]);
    await addInterviewers(
      { cycleId: "c1", rows: [{ userId: "u1", domainId: "d1", interviewRoundId: "iv2" }], source: "manual", actorId: "lead" },
      tx,
    );
    expect(vi.mocked(emitMany).mock.calls[0]![1][0]).toMatchObject({
      type: "hiring.cycle.interviewer.added",
      entityId: "i1",
      data: { cycleId: "c1", userId: "u1", domainId: "d1", interviewRoundId: "iv2", source: "manual" },
    });
    tx.cycleInterviewer.findMany.mockResolvedValue([{ id: "i1", userId: "u1", domainId: "d1", interviewRoundId: "iv2" }]);
    await removeInterviewers({ cycleId: "c1", where: { id: "i1" }, source: "manual", actorId: "lead" }, tx);
    expect(tx.interviewAssignment.deleteMany.mock.invocationCallOrder[0]).toBeLessThan(
      tx.cycleInterviewer.deleteMany.mock.invocationCallOrder[0]!,
    );
    expect(vi.mocked(emitMany).mock.calls[1]![1][0]).toMatchObject({ type: "hiring.cycle.interviewer.removed" });
  });
});
