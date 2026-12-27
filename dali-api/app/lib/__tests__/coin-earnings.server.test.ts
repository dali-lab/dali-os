import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");

import { mockedPrisma } from "~/test-utils/prisma";
import { awardsFor, claimCoinGrants, grantCoins, runCoinEarnings } from "../coin-earnings.server";
import { EARNING } from "~/components/alumni-game/earning";
import type { EventRow } from "~/lib/events/types";

const db = mockedPrisma();
const now = new Date("2026-12-19T12:00:00Z");

const event = (type: string, over: Partial<EventRow> = {}): EventRow => ({
  id: "e1",
  type,
  entityType: "X",
  entityId: "x1",
  actorId: "actor",
  actorKind: "member" as EventRow["actorKind"],
  data: {},
  occurredAt: now,
  position: 1n,
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  db.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(db));
});

describe("EARNING", () => {
  it("pays more for more effort", () => {
    const coins = EARNING.map((r) => r.coins);
    expect(coins).toEqual([...coins].sort((a, b) => b - a));
    const coinsFor = (reason: string) => EARNING.find((r) => r.reason === reason)!.coins;
    expect(coinsFor("workshop")).toBeGreaterThan(coinsFor("story"));
    expect(coinsFor("story")).toBeGreaterThan(coinsFor("resume_review"));
    expect(coinsFor("resume_review")).toBeGreaterThan(coinsFor("coffee_chat"));
    expect(coinsFor("photo")).toBeLessThan(coinsFor("coffee_chat"));
  });
});

describe("awardsFor", () => {
  it("pays a story's author, not whoever published it", async () => {
    db.blogPost.findUnique.mockResolvedValue({ authorId: "author" } as never);
    expect(await awardsFor(event("blog_post.published"))).toEqual([
      { userId: "author", reason: "story", sourceKey: "story:x1" },
    ]);
  });

  it("pays for a gallery photo unless it was hidden", async () => {
    db.galleryPost.findUnique.mockResolvedValueOnce({ authorId: "a", hiddenAt: null } as never);
    expect(await awardsFor(event("gallery_post.created"))).toEqual([{ userId: "a", reason: "photo", sourceKey: "photo:x1" }]);
    db.galleryPost.findUnique.mockResolvedValueOnce({ authorId: "a", hiddenAt: now } as never);
    expect(await awardsFor(event("gallery_post.created"))).toEqual([]);
  });

  it("pays the person who accepted a resume review or coffee chat, and nothing for a decline", async () => {
    db.coffeeChatInvite.findUnique.mockResolvedValueOnce({ recipientId: "alum", kind: "ResumeReview" } as never);
    expect(await awardsFor(event("community.coffee_chat.responded", { data: { accepted: true } }))).toEqual([
      { userId: "alum", reason: "resume_review", sourceKey: "chat:x1" },
    ]);
    db.coffeeChatInvite.findUnique.mockResolvedValueOnce({ recipientId: "alum", kind: "CoffeeChat" } as never);
    expect((await awardsFor(event("community.coffee_chat.responded", { data: { accepted: true } })))[0].reason).toBe(
      "coffee_chat",
    );
    expect(await awardsFor(event("community.coffee_chat.responded", { data: { accepted: false } }))).toEqual([]);
    expect(db.coffeeChatInvite.findUnique).toHaveBeenCalledTimes(2);
  });

  it("pays a certificate's holder for finishing a workshop", async () => {
    expect(await awardsFor(event("education.certificate.issued", { data: { offeringId: "o", userId: "learner" } }))).toEqual([
      { userId: "learner", reason: "workshop", sourceKey: "certificate:x1" },
    ]);
  });

  it("pays everyone marked present at a workshop session", async () => {
    db.educationAttendance.findMany.mockResolvedValue([
      { application: { applicantUserId: "a" } },
      { application: { applicantUserId: "b" } },
    ] as never);
    expect(await awardsFor(event("education.attendance.updated", { entityId: "s1" }))).toEqual([
      { userId: "a", reason: "workshop_session", sourceKey: "session:s1" },
      { userId: "b", reason: "workshop_session", sourceKey: "session:s1" },
    ]);
    expect(db.educationAttendance.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { sessionId: "s1", status: "Present" } }),
    );
  });

  it("pays each finished journey step once", async () => {
    expect(await awardsFor(event("journey.progress.step_completed", { data: { keys: ["a", "b"] } }))).toEqual([
      { userId: "actor", reason: "journey_step", sourceKey: "journey:x1:a" },
      { userId: "actor", reason: "journey_step", sourceKey: "journey:x1:b" },
    ]);
  });

  it("pays for sharing a job, not for other kinds of posts", async () => {
    db.opportunityPost.findUnique.mockResolvedValue({ authorId: "alum" } as never);
    expect(await awardsFor(event("opportunity.post.created", { data: { kind: "Job" } }))).toEqual([
      { userId: "alum", reason: "job_post", sourceKey: "job:x1" },
    ]);
    expect(await awardsFor(event("opportunity.post.created", { data: { kind: "ChatAsk" } }))).toEqual([]);
  });

  it("ignores other events", async () => {
    expect(await awardsFor(event("gallery_comment.created"))).toEqual([]);
  });
});

describe("grantCoins", () => {
  const award = { userId: "u1", reason: "story" as const, sourceKey: "story:p1" };

  it("pays straight into the avatar and marks the grant claimed", async () => {
    db.coinGrant.findUnique.mockResolvedValue(null);
    db.pixelAvatar.updateMany.mockResolvedValue({ count: 1 } as never);
    expect(await grantCoins(award, now)).toBe(150);
    expect(db.pixelAvatar.updateMany).toHaveBeenCalledWith({ where: { userId: "u1" }, data: { coins: { increment: 150 } } });
    expect(db.coinGrant.create).toHaveBeenCalledWith({
      data: { ...award, amount: 150, term: "27W", createdAt: now, claimedAt: now },
    });
  });

  it("keeps the coins waiting for someone without an avatar yet", async () => {
    db.coinGrant.findUnique.mockResolvedValue(null);
    db.pixelAvatar.updateMany.mockResolvedValue({ count: 0 } as never);
    await grantCoins(award, now);
    expect(db.coinGrant.create).toHaveBeenCalledWith({ data: expect.objectContaining({ claimedAt: null }) });
  });

  it("never pays the same activity twice", async () => {
    db.coinGrant.findUnique.mockResolvedValue({ id: "g1" } as never);
    expect(await grantCoins(award, now)).toBe(0);
    expect(db.pixelAvatar.updateMany).not.toHaveBeenCalled();
    expect(db.coinGrant.create).not.toHaveBeenCalled();
  });

  it("pays each activity once a term, whatever it was for", async () => {
    db.coinGrant.findUnique.mockResolvedValue(null);
    db.coinGrant.findFirst.mockResolvedValue({ id: "g1" } as never);
    expect(await grantCoins({ userId: "u1", reason: "photo", sourceKey: "photo:p4" }, now)).toBe(0);
    expect(db.coinGrant.findFirst).toHaveBeenCalledWith({ where: { userId: "u1", reason: "photo", term: "27W" }, select: { id: true } });
    expect(db.pixelAvatar.updateMany).not.toHaveBeenCalled();
    expect(db.coinGrant.create).not.toHaveBeenCalled();
  });

  it("pays the same activity again in the next term", async () => {
    db.coinGrant.findUnique.mockResolvedValue(null);
    db.coinGrant.findFirst.mockResolvedValue(null);
    db.pixelAvatar.updateMany.mockResolvedValue({ count: 1 } as never);
    const spring = new Date("2027-03-15T12:00:00Z");
    expect(await grantCoins({ userId: "u1", reason: "photo", sourceKey: "photo:p5" }, spring)).toBe(15);
    expect(db.coinGrant.findFirst).toHaveBeenCalledWith({ where: { userId: "u1", reason: "photo", term: "27S" }, select: { id: true } });
    expect(db.coinGrant.create).toHaveBeenCalledWith({ data: expect.objectContaining({ reason: "photo", term: "27S", amount: 15 }) });
  });
});

describe("claimCoinGrants", () => {
  it("adds every waiting grant to the avatar at once", async () => {
    db.coinGrant.findMany.mockResolvedValue([{ id: "g1", amount: 150 }, { id: "g2", amount: 15 }] as never);
    expect(await claimCoinGrants("u1", now)).toBe(165);
    expect(db.coinGrant.updateMany).toHaveBeenCalledWith({ where: { id: { in: ["g1", "g2"] } }, data: { claimedAt: now } });
    expect(db.pixelAvatar.update).toHaveBeenCalledWith({ where: { userId: "u1" }, data: { coins: { increment: 165 } } });
  });

  it("does nothing when nothing is waiting", async () => {
    db.coinGrant.findMany.mockResolvedValue([]);
    expect(await claimCoinGrants("u1", now)).toBe(0);
    expect(db.pixelAvatar.update).not.toHaveBeenCalled();
  });
});

describe("runCoinEarnings", () => {
  const ctx = { now, lastSuccessAt: null, settings: {} } as never;

  it("starts from the newest event on its first run, so past activity isn't paid", async () => {
    db.coinEarningCursor.findUnique.mockResolvedValue(null);
    db.event.findFirst.mockResolvedValue({ position: 42n } as never);
    expect(await runCoinEarnings(ctx)).toEqual(expect.objectContaining({ items: 0 }));
    expect(db.coinEarningCursor.create).toHaveBeenCalledWith({ data: { id: "events", position: 42n } });
    expect(db.event.findMany).not.toHaveBeenCalled();
  });

  it("pays new events in order and moves the cursor past them", async () => {
    db.coinEarningCursor.findUnique.mockResolvedValue({ id: "events", position: 5n } as never);
    db.event.findMany.mockResolvedValue([
      event("education.certificate.issued", { id: "e6", position: 6n, data: { userId: "a" } }),
      event("education.certificate.issued", { id: "e7", position: 7n, entityId: "c2", data: { userId: "b" } }),
    ] as never);
    db.coinGrant.findUnique.mockResolvedValue(null);
    db.pixelAvatar.updateMany.mockResolvedValue({ count: 1 } as never);
    expect(await runCoinEarnings(ctx)).toEqual({ items: 2, failed: 0, errors: [] });
    expect(db.event.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ position: { gt: 5n } }), orderBy: { position: "asc" } }),
    );
    expect(db.coinEarningCursor.update).toHaveBeenCalledWith({ where: { id: "events" }, data: { position: 7n } });
  });

  it("stops at an event it can't pay and tries it again next run", async () => {
    db.coinEarningCursor.findUnique.mockResolvedValue({ id: "events", position: 5n } as never);
    db.event.findMany.mockResolvedValue([
      event("education.certificate.issued", { id: "e6", position: 6n, data: { userId: "a" } }),
      event("blog_post.published", { id: "e7", position: 7n }),
      event("education.certificate.issued", { id: "e8", position: 8n, data: { userId: "c" } }),
    ] as never);
    db.coinGrant.findUnique.mockResolvedValue(null);
    db.pixelAvatar.updateMany.mockResolvedValue({ count: 1 } as never);
    db.blogPost.findUnique.mockRejectedValue(new Error("db down"));
    const result = await runCoinEarnings(ctx);
    expect(result).toEqual({ items: 1, failed: 1, errors: ["event e7: db down"] });
    expect(db.coinEarningCursor.update).toHaveBeenCalledWith({ where: { id: "events" }, data: { position: 6n } });
  });
});
