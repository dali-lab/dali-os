import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/hiring/lib/interview-emails", () => ({
  sendInterviewReminderEmails: vi.fn(),
}));

import { prisma } from "~/lib/db.server";
import { sendInterviewReminderEmails } from "~/hiring/lib/interview-emails";
import { runInterviewReminders } from "~/jobs/interview-reminders.server";

const mockPrisma = prisma as unknown as Record<
  string,
  Record<string, ReturnType<typeof vi.fn>>
>;
const mockSend = sendInterviewReminderEmails as unknown as ReturnType<typeof vi.fn>;

const NOW = new Date("2026-07-15T12:00:00Z");

function p2002() {
  return Object.assign(new Error("unique violation"), { code: "P2002" });
}

function run() {
  return runInterviewReminders({ now: NOW, lastSuccessAt: null, settings: {} });
}

beforeEach(() => {
  vi.clearAllMocks();
  mockSend.mockResolvedValue({ enqueued: 2, missingSlots: [] });
  mockPrisma.interview.findMany.mockResolvedValue([]);
  mockPrisma.interviewReminderLog.create.mockResolvedValue({});
  mockPrisma.interviewReminderLog.deleteMany.mockResolvedValue({ count: 1 });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("interview-reminders", () => {
  it("only queries Scheduled interviews starting within the next hour", async () => {
    await run();

    expect(mockPrisma.interview.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          status: "Scheduled",
          startTime: { gt: NOW, lte: new Date("2026-07-15T13:00:00Z") },
        },
      }),
    );
  });

  it("claims HourBefore and sends once for an interview inside the hour", async () => {
    mockPrisma.interview.findMany.mockResolvedValue([{ id: "i1" }]);

    const result = await run();

    expect(mockPrisma.interviewReminderLog.create).toHaveBeenCalledTimes(1);
    expect(mockPrisma.interviewReminderLog.create).toHaveBeenCalledWith({
      data: { interviewId: "i1", kind: "HourBefore" },
    });
    expect(mockSend).toHaveBeenCalledTimes(1);
    expect(mockSend).toHaveBeenCalledWith("i1");
    expect(result.items).toBe(2);
  });

  it("never claims a DayBefore tier", async () => {
    mockPrisma.interview.findMany.mockResolvedValue([{ id: "i1" }, { id: "i2" }]);

    await run();

    const kinds = mockPrisma.interviewReminderLog.create.mock.calls.map(
      ([arg]) => arg.data.kind,
    );
    expect(kinds).toEqual(["HourBefore", "HourBefore"]);
  });

  it("skips an interview whose reminder was already claimed", async () => {
    mockPrisma.interview.findMany.mockResolvedValue([{ id: "i1" }, { id: "i2" }]);
    mockPrisma.interviewReminderLog.create
      .mockRejectedValueOnce(p2002())
      .mockResolvedValueOnce({});

    const result = await run();

    expect(mockSend).toHaveBeenCalledTimes(1);
    expect(mockSend).toHaveBeenCalledWith("i2");
    expect(result.items).toBe(2);
  });

  it("rethrows non-unique ledger errors without sending", async () => {
    mockPrisma.interview.findMany.mockResolvedValue([{ id: "i1" }]);
    mockPrisma.interviewReminderLog.create.mockRejectedValue(new Error("db down"));

    await expect(run()).rejects.toThrow("db down");
    expect(mockSend).not.toHaveBeenCalled();
  });

  it("sums sent counts across interviews", async () => {
    mockPrisma.interview.findMany.mockResolvedValue([{ id: "i1" }, { id: "i2" }]);
    mockSend
      .mockResolvedValueOnce({ enqueued: 2, missingSlots: [] })
      .mockResolvedValueOnce({ enqueued: 3, missingSlots: [] });

    const result = await run();

    expect(result.items).toBe(5);
    expect(result.failed).toBe(0);
    expect(result.note).toBeUndefined();
  });

  it("releases the claim and counts a failed send so the next run retries it", async () => {
    mockPrisma.interview.findMany.mockResolvedValue([{ id: "i1" }, { id: "i2" }]);
    mockSend.mockRejectedValueOnce(new Error("outbox down")).mockResolvedValueOnce({ enqueued: 2, missingSlots: [] });

    const result = await run();

    expect(mockPrisma.interviewReminderLog.deleteMany).toHaveBeenCalledExactlyOnceWith({
      where: { interviewId: "i1", kind: "HourBefore" },
    });
    expect(result).toMatchObject({ items: 2, failed: 1, errors: ["interview i1: outbox down"] });
  });

  it("still reports the failed send when releasing the claim also fails", async () => {
    mockPrisma.interview.findMany.mockResolvedValue([{ id: "i1" }]);
    mockSend.mockRejectedValue(new Error("outbox down"));
    mockPrisma.interviewReminderLog.deleteMany.mockRejectedValue(new Error("db down"));

    expect(await run()).toMatchObject({ items: 0, failed: 1 });
  });

  it("notes audiences with no hiring email set", async () => {
    mockPrisma.interview.findMany.mockResolvedValue([{ id: "i1" }, { id: "i2" }]);
    mockSend.mockResolvedValue({ enqueued: 1, missingSlots: ["InterviewReminderInterviewer"] });

    const result = await run();

    expect(result.items).toBe(2);
    expect(result.note).toBe("No hiring email set for the interviewer reminder");
  });
});
