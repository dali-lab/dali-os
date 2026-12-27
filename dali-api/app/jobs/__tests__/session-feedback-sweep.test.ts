import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/education/lib/feedback.server", () => ({
  requestSessionFeedback: vi.fn(),
}));

import { prisma } from "~/lib/db.server";
import { requestSessionFeedback } from "~/education/lib/feedback.server";
import { runSessionFeedbackSweep } from "~/jobs/session-feedback-sweep.server";

const mockPrisma = prisma as unknown as Record<
  string,
  Record<string, ReturnType<typeof vi.fn>>
>;
const mockRequest = requestSessionFeedback as unknown as ReturnType<typeof vi.fn>;

const HOUR = 3_600_000;
const NOW = new Date("2026-07-15T12:00:00Z");

beforeEach(() => {
  vi.resetAllMocks();
  mockPrisma.educationSession.findMany.mockResolvedValue([]);
  mockPrisma.educationApplication.findMany.mockResolvedValue([]);
  mockRequest.mockResolvedValue({ status: "done", asked: 1, skipped: 0, failures: [] });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("runSessionFeedbackSweep", () => {
  it("scans only ended, un-swept sessions of active offerings", async () => {
    await runSessionFeedbackSweep({ now: NOW, lastSuccessAt: null, settings: { graceHours: 2, lookbackDays: 14 } });
    expect(mockPrisma.educationSession.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          feedbackRequestedAt: null,
          datetime: {
            lte: new Date(NOW.getTime() - 2 * HOUR),
            gte: new Date(NOW.getTime() - 14 * 24 * HOUR),
          },
          offering: { status: "Published", closedOutAt: null },
        }),
      }),
    );
  });

  it("asks Present attendees when attendance exists", async () => {
    mockPrisma.educationSession.findMany.mockResolvedValue([
      {
        id: "s1",
        offeringId: "o1",
        attendances: [
          { application: { applicantUserId: "u1" } },
          { application: { applicantUserId: "u2" } },
        ],
      },
    ]);
    const result = await runSessionFeedbackSweep({ now: NOW, lastSuccessAt: null, settings: { graceHours: 2, lookbackDays: 14 } });
    expect(mockRequest).toHaveBeenCalledWith({
      offeringId: "o1",
      sessionId: "s1",
      presentUserIds: ["u1", "u2"],
    });
    expect(mockPrisma.educationApplication.findMany).not.toHaveBeenCalled();
    expect(result.items).toBe(1);
  });

  it("falls back to all Approved enrollees when zero attendance was marked", async () => {
    mockPrisma.educationSession.findMany.mockResolvedValue([
      { id: "s1", offeringId: "o1", attendances: [] },
    ]);
    mockPrisma.educationApplication.findMany.mockResolvedValue([
      { applicantUserId: "u3" },
      { applicantUserId: "u4" },
    ]);
    await runSessionFeedbackSweep({ now: NOW, lastSuccessAt: null, settings: { graceHours: 2, lookbackDays: 14 } });
    expect(mockPrisma.educationApplication.findMany).toHaveBeenCalledWith({
      where: { offeringId: "o1", status: "Approved" },
      select: { applicantUserId: true },
    });
    expect(mockRequest).toHaveBeenCalledWith({
      offeringId: "o1",
      sessionId: "s1",
      presentUserIds: ["u3", "u4"],
    });
  });

  it("skips sessions with no attendance and no enrollees", async () => {
    mockPrisma.educationSession.findMany.mockResolvedValue([
      { id: "s1", offeringId: "o1", attendances: [] },
    ]);
    const result = await runSessionFeedbackSweep({ now: NOW, lastSuccessAt: null, settings: { graceHours: 2, lookbackDays: 14 } });
    expect(mockRequest).not.toHaveBeenCalled();
    expect(result.items).toBe(0);
    expect(result.note).toBe("1 session(s) have nobody to ask");
  });

  it("continues past a failing session", async () => {
    mockPrisma.educationSession.findMany.mockResolvedValue([
      { id: "s1", offeringId: "o1", attendances: [{ application: { applicantUserId: "u1" } }] },
      { id: "s2", offeringId: "o1", attendances: [{ application: { applicantUserId: "u2" } }] },
    ]);
    mockRequest.mockRejectedValueOnce(new Error("boom"));
    const result = await runSessionFeedbackSweep({ now: NOW, lastSuccessAt: null, settings: { graceHours: 2, lookbackDays: 14 } });
    expect(mockRequest).toHaveBeenCalledTimes(2);
    expect(result.items).toBe(1);
    expect(result.failed).toBe(1);
    expect(result.errors).toEqual(["session s1: boom"]);
  });

  const oneSession = () =>
    mockPrisma.educationSession.findMany.mockResolvedValue([
      { id: "s1", offeringId: "o1", attendances: [{ application: { applicantUserId: "u1" } }, { application: { applicantUserId: "u2" } }] },
    ]);
  const settings = { now: NOW, lastSuccessAt: null, settings: { graceHours: 2, lookbackDays: 14 } };

  it("counts people asked as items and each failed send as failed", async () => {
    oneSession();
    mockRequest.mockResolvedValue({ status: "done", asked: 1, skipped: 0, failures: [{ userId: "u2", error: new Error("smtp") }] });
    const result = await runSessionFeedbackSweep(settings);
    expect(result.items).toBe(1);
    expect(result.failed).toBe(1);
    expect(result.errors).toEqual(["session s1 user u2: smtp"]);
  });

  it("reports an all-failed session with zero items", async () => {
    oneSession();
    mockRequest.mockResolvedValue({
      status: "done",
      asked: 0,
      skipped: 0,
      failures: [{ userId: "u1", error: new Error("x") }, { userId: "u2", error: new Error("x") }],
    });
    const result = await runSessionFeedbackSweep(settings);
    expect(result.items).toBe(0);
    expect(result.failed).toBe(2);
  });

  it("notes sessions with no published feedback form without failing", async () => {
    oneSession();
    mockRequest.mockResolvedValue({ status: "no-form" });
    const result = await runSessionFeedbackSweep(settings);
    expect(result.items).toBe(0);
    expect(result.failed).toBe(0);
    expect(result.note).toBe("1 session(s) have no published feedback form");
  });

  it("does not count people already asked", async () => {
    oneSession();
    mockRequest.mockResolvedValue({ status: "done", asked: 0, skipped: 2, failures: [] });
    const result = await runSessionFeedbackSweep(settings);
    expect(result.items).toBe(0);
    expect(result.failed).toBe(0);
  });
});
