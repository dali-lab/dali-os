import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
  emitMany: vi.fn().mockResolvedValue(undefined),
}));

import { prisma } from "~/lib/db.server";
import { emit, emitMany } from "~/lib/events/emit.server";
import { closeOpportunityPostsAsSystem, createOpportunityPost } from "../opportunity-writes.server";

const db = prisma as any;

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(db));
  db.opportunityPost = {
    create: vi.fn().mockResolvedValue({ id: "p1" }),
    findMany: vi.fn(),
    updateMany: vi.fn(),
  };
});

describe("createOpportunityPost", () => {
  it("attributes an authorless post to the system", async () => {
    await createOpportunityPost({ kind: "DaliUpdate", authorId: null, body: "x", partnerReferralId: "r1" });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "opportunity.post.created",
      entityId: "p1",
      actor: { kind: "system" },
      data: { kind: "DaliUpdate" },
    });
  });

  it("emits nothing when the create throws, so a duplicate referral leaves no event", async () => {
    db.opportunityPost.create.mockRejectedValue({ code: "P2002" });
    await expect(createOpportunityPost({ kind: "DaliUpdate", authorId: null, body: "x" })).rejects.toEqual({ code: "P2002" });
    expect(emit).not.toHaveBeenCalled();
  });

  it("uses a passed transaction instead of opening one", async () => {
    const tx = { ...db };
    await createOpportunityPost({ kind: "Job", authorId: "u1", body: "x" }, tx);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith(tx, expect.anything());
  });
});

describe("closeOpportunityPostsAsSystem", () => {
  const args = { where: { kind: "ChatAsk" as const, closedAt: null }, data: { closedAt: new Date(0) }, reason: "expired" as const };

  it("closes the selected ids and emits one system event per post", async () => {
    db.opportunityPost.findMany.mockResolvedValue([{ id: "a" }, { id: "b" }]);
    db.opportunityPost.updateMany.mockResolvedValue({ count: 2 });
    expect(await closeOpportunityPostsAsSystem(args)).toBe(2);
    expect(db.opportunityPost.updateMany).toHaveBeenCalledWith({ where: { id: { in: ["a", "b"] }, closedAt: null }, data: args.data });
    expect(emitMany).toHaveBeenCalledExactlyOnceWith(db, [
      { type: "opportunity.post.closed", entityId: "a", actor: { kind: "system" }, data: { reason: "expired" } },
      { type: "opportunity.post.closed", entityId: "b", actor: { kind: "system" }, data: { reason: "expired" } },
    ]);
  });

  it("does nothing when no post matches", async () => {
    db.opportunityPost.findMany.mockResolvedValue([]);
    expect(await closeOpportunityPostsAsSystem(args)).toBe(0);
    expect(db.opportunityPost.updateMany).not.toHaveBeenCalled();
    expect(emitMany).not.toHaveBeenCalled();
  });

  it("splits more than 200 posts across emitMany calls", async () => {
    db.opportunityPost.findMany.mockResolvedValue(Array.from({ length: 450 }, (_, i) => ({ id: `p${i}` })));
    db.opportunityPost.updateMany.mockResolvedValue({ count: 450 });
    await closeOpportunityPostsAsSystem(args);
    expect(vi.mocked(emitMany).mock.calls.map((c) => c[1].length)).toEqual([200, 200, 50]);
  });
});
