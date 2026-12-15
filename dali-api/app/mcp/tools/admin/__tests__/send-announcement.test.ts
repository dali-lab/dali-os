import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    form: { findUnique: vi.fn() },
  },
}));
vi.mock("~/lib/roles", () => ({
  isCore: vi.fn(),
}));
vi.mock("~/lib/announcement-records.server", () => ({
  sendAnnouncementNow: vi.fn(),
  scheduleAnnouncement: vi.fn(),
  cancelScheduledAnnouncement: vi.fn(),
}));

import { prisma } from "~/lib/db.server";
import { isCore } from "~/lib/roles";
import { cancelScheduledAnnouncement, scheduleAnnouncement, sendAnnouncementNow } from "~/lib/announcement-records.server";
import { runSendAnnouncement, SEND_ANNOUNCEMENT_TOOL } from "~/mcp/tools/admin/send-announcement";

const mockPrisma = prisma as unknown as {
  form: { findUnique: ReturnType<typeof vi.fn> };
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("send_announcement", () => {
  it("requires the mcp:admin scope", () => {
    expect(SEND_ANNOUNCEMENT_TOOL.requiredScope).toBe("mcp:admin");
  });

  it("throws McpForbiddenError when caller is not Core", async () => {
    vi.mocked(isCore).mockResolvedValue(false);

    await expect(
      runSendAnnouncement("u-nobody", { title: "Hello", allMembers: true }),
    ).rejects.toMatchObject({ name: "McpForbiddenError", status: 403 });
  });

  it("throws McpInvalidError when no audience is provided for immediate send", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    // sendAnnouncement returns an error when no audience resolves
    vi.mocked(sendAnnouncementNow).mockResolvedValue({ ok: false, error: "Pick an audience", status: 400 });

    await expect(
      runSendAnnouncement("u-core", { title: "No audience" }),
    ).rejects.toMatchObject({ name: "McpInvalidError", status: 400 });
  });

  it("throws McpInvalidError when no audience is provided for a scheduled send", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    // sendAt far in the future
    const sendAt = new Date(Date.now() + 60_000).toISOString();

    await expect(
      runSendAnnouncement("u-core", { title: "No audience", sendAt }),
    ).rejects.toMatchObject({ name: "McpInvalidError", status: 400 });
  });

  it("calls sendAnnouncement and returns count on happy path", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    vi.mocked(sendAnnouncementNow).mockResolvedValue({ ok: true, count: 42 });

    const out = await runSendAnnouncement("u-core", {
      title: "Important update",
      body: "Read this!",
      allMembers: true,
    });

    expect(sendAnnouncementNow).toHaveBeenCalledWith(
      expect.objectContaining({
        createdByUserId: "u-core",
        title: "Important update",
        body: "Read this!",
        allMembers: true,
      }),
      { userId: "u-core" },
    );
    expect(out).toEqual({ ok: true, count: 42 });
  });

  it("schedules a future announcement and returns the scheduled id", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    vi.mocked(scheduleAnnouncement).mockResolvedValue({ id: "sa-1" });

    const sendAt = new Date(Date.now() + 3_600_000).toISOString();
    const out = await runSendAnnouncement("u-core", {
      title: "Future announcement",
      groupIds: ["g1"],
      sendAt,
    });

    expect(scheduleAnnouncement).toHaveBeenCalledWith(
      expect.objectContaining({ createdByUserId: "u-core", title: "Future announcement", groupIds: ["g1"] }),
      new Date(sendAt),
      { userId: "u-core" },
    );
    expect(out).toMatchObject({ ok: true, scheduled: true, id: "sa-1" });
    // sendAnnouncement should NOT have been called
    expect(sendAnnouncementNow).not.toHaveBeenCalled();
  });

  it("throws McpNotFoundError when scheduled send references a missing form", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.form.findUnique.mockResolvedValue(null);

    const sendAt = new Date(Date.now() + 3_600_000).toISOString();
    await expect(
      runSendAnnouncement("u-core", {
        title: "Form announcement",
        allMembers: true,
        formId: "form-missing",
        sendAt,
      }),
    ).rejects.toMatchObject({ name: "McpNotFoundError", status: 404 });
  });

  it("throws McpInvalidError when scheduled send references an unpublished form", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.form.findUnique.mockResolvedValue({ published: false });

    const sendAt = new Date(Date.now() + 3_600_000).toISOString();
    await expect(
      runSendAnnouncement("u-core", {
        title: "Form announcement",
        allMembers: true,
        formId: "form-draft",
        sendAt,
      }),
    ).rejects.toMatchObject({ name: "McpInvalidError", status: 400 });
  });

  it("throws McpInvalidError when title is omitted for send action", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    await expect(
      runSendAnnouncement("u-core", { allMembers: true }),
    ).rejects.toMatchObject({ name: "McpInvalidError", status: 400 });
  });

  describe("action: cancel_scheduled", () => {
    it("cancels a pending scheduled announcement and returns ok+canceled", async () => {
      vi.mocked(isCore).mockResolvedValue(true);
      vi.mocked(cancelScheduledAnnouncement).mockResolvedValue(true);

      const out = await runSendAnnouncement("u-core", {
        action: "cancel_scheduled",
        scheduledAnnouncementId: "sa-abc",
      });
      expect(out).toEqual({ ok: true, canceled: true });
      expect(cancelScheduledAnnouncement).toHaveBeenCalledWith("sa-abc", { userId: "u-core" });
    });

    it("throws McpNotFoundError when no matching pending row exists (already sent/canceled)", async () => {
      vi.mocked(isCore).mockResolvedValue(true);
      vi.mocked(cancelScheduledAnnouncement).mockResolvedValue(false);

      await expect(
        runSendAnnouncement("u-core", {
          action: "cancel_scheduled",
          scheduledAnnouncementId: "sa-gone",
        }),
      ).rejects.toMatchObject({ name: "McpNotFoundError", status: 404 });
    });

    it("throws McpInvalidError when scheduledAnnouncementId is omitted", async () => {
      vi.mocked(isCore).mockResolvedValue(true);
      await expect(
        runSendAnnouncement("u-core", { action: "cancel_scheduled" }),
      ).rejects.toMatchObject({ name: "McpInvalidError", status: 400 });
    });

    it("throws McpForbiddenError when caller is not Core", async () => {
      vi.mocked(isCore).mockResolvedValue(false);
      await expect(
        runSendAnnouncement("u-nobody", {
          action: "cancel_scheduled",
          scheduledAnnouncementId: "sa-1",
        }),
      ).rejects.toMatchObject({ name: "McpForbiddenError", status: 403 });
    });
  });
});
