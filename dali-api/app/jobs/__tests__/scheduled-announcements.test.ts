import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/log.server", () => ({ logError: vi.fn() }));
vi.mock("~/lib/announcements.server", () => ({ sendAnnouncement: vi.fn() }));
vi.mock("~/lib/announcement-records.server", () => ({ recordAnnouncementSent: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { logError } from "~/lib/log.server";
import { sendAnnouncement } from "~/lib/announcements.server";
import { recordAnnouncementSent } from "~/lib/announcement-records.server";
import { runScheduledAnnouncements } from "~/jobs/scheduled-announcements.server";

const mockPrisma = prisma as unknown as Record<
  string,
  Record<string, ReturnType<typeof vi.fn>>
>;
const mockSend = sendAnnouncement as unknown as ReturnType<typeof vi.fn>;

const NOW = new Date("2026-07-15T12:00:00Z");

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: "sa1",
    createdByUserId: "core-1",
    title: "Lab meeting moved",
    body: null,
    bodyHtml: null,
    link: null,
    kind: "SystemAnnouncement",
    isTodo: true,
    dueAt: null,
    formId: null,
    ccDartmouth: false,
    allMembers: true,
    groupIds: [],
    userIds: [],
    sendAt: new Date(NOW.getTime() - 60_000),
    sentAt: null,
    canceledAt: null,
    ...overrides,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  mockPrisma.scheduledAnnouncement.findMany.mockResolvedValue([row()]);
  mockPrisma.scheduledAnnouncement.updateMany.mockResolvedValue({ count: 1 });
  mockPrisma.scheduledAnnouncement.update.mockResolvedValue({});
  mockSend.mockResolvedValue({ ok: true, count: 12 });
});

describe("runScheduledAnnouncements", () => {
  it("CAS-claims sentAt BEFORE fanning out, then records sentCount", async () => {
    const callOrder: string[] = [];
    mockPrisma.scheduledAnnouncement.updateMany.mockImplementation(() => {
      callOrder.push("claim");
      return Promise.resolve({ count: 1 });
    });
    mockSend.mockImplementation(() => {
      callOrder.push("send");
      return Promise.resolve({ ok: true, count: 12 });
    });

    const result = await runScheduledAnnouncements({ now: NOW, lastSuccessAt: null, settings: {} });

    expect(callOrder).toEqual(["claim", "send"]);
    expect(mockPrisma.scheduledAnnouncement.updateMany).toHaveBeenCalledWith({
      where: { id: "sa1", sentAt: null, canceledAt: null },
      data: { sentAt: NOW },
    });
    expect(recordAnnouncementSent).toHaveBeenCalledExactlyOnceWith(
      "sa1",
      12,
      expect.objectContaining({ createdByUserId: "core-1", title: "Lab meeting moved" }),
      null,
    );
    expect(result.items).toBe(1);
  });

  it("passes the stored rich-text bodyHtml through to the fan-out", async () => {
    mockPrisma.scheduledAnnouncement.findMany.mockResolvedValue([
      row({ body: "Read this (https://x.com)", bodyHtml: '<p>Read <a href="https://x.com">this</a></p>' }),
    ]);
    await runScheduledAnnouncements({ now: NOW, lastSuccessAt: null, settings: {} });
    expect(mockSend).toHaveBeenCalledWith(
      expect.objectContaining({
        body: "Read this (https://x.com)",
        bodyHtml: '<p>Read <a href="https://x.com">this</a></p>',
      }),
    );
  });

  it("replays the stored ccDartmouth flag through the fan-out", async () => {
    mockPrisma.scheduledAnnouncement.findMany.mockResolvedValue([row({ ccDartmouth: true })]);
    await runScheduledAnnouncements({ now: NOW, lastSuccessAt: null, settings: {} });
    expect(mockSend).toHaveBeenCalledWith(expect.objectContaining({ ccDartmouth: true }));
  });

  it("links the fan-out to the row it fires, so its completion can be counted", async () => {
    await runScheduledAnnouncements({ now: NOW, lastSuccessAt: null, settings: {} });
    expect(mockSend).toHaveBeenCalledWith(expect.objectContaining({ announcementId: row().id }));
  });

  it("skips rows lost to a concurrent claim or cancel (no double fan-out)", async () => {
    mockPrisma.scheduledAnnouncement.updateMany.mockResolvedValue({ count: 0 });
    const result = await runScheduledAnnouncements({ now: NOW, lastSuccessAt: null, settings: {} });
    expect(mockSend).not.toHaveBeenCalled();
    expect(result.items).toBe(0);
  });

  it("records lastError (and does not send) when the fire-time validation fails", async () => {
    mockSend.mockResolvedValue({
      ok: false,
      error: "Attach a published form (publish it first).",
      status: 400,
    });
    const result = await runScheduledAnnouncements({ now: NOW, lastSuccessAt: null, settings: {} });
    expect(mockPrisma.scheduledAnnouncement.update).toHaveBeenCalledWith({
      where: { id: "sa1" },
      data: { lastError: "Attach a published form (publish it first)." },
    });
    expect(recordAnnouncementSent).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      items: 0,
      failed: 1,
      errors: ["announcement sa1: Attach a published form (publish it first)."],
    });
  });

  it("records a thrown error on the claimed row", async () => {
    mockSend.mockRejectedValue(new Error("db down"));
    const result = await runScheduledAnnouncements({ now: NOW, lastSuccessAt: null, settings: {} });
    expect(mockPrisma.scheduledAnnouncement.update).toHaveBeenCalledWith({
      where: { id: "sa1" },
      data: { lastError: "db down" },
    });
    expect(result).toMatchObject({ items: 0, failed: 1, errors: ["announcement sa1: db down"] });
  });

  it("counts fired and failed rows separately", async () => {
    mockPrisma.scheduledAnnouncement.findMany.mockResolvedValue([row(), row({ id: "sa2" })]);
    mockSend.mockResolvedValueOnce({ ok: true, count: 3 }).mockRejectedValueOnce(new Error("boom"));
    const result = await runScheduledAnnouncements({ now: NOW, lastSuccessAt: null, settings: {} });
    expect(result).toMatchObject({ items: 1, failed: 1, errors: ["announcement sa2: boom"] });
  });

  it("logs when recording the error itself fails, and keeps going", async () => {
    mockSend.mockRejectedValue(new Error("db down"));
    const writeFailure = new Error("update failed");
    mockPrisma.scheduledAnnouncement.update.mockRejectedValue(writeFailure);
    const result = await runScheduledAnnouncements({ now: NOW, lastSuccessAt: null, settings: {} });
    expect(logError).toHaveBeenCalledWith("jobs.scheduled-announcement.record-error", writeFailure, { id: "sa1" });
    expect(result).toMatchObject({ items: 0, failed: 1 });
  });
});
