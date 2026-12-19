import { describe, it, expect, beforeEach, vi } from "vitest";

const { memberClass } = vi.hoisted(() => {
  class MemberClassError extends Error {}
  return {
    memberClass: {
      MemberClassError,
      keepClassVersion: vi.fn(),
      loadPendingChanges: vi.fn(),
      optOutOfClassTerm: vi.fn(),
      refreshClass: vi.fn(),
    },
  };
});

vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
  isLabMemberSession: vi.fn(),
  forbidden: vi.fn(() => new Response(JSON.stringify({ error: "Forbidden" }), { status: 403 })),
}));
vi.mock("~/lib/db.server");
vi.mock("~/lib/notify-stream.server", () => ({ publishNotificationChange: vi.fn() }));
vi.mock("~/lib/member-class.server", () => memberClass);

import { isLabMemberSession, requireAuth } from "~/lib/auth";
import { prisma } from "~/lib/db.server";
import { publishNotificationChange } from "~/lib/notify-stream.server";
import { action } from "~/routes/api.notifications.$id.class-action";

const db = prisma as any;
const post = (act: string) =>
  action({
    request: new Request("http://localhost/api/notifications/n1/class-action", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: act }),
    }),
    params: { id: "n1" },
  } as any);

const changeNotif = { id: "n1", recipientUserId: "u1", eventType: "class.schedule_changed", memberClassId: "c1", termId: null };
const reminderNotif = { id: "n1", recipientUserId: "u1", eventType: "class.add_reminder", memberClassId: null, termId: "t1" };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1", email: "u@x.com", type: "user" } } as any);
  vi.mocked(isLabMemberSession).mockResolvedValue(true);
  db.notification = { findUnique: vi.fn().mockResolvedValue(changeNotif), update: vi.fn() };
  db.memberClass = {
    findFirst: vi
      .fn()
      .mockResolvedValueOnce({ id: "c1", termId: "t1", offeringCrn: "1", meetings: [], keptOfferingFingerprint: null })
      .mockResolvedValue({ meetings: [{ location: "Kemeny 105" }, { location: "Kemeny 105" }] }),
  };
  memberClass.loadPendingChanges.mockResolvedValue(
    new Map([["c1", { pendingChange: { kinds: ["room"], summary: "s", offeringFingerprint: "f" }, kept: false }]]),
  );
});

describe("POST /api/notifications/:id/class-action", () => {
  it("answers 404 for an unknown notification and 403 for someone else's", async () => {
    db.notification.findUnique.mockResolvedValue(null);
    expect((await post("update")).status).toBe(404);
    db.notification.findUnique.mockResolvedValue({ ...changeNotif, recipientUserId: "other" });
    expect((await post("update")).status).toBe(403);
    expect(memberClass.refreshClass).not.toHaveBeenCalled();
  });

  it("refuses an account that isn't a lab member", async () => {
    vi.mocked(isLabMemberSession).mockResolvedValue(false);
    expect((await post("update")).status).toBe(403);
    expect(db.notification.findUnique).not.toHaveBeenCalled();
  });

  it("rejects a signed-out caller and an unknown action", async () => {
    vi.mocked(requireAuth).mockResolvedValue({ ok: false, response: new Response("no", { status: 401 }) } as any);
    expect((await post("update")).status).toBe(401);
    vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as any);
    expect((await post("explode")).status).toBe(400);
  });

  it("updates the class, says where every meeting is now, and marks the card read", async () => {
    const res = await post("update");
    expect(memberClass.refreshClass).toHaveBeenCalledWith("u1", "c1");
    expect(await res.json()).toEqual({ ok: true, summary: "Updated. Every meeting is now in Kemeny 105." });
    expect(db.notification.update).toHaveBeenCalledWith({ where: { id: "n1" }, data: { readAt: expect.any(Date) } });
    expect(publishNotificationChange).toHaveBeenCalledWith(["u1"]);
  });

  it("keeps the member's version", async () => {
    const res = await post("keep");
    expect(memberClass.keepClassVersion).toHaveBeenCalledWith("u1", "c1");
    expect(memberClass.refreshClass).not.toHaveBeenCalled();
    expect((await res.json()).ok).toBe(true);
    expect(db.notification.update).toHaveBeenCalled();
  });

  it("records not taking classes from a reminder", async () => {
    db.notification.findUnique.mockResolvedValue(reminderNotif);
    memberClass.optOutOfClassTerm.mockResolvedValue({ code: "27W" });
    const res = await post("not-taking");
    expect(memberClass.optOutOfClassTerm).toHaveBeenCalledWith("u1", "t1", true);
    expect(await res.json()).toEqual({ ok: true, summary: "Got it. We won't remind you to add 27W classes." });
    expect(db.notification.update).toHaveBeenCalled();
  });

  it("refuses an action that does not fit the notification type", async () => {
    expect((await post("not-taking")).status).toBe(400);
    db.notification.findUnique.mockResolvedValue(reminderNotif);
    expect((await post("update")).status).toBe(400);
    expect((await post("keep")).status).toBe(400);
    db.notification.findUnique.mockResolvedValue({ ...changeNotif, memberClassId: null });
    expect((await post("update")).status).toBe(400);
    db.notification.findUnique.mockResolvedValue({ ...reminderNotif, termId: null });
    expect((await post("not-taking")).status).toBe(400);
    expect(db.notification.update).not.toHaveBeenCalled();
  });

  it("answers 400 and leaves the card unread when the class is gone or the change was rejected", async () => {
    db.memberClass.findFirst.mockReset().mockResolvedValue(null);
    expect((await post("keep")).status).toBe(400);

    db.memberClass.findFirst.mockResolvedValue({ id: "c1", termId: "t1", offeringCrn: "1", meetings: [], keptOfferingFingerprint: null });
    memberClass.keepClassVersion.mockRejectedValue(new memberClass.MemberClassError("This class already matches the timetable."));
    const res = await post("keep");
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "This class already matches the timetable." });
    expect(db.notification.update).not.toHaveBeenCalled();
  });
});
