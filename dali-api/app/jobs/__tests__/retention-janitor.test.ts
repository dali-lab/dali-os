import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/calendar/lib/meeting-recording.server", () => ({
  purgeExpiredRecordings: vi.fn().mockResolvedValue({ count: 0, capped: false }),
}));

vi.mock("~/lib/gmail-integration.server", () => ({ encryptStoredSenderTokens: vi.fn().mockResolvedValue(0) }));

import { prisma } from "~/lib/db.server";
import { purgeExpiredRecordings } from "~/calendar/lib/meeting-recording.server";
import { runRetentionJanitor } from "~/jobs/retention-janitor.server";
import { encryptStoredSenderTokens } from "~/lib/gmail-integration.server";
import { jobByName } from "~/jobs/registry";

const mockPrisma = prisma as unknown as Record<
  string,
  Record<string, ReturnType<typeof vi.fn>>
>;

beforeEach(() => {
  vi.clearAllMocks();
  mockPrisma.notification.deleteMany.mockResolvedValue({ count: 3 });
  mockPrisma.taskReminder.deleteMany.mockResolvedValue({ count: 2 });
  mockPrisma.meetingReminderLog.deleteMany.mockResolvedValue({ count: 1 });
  mockPrisma.jobRun.deleteMany.mockResolvedValue({ count: 0 });
  vi.mocked(purgeExpiredRecordings).mockResolvedValue({ count: 0, capped: false });
});

describe("retention-janitor", () => {
  it("deletes only read notifications older than the cutoff", async () => {
    const now = new Date("2026-07-15T12:00:00Z");

    const result = await runRetentionJanitor({
      now,
      lastSuccessAt: null,
      settings: { retentionMonths: 6, meetingTranscriptDays: 365, jobRunDays: 30 },
    });

    // setMonth works in local wall time, so the UTC hour can shift across a
    // DST boundary — assert the month math, not an exact instant.
    const cutoff = new Date(now);
    cutoff.setMonth(cutoff.getMonth() - 6);
    expect(mockPrisma.notification.deleteMany).toHaveBeenCalledWith({
      where: { readAt: { not: null }, createdAt: { lt: cutoff } },
    });
    expect(result.items).toBe(6);
    expect(result.note).toBe(
      "notifications=3 taskReminders=2 meetingLogs=1 meetingRecordings=0 outboundStripped=0 subjectsStripped=0 outboundDeleted=0 jobRuns=0",
    );
  });

  it("sweeps sent and stale-unsent task reminders, and old meeting logs", async () => {
    const now = new Date("2026-07-15T12:00:00Z");

    await runRetentionJanitor({
      now,
      lastSuccessAt: null,
      settings: { retentionMonths: 3, meetingTranscriptDays: 365, jobRunDays: 30 },
    });

    const cutoff = new Date(now);
    cutoff.setMonth(cutoff.getMonth() - 3);
    expect(mockPrisma.taskReminder.deleteMany).toHaveBeenCalledWith({
      where: {
        OR: [
          { sentAt: { lt: cutoff } },
          { sentAt: null, dueAtSnapshot: { lt: cutoff } },
        ],
      },
    });
    expect(mockPrisma.meetingReminderLog.deleteMany).toHaveBeenCalledWith({
      where: { sentAt: { lt: cutoff } },
    });
  });

  it("deletes finalized meeting recordings past their own retention window", async () => {
    const now = new Date("2026-07-15T12:00:00Z");
    vi.mocked(purgeExpiredRecordings).mockResolvedValue({ count: 4, capped: false });

    const result = await runRetentionJanitor({
      now,
      lastSuccessAt: null,
      settings: { retentionMonths: 6, meetingTranscriptDays: 30, jobRunDays: 30 },
    });

    const cutoff = new Date(now);
    cutoff.setDate(cutoff.getDate() - 30);
    expect(purgeExpiredRecordings).toHaveBeenCalledWith(cutoff);
    expect(result.note).toContain("meetingRecordings=4");
  });

  it("says so when the recording purge hit its per-run limit", async () => {
    vi.mocked(purgeExpiredRecordings).mockResolvedValue({ count: 2000, capped: true });
    const result = await runRetentionJanitor({
      now: new Date("2026-07-15T12:00:00Z"),
      lastSuccessAt: null,
      settings: { retentionMonths: 6, meetingTranscriptDays: 30, jobRunDays: 30 },
    });
    expect(result.note).toMatch(/meetingRecordings=2000 .*; recording purge hit its per-run limit, the rest goes next run$/);
  });

  it("does not mention a limit when the recording purge finished", async () => {
    vi.mocked(purgeExpiredRecordings).mockResolvedValue({ count: 2000, capped: false });
    const result = await runRetentionJanitor({
      now: new Date("2026-07-15T12:00:00Z"),
      lastSuccessAt: null,
      settings: { retentionMonths: 6, meetingTranscriptDays: 30, jobRunDays: 30 },
    });
    expect(result.note).not.toContain("limit");
  });

  it("prunes job run history older than its own window and counts it", async () => {
    const now = new Date("2026-07-15T12:00:00Z");
    mockPrisma.jobRun.deleteMany.mockResolvedValue({ count: 5 });

    const result = await runRetentionJanitor({
      now,
      lastSuccessAt: null,
      settings: { retentionMonths: 6, meetingTranscriptDays: 365, jobRunDays: 14 },
    });

    expect(mockPrisma.jobRun.deleteMany).toHaveBeenCalledWith({
      where: { startedAt: { lt: new Date("2026-07-01T12:00:00Z") } },
    });
    expect(result.items).toBe(11);
    expect(result.note).toContain("jobRuns=5");
  });

  it("registers a job run history setting defaulting to 30 days", () => {
    const setting = jobByName("retention-janitor")!.settings!.find((s) => s.key === "jobRunDays");
    expect(setting).toEqual({ key: "jobRunDays", label: "Keep job run history for", unit: "days", min: 1, max: 365, default: 30 });
  });

  it("clears the subject of sent sign-in and code mail after a day", async () => {
    const now = new Date("2026-07-15T12:00:00Z");
    await runRetentionJanitor({
      now,
      lastSuccessAt: null,
      settings: { retentionMonths: 6, meetingTranscriptDays: 365, jobRunDays: 30 },
    });
    expect(mockPrisma.outboundMessage.updateMany).toHaveBeenCalledWith({
      where: {
        status: "Sent",
        sentAt: { lt: new Date("2026-07-14T12:00:00Z") },
        eventType: {
          in: ["auth.email_otp", "auth.magic_link", "auth.verify_email", "account.contact_email_code", "booking.code"],
        },
        subject: { not: null },
      },
      data: { subject: null },
    });
  });

  it("encrypts sender tokens still stored bare and reports how many", async () => {
    vi.mocked(encryptStoredSenderTokens).mockResolvedValueOnce(4);
    const result = await runRetentionJanitor({
      now: new Date("2026-07-15T12:00:00Z"),
      lastSuccessAt: null,
      settings: { retentionMonths: 6, meetingTranscriptDays: 365, jobRunDays: 30 },
    });
    expect(result.items).toBe(10);
    expect(result.note).toContain("senderTokensEncrypted=4");
  });
});
