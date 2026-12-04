import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/announcements.server", () => ({ sendAnnouncement: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { emit, SYSTEM } from "~/lib/events/emit.server";
import { sendAnnouncement } from "~/lib/announcements.server";
import {
  cancelScheduledAnnouncement,
  recordAnnouncementSent,
  scheduleAnnouncement,
  sendAnnouncementNow,
} from "~/lib/announcement-records.server";

const db = prisma as unknown as Record<string, any>;
const request = new Request("https://x.test");
const input = {
  createdByUserId: "u1",
  title: "Hello",
  allMembers: true,
  groupIds: ["g1", "g2"],
  userIds: ["u2"],
  isTodo: true,
};

beforeEach(() => {
  vi.resetAllMocks();
  db.$transaction = vi.fn((fn) => fn(db));
  db.scheduledAnnouncement = {
    create: vi.fn().mockResolvedValue({ id: "sa1" }),
    update: vi.fn().mockResolvedValue({}),
    updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    findUnique: vi.fn().mockResolvedValue({ title: "Retreat", sendAt: new Date("2026-11-01T15:00:00Z") }),
    delete: vi.fn().mockResolvedValue({}),
  };
  vi.mocked(emit).mockResolvedValue(undefined);
  vi.mocked(sendAnnouncement).mockResolvedValue({ ok: true, count: 42 });
});

describe("scheduleAnnouncement", () => {
  it("creates the row and emits announcement.scheduled in one transaction", async () => {
    const sendAt = new Date("2026-12-10T15:00:00Z");
    expect(await scheduleAnnouncement(input, sendAt, { userId: "u1", request })).toEqual({ id: "sa1" });
    expect(db.scheduledAnnouncement.create.mock.calls[0][0].data).toMatchObject({ title: "Hello", sendAt });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "announcement.scheduled",
      entityId: "sa1",
      actor: { kind: "member", userId: "u1" },
      data: { kind: "General", sendAt: sendAt.toISOString(), allMembers: true, groupCount: 2, userCount: 1 },
      request,
      auditMetadata: { title: "Hello", isTodo: true, formId: null },
    });
  });

  it("emits nothing when the create throws", async () => {
    db.scheduledAnnouncement.create.mockRejectedValue(new Error("boom"));
    await expect(scheduleAnnouncement(input, new Date(), { userId: "u1" })).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("cancelScheduledAnnouncement", () => {
  it("cancels a pending row and emits announcement.cancelled with the old time", async () => {
    expect(await cancelScheduledAnnouncement("sa1", { userId: "u1", request })).toBe(true);
    expect(db.scheduledAnnouncement.updateMany).toHaveBeenCalledWith({
      where: { id: "sa1", sentAt: null, canceledAt: null },
      data: { canceledAt: expect.any(Date) },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "announcement.cancelled",
      entityId: "sa1",
      actor: { kind: "member", userId: "u1" },
      data: { sendAt: "2026-11-01T15:00:00.000Z" },
      request,
      auditMetadata: { title: "Retreat" },
    });
  });

  it("emits nothing when the announcement already went out or was canceled", async () => {
    db.scheduledAnnouncement.updateMany.mockResolvedValue({ count: 0 });
    expect(await cancelScheduledAnnouncement("sa1", { userId: "u1" })).toBe(false);
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("sendAnnouncementNow", () => {
  it("records the row as sent, links the fan-out to it, then stores the count and emits announcement.sent", async () => {
    const result = await sendAnnouncementNow(input, { userId: "u1", request });
    expect(result).toEqual({ ok: true, count: 42 });
    const data = db.scheduledAnnouncement.create.mock.calls[0][0].data;
    expect(data.sentAt).toBeInstanceOf(Date);
    expect(data.sendAt).toEqual(data.sentAt);
    expect(sendAnnouncement).toHaveBeenCalledWith(expect.objectContaining({ announcementId: "sa1" }));
    expect(db.scheduledAnnouncement.update).toHaveBeenCalledWith({
      where: { id: "sa1" },
      data: { sentCount: 42, lastError: null },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "announcement.sent",
      entityId: "sa1",
      actor: { kind: "member", userId: "u1" },
      data: { kind: "General", recipients: 42, allMembers: true, groupCount: 2, userCount: 1 },
      request,
      auditMetadata: { title: "Hello", isTodo: true, formId: null },
    });
  });

  it("removes the row and emits nothing when the send is refused", async () => {
    vi.mocked(sendAnnouncement).mockResolvedValue({ ok: false, error: "No recipients resolved", status: 400 });
    expect(await sendAnnouncementNow(input, { userId: "u1" })).toEqual({
      ok: false,
      error: "No recipients resolved",
      status: 400,
    });
    expect(db.scheduledAnnouncement.delete).toHaveBeenCalledWith({ where: { id: "sa1" } });
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("recordAnnouncementSent", () => {
  it("uses the system actor for a scheduled fire", async () => {
    await recordAnnouncementSent("sa1", 7, input, null);
    expect(vi.mocked(emit).mock.calls[0][1]).toMatchObject({ type: "announcement.sent", actor: SYSTEM });
  });

  it("emits nothing when the update throws", async () => {
    db.scheduledAnnouncement.update.mockRejectedValue(new Error("boom"));
    await expect(recordAnnouncementSent("sa1", 7, input, null)).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });
});
