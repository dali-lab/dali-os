import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { deleteMentorshipPairs, reassignMentorshipPair, upsertMentorshipPair } from "../pairs.server";

type Fn = ReturnType<typeof vi.fn>;
const db = prisma as unknown as { $transaction: Fn };
const pairs = (prisma as unknown as {
  mentorshipPair: Record<"findMany" | "findUnique" | "findFirst" | "create" | "update" | "delete" | "deleteMany", Fn>;
}).mentorshipPair;

const request = new Request("http://localhost/x");
const base = { menteeUserId: "m1", mentorUserId: "k1", projectId: "p1", termId: "t1", domainId: "d1", actorId: "u1", request };
const actor = { kind: "member", userId: "u1" };

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(prisma));
});

describe("upsertMentorshipPair", () => {
  it("creates a manual pair and emits mentorship.pair.created", async () => {
    pairs.findMany.mockResolvedValue([]);
    pairs.create.mockResolvedValue({ id: "x1" });
    expect(await upsertMentorshipPair(base)).toEqual({ id: "x1", created: true });
    expect(pairs.create.mock.calls[0]![0].data).toMatchObject({ manual: true, mentorUserId: "k1" });
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "mentorship.pair.created",
      entityId: "x1",
      actor,
      data: { menteeUserId: "m1", mentorUserId: "k1", projectId: "p1", termId: "t1", domainId: "d1" },
      request,
    });
  });

  it("reassigns the first row, collapses extras and emits mentorship.pair.updated", async () => {
    pairs.findMany.mockResolvedValue([
      { id: "a", mentorUserId: "old" },
      { id: "b", mentorUserId: "o2" },
      { id: "c", mentorUserId: "o3" },
    ]);
    pairs.update.mockResolvedValue({ id: "a" });
    expect(await upsertMentorshipPair(base)).toEqual({ id: "a", created: false });
    expect(pairs.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ["b", "c"] } } });
    expect(pairs.update).toHaveBeenCalledWith({ where: { id: "a" }, data: { mentorUserId: "k1", manual: true }, select: { id: true } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "mentorship.pair.updated",
      entityId: "a",
      actor,
      data: {
        menteeUserId: "m1", fromMentorUserId: "old", toMentorUserId: "k1",
        projectId: "p1", termId: "t1", domainId: "d1", collapsedExtras: 2,
      },
      request,
    });
  });

  it("emits nothing when the write throws", async () => {
    pairs.findMany.mockResolvedValue([]);
    pairs.create.mockRejectedValueOnce(new Error("db"));
    await expect(upsertMentorshipPair(base)).rejects.toThrow("db");
    expect(emit).not.toHaveBeenCalled();
  });

  it("uses a passed tx instead of opening a transaction", async () => {
    pairs.findMany.mockResolvedValue([]);
    const tx = { mentorshipPair: { create: vi.fn().mockResolvedValue({ id: "t1" }) } };
    await upsertMentorshipPair(base, tx as never);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith(tx, expect.objectContaining({ type: "mentorship.pair.created", entityId: "t1" }));
  });
});

describe("reassignMentorshipPair", () => {
  const row = { menteeUserId: "m1", mentorUserId: "old", projectId: "p1", termId: "t1", domainId: "d1" };

  it("returns null for an unknown pair", async () => {
    pairs.findUnique.mockResolvedValue(null);
    expect(await reassignMentorshipPair({ id: "a", mentorUserId: "k1", actorId: "u1" })).toBeNull();
    expect(emit).not.toHaveBeenCalled();
  });

  it("merges into an existing identical pair", async () => {
    pairs.findUnique.mockResolvedValue(row);
    pairs.findFirst.mockResolvedValue({ id: "other" });
    expect(await reassignMentorshipPair({ id: "a", mentorUserId: "k1", actorId: "u1", request })).toEqual({ id: "other", merged: true });
    expect(pairs.delete).toHaveBeenCalledWith({ where: { id: "a" } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "mentorship.pair.updated",
      entityId: "other",
      actor,
      data: { menteeUserId: "m1", fromMentorUserId: "old", toMentorUserId: "k1", mergedFromPairId: "a" },
      request,
    });
  });

  it("updates in place, marks the pair manual and emits the move", async () => {
    pairs.findUnique.mockResolvedValue(row);
    pairs.findFirst.mockResolvedValue(null);
    pairs.update.mockResolvedValue({ id: "a" });
    expect(await reassignMentorshipPair({ id: "a", mentorUserId: "k1", actorId: "u1" })).toEqual({ id: "a", merged: false });
    expect(pairs.update).toHaveBeenCalledWith({ where: { id: "a" }, data: { mentorUserId: "k1", manual: true }, select: { id: true } });
    expect(pairs.delete).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, expect.objectContaining({
      type: "mentorship.pair.updated",
      entityId: "a",
      data: { menteeUserId: "m1", fromMentorUserId: "old", toMentorUserId: "k1" },
    }));
  });

  it("emits nothing when the update throws", async () => {
    pairs.findUnique.mockResolvedValue(row);
    pairs.findFirst.mockResolvedValue(null);
    pairs.update.mockRejectedValueOnce(new Error("db"));
    await expect(reassignMentorshipPair({ id: "a", mentorUserId: "k1", actorId: "u1" })).rejects.toThrow("db");
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("deleteMentorshipPairs", () => {
  it("returns the count and emits mentorship.pair.deleted with the ids", async () => {
    pairs.deleteMany.mockResolvedValue({ count: 2 });
    expect(await deleteMentorshipPairs({ ids: ["a", "b"], actorId: "u1", request })).toEqual({ deleted: 2 });
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "mentorship.pair.deleted",
      entityId: "a",
      actor,
      data: { ids: ["a", "b"], deleted: 2 },
      request,
    });
  });

  it("emits nothing when no pair was deleted", async () => {
    pairs.deleteMany.mockResolvedValue({ count: 0 });
    expect(await deleteMentorshipPairs({ ids: ["a"], actorId: "u1" })).toEqual({ deleted: 0 });
    expect(emit).not.toHaveBeenCalled();
  });
});
