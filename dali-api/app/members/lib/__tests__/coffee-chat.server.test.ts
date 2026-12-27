import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => {
  const prisma = {
    user: { findUnique: vi.fn() },
    coffeeChatInvite: { findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn(), updateMany: vi.fn(), findUnique: vi.fn() },
    notification: { updateMany: vi.fn() },
    $transaction: (fn: (tx: unknown) => unknown) => fn(prisma),
  };
  return { prisma };
});
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("~/lib/roles", () => ({ getUserRoleInstances: vi.fn().mockResolvedValue([{ assignmentType: "Project", label: "Evergreen Developer" }]) }));
vi.mock("~/lib/photo", () => ({ resolvePhotoUrl: vi.fn(async (v: string | null) => v) }));
vi.mock("~/lib/notify.server", () => ({ notify: vi.fn() }));
vi.mock("~/lib/notify-stream.server", () => ({ publishNotificationChange: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { notify } from "~/lib/notify.server";
import { emit } from "~/lib/events/emit.server";
import {
  loadCoffeeChat,
  loadRequestsBetween,
  loadWaitingRequests,
  popupSessionKey,
  respondToCoffeeChat,
  sendCoffeeChatInvite,
} from "../coffee-chat.server";

const db = prisma as unknown as {
  user: { findUnique: ReturnType<typeof vi.fn> };
  coffeeChatInvite: Record<"findFirst" | "findMany" | "create" | "updateMany" | "findUnique", ReturnType<typeof vi.fn>>;
  notification: { updateMany: ReturnType<typeof vi.fn> };
};
const mockNotify = notify as unknown as ReturnType<typeof vi.fn>;

const recipient = (openTo: { coffee?: boolean; resume?: boolean } = {}) => ({
  daliMember: { id: "dm1" },
  openToCoffeeChats: openTo.coffee ?? true,
  openToResumeReviews: openTo.resume ?? false,
});

const senderRow = { firstName: "Grace", lastName: "Hopper", photoUrl: null, classYear: 2024 };
const userLookup = (recipientRow: unknown) => (args: { where: { id: string }; select: Record<string, unknown> }) =>
  Promise.resolve("openToCoffeeChats" in args.select ? recipientRow : senderRow);

beforeEach(() => {
  vi.clearAllMocks();
  db.coffeeChatInvite.findFirst.mockResolvedValue(null);
  db.coffeeChatInvite.create.mockResolvedValue({ id: "inv1" });
});

describe("sendCoffeeChatInvite", () => {
  it("sends a coffee chat to someone open to them", async () => {
    db.user.findUnique.mockImplementation(userLookup(recipient()));
    expect(await sendCoffeeChatInvite("s", "r")).toBeNull();
    expect(db.coffeeChatInvite.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: { senderId: "s", recipientId: "r", kind: "CoffeeChat" } }),
    );
    expect(mockNotify).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "coffee_chat.invite",
        createdByUserId: "s",
        message: expect.objectContaining({
          vars: { personName: "Grace Hopper", itemDetail: "Class of '24, Evergreen Developer" },
        }),
      }),
    );
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "community.coffee_chat.invited",
      entityId: "inv1",
      actor: { kind: "member", userId: "s" },
      data: { kind: "CoffeeChat" },
    });
  });

  it("emits nothing and notifies nobody when the invite write throws", async () => {
    db.user.findUnique.mockResolvedValue(recipient());
    db.coffeeChatInvite.create.mockRejectedValue(new Error("boom"));
    await expect(sendCoffeeChatInvite("s", "r")).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
    expect(mockNotify).not.toHaveBeenCalled();
  });

  it("refuses a coffee chat when the recipient turned them off", async () => {
    db.user.findUnique.mockResolvedValue(recipient({ coffee: false }));
    expect(await sendCoffeeChatInvite("s", "r")).toEqual({ error: "This person isn't taking coffee chat invites." });
    expect(db.coffeeChatInvite.create).not.toHaveBeenCalled();
    expect(mockNotify).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("refuses a resume review unless the recipient opted in", async () => {
    db.user.findUnique.mockResolvedValue(recipient());
    expect(await sendCoffeeChatInvite("s", "r", "ResumeReview")).toEqual({
      error: "This person isn't taking resume review requests.",
    });
    expect(db.coffeeChatInvite.create).not.toHaveBeenCalled();
  });

  it("sends a resume review as its own kind and event", async () => {
    db.user.findUnique.mockImplementation(userLookup(recipient({ resume: true })));
    expect(await sendCoffeeChatInvite("s", "r", "ResumeReview")).toBeNull();
    expect(db.coffeeChatInvite.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { senderId: "s", recipientId: "r", kind: "ResumeReview" } }),
    );
    expect(db.coffeeChatInvite.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: { senderId: "s", recipientId: "r", kind: "ResumeReview" } }),
    );
    expect(mockNotify).toHaveBeenCalledWith(expect.objectContaining({ eventType: "resume_review.invite" }));
  });

  it("does not let a pending coffee chat block a resume review", async () => {
    db.user.findUnique.mockImplementation(userLookup(recipient({ resume: true })));
    db.coffeeChatInvite.findFirst.mockImplementation(({ where }: { where: { kind: string } }) =>
      Promise.resolve(where.kind === "CoffeeChat" ? { status: "Pending", respondedAt: null } : null),
    );
    await sendCoffeeChatInvite("s", "r", "ResumeReview");
    expect(db.coffeeChatInvite.create).toHaveBeenCalled();
  });

  it("refuses someone who isn't a lab member", async () => {
    db.user.findUnique.mockResolvedValue({ ...recipient(), daliMember: null });
    expect(await sendCoffeeChatInvite("s", "r")).toEqual({ error: "This person isn't taking coffee chat invites." });
  });

  it("refuses inviting yourself", async () => {
    expect(await sendCoffeeChatInvite("s", "s")).toEqual({ error: "You can't invite yourself." });
  });
});

describe("respondToCoffeeChat", () => {
  it("emits the recipient's answer for an accept and a decline", async () => {
    db.coffeeChatInvite.updateMany.mockResolvedValue({ count: 1 });
    await respondToCoffeeChat("inv1", "r", false);
    expect(emit).toHaveBeenLastCalledWith(db, {
      type: "community.coffee_chat.responded",
      entityId: "inv1",
      actor: { kind: "member", userId: "r" },
      data: { accepted: false },
    });
  });

  it("emits nothing for an invite that was already answered", async () => {
    db.coffeeChatInvite.updateMany.mockResolvedValue({ count: 0 });
    expect(await respondToCoffeeChat("inv1", "r", true)).toEqual({ error: "This invite was already answered." });
    expect(emit).not.toHaveBeenCalled();
    expect(mockNotify).not.toHaveBeenCalled();
  });

  it("clears either kind of invite from the recipient's feed", async () => {
    db.coffeeChatInvite.updateMany.mockResolvedValue({ count: 1 });
    await respondToCoffeeChat("inv1", "r", false);
    expect(db.notification.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          eventType: { in: expect.arrayContaining(["coffee_chat.invite", "resume_review.invite"]) },
        }),
      }),
    );
  });

  const inviteRow = (kind: "CoffeeChat" | "ResumeReview" = "ResumeReview") => ({
    senderId: "s",
    kind,
    sender: { firstName: "Sam", lastName: "Okafor" },
    recipient: { firstName: "Priya", lastName: "Raman" },
  });

  it("sends one accepted notification to each person, naming the other", async () => {
    db.coffeeChatInvite.updateMany.mockResolvedValue({ count: 1 });
    db.coffeeChatInvite.findUnique.mockResolvedValue(inviteRow());
    await respondToCoffeeChat("inv1", "r", true);
    const calls = mockNotify.mock.calls.map(([arg]) => arg);
    expect(calls.map((c) => [c.eventType, c.recipients[0].userId, c.message.vars.personName, c.message.copyKey])).toEqual([
      ["resume_review.accepted", "r", "Sam Okafor", undefined],
      ["resume_review.accepted", "s", "Priya Raman", undefined],
    ]);
  });

  it("stores no decline reason on an accept", async () => {
    db.coffeeChatInvite.updateMany.mockResolvedValue({ count: 1 });
    db.coffeeChatInvite.findUnique.mockResolvedValue(inviteRow("CoffeeChat"));
    await respondToCoffeeChat("inv1", "r", true, "ignored");
    expect(db.coffeeChatInvite.updateMany.mock.calls[0][0].data).toMatchObject({ status: "Accepted", declineReason: null });
  });

  it("stores the reason on a decline and tells the sender, with the reason", async () => {
    db.coffeeChatInvite.updateMany.mockResolvedValue({ count: 1 });
    db.coffeeChatInvite.findUnique.mockResolvedValue(inviteRow("CoffeeChat"));
    await respondToCoffeeChat("inv1", "r", false, "Traveling until January");
    expect(db.coffeeChatInvite.updateMany.mock.calls[0][0].data).toMatchObject({
      status: "Declined",
      declineReason: "Traveling until January",
    });
    expect(mockNotify).toHaveBeenCalledTimes(1);
    expect(mockNotify).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "coffee_chat.declined",
        recipients: [{ userId: "s" }],
        message: expect.objectContaining({
          vars: { personName: "Priya Raman", itemDetail: "Reason: Traveling until January" },
        }),
      }),
    );
  });

  it("tells the sender when they can ask again if no reason was given", async () => {
    db.coffeeChatInvite.updateMany.mockResolvedValue({ count: 1 });
    db.coffeeChatInvite.findUnique.mockResolvedValue(inviteRow("ResumeReview"));
    await respondToCoffeeChat("inv1", "r", false);
    const call = mockNotify.mock.calls[0][0];
    expect(call.eventType).toBe("resume_review.declined");
    expect(call.message.vars.itemDetail).toMatch(/^Another resume review can be requested on [A-Z][a-z]{2} \d{1,2}\.$/);
    expect(db.coffeeChatInvite.updateMany.mock.calls[0][0].data.declineReason).toBeNull();
  });

  it("notifies nobody when the invite was already answered", async () => {
    db.coffeeChatInvite.updateMany.mockResolvedValue({ count: 0 });
    await respondToCoffeeChat("inv1", "r", false, "late");
    expect(mockNotify).not.toHaveBeenCalled();
  });
});

describe("loadCoffeeChat", () => {
  const row = (status: string) => ({
    id: "inv1",
    kind: "CoffeeChat",
    senderId: "s",
    recipientId: "r",
    status,
    respondedAt: null,
    declineReason: null,
  });

  it("shows the recipient the sender, but not their email until accepted", async () => {
    db.coffeeChatInvite.findUnique.mockResolvedValue(row("Pending"));
    db.user.findUnique.mockResolvedValue(senderRow);
    const page = await loadCoffeeChat("inv1", "r");
    expect(page?.other).toEqual({ id: "s", name: "Grace Hopper", detail: "Class of '24, Evergreen Developer", email: null });
  });

  it("includes the email once accepted", async () => {
    db.coffeeChatInvite.findUnique.mockResolvedValue(row("Accepted"));
    db.user.findUnique.mockResolvedValue({ ...senderRow, daliEmail: "grace@dali.example", dartmouthEmail: null, personalEmail: null });
    expect((await loadCoffeeChat("inv1", "r"))?.other.email).toBe("grace@dali.example");
  });

  it("returns null for someone who is neither person", async () => {
    db.coffeeChatInvite.findUnique.mockResolvedValue(row("Pending"));
    expect(await loadCoffeeChat("inv1", "bystander")).toBeNull();
  });
});

describe("loadRequestsBetween", () => {
  const now = new Date("2026-12-07T12:00:00Z");

  it("reads both directions and lists them newest first", async () => {
    db.coffeeChatInvite.findMany.mockResolvedValue([
      { id: "b", kind: "ResumeReview", senderId: "them", status: "Pending", createdAt: new Date("2026-12-06T00:00:00Z"), respondedAt: null, declineReason: null },
      { id: "a", kind: "CoffeeChat", senderId: "me", status: "Declined", createdAt: new Date("2026-11-30T00:00:00Z"), respondedAt: new Date("2026-12-03T00:00:00Z"), declineReason: "Busy" },
    ]);
    const result = await loadRequestsBetween("me", "them", now);
    expect(db.coffeeChatInvite.findMany.mock.calls[0][0].where).toEqual({
      OR: [
        { senderId: "me", recipientId: "them" },
        { senderId: "them", recipientId: "me" },
      ],
    });
    expect(result.history.map((h) => [h.id, h.direction, h.declineReason])).toEqual([
      ["b", "received", null],
      ["a", "sent", "Busy"],
    ]);
    expect(result.coffeeChat).toEqual({ state: "cooldown", opensAt: "2027-01-02T00:00:00.000Z" });
  });

  it("does not let a request from them block the viewer's own", async () => {
    db.coffeeChatInvite.findMany.mockResolvedValue([
      { id: "b", kind: "CoffeeChat", senderId: "them", status: "Pending", createdAt: new Date("2026-12-06T00:00:00Z"), respondedAt: null, declineReason: null },
    ]);
    const result = await loadRequestsBetween("me", "them", now);
    expect(result.coffeeChat).toEqual({ state: "open" });
    expect(result.resumeReview).toEqual({ state: "open" });
  });

  it("is empty when there are no requests", async () => {
    db.coffeeChatInvite.findMany.mockResolvedValue([]);
    expect((await loadRequestsBetween("me", "them", now)).history).toEqual([]);
  });
});

describe("loadWaitingRequests", () => {
  it("returns pending requests addressed to the viewer with a sender card", async () => {
    db.coffeeChatInvite.findMany.mockResolvedValue([{ id: "i1", kind: "CoffeeChat", senderId: "s" }]);
    db.user.findUnique.mockResolvedValue(senderRow);
    const waiting = await loadWaitingRequests("r");
    expect(db.coffeeChatInvite.findMany.mock.calls[0][0].where).toEqual({ recipientId: "r", status: "Pending" });
    expect(waiting).toEqual([
      {
        id: "i1",
        kind: "CoffeeChat",
        sender: { id: "s", name: "Grace Hopper", firstName: "Grace", photoUrl: null, classYear: 2024, role: "Evergreen Developer" },
      },
    ]);
  });
});

describe("popupSessionKey", () => {
  it("is stable per session, differs between sessions and hides the session id", () => {
    expect(popupSessionKey("abc")).toBe(popupSessionKey("abc"));
    expect(popupSessionKey("abc")).not.toBe(popupSessionKey("abd"));
    expect(popupSessionKey("abc")).not.toContain("abc");
  });
});
