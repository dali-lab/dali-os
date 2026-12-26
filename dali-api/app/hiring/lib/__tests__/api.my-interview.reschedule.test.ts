import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
  emitMany: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
}));
vi.mock("~/hiring/lib/scheduling");
vi.mock("~/hiring/lib/interview-emails", () => ({
  getInterviewerRecipients: vi.fn(),
  sendInterviewCancelEmails: vi.fn().mockResolvedValue(undefined),
  sendInterviewInviteEmails: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/hiring/lib/interview-notifications", () => ({
  getActiveInterviewerUserIds: vi.fn().mockResolvedValue([]),
  notifyInterviewAssigned: vi.fn().mockResolvedValue(undefined),
  notifyInterviewCancelled: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/hiring/lib/applicant-interview.server", async (orig) => ({
  ...(await orig<typeof import("~/hiring/lib/applicant-interview.server")>()),
  loadApplicantInterview: vi.fn(),
}));
vi.mock("~/lib/cors", () => ({
  handlePreflight: () => null,
  withCors: (_req: Request, res: Response) => res,
}));

import { emit } from "~/lib/events/emit.server";
import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { assignInterviewers } from "~/hiring/lib/scheduling";
import { getInterviewerRecipients, sendInterviewCancelEmails } from "~/hiring/lib/interview-emails";
import { getActiveInterviewerUserIds, notifyInterviewCancelled } from "~/hiring/lib/interview-notifications";
import { loadApplicantInterview } from "~/hiring/lib/applicant-interview.server";
import { action } from "~/hiring/routes/api.my-interview.reschedule";

vi.setSystemTime(new Date("2026-12-25T17:00:00Z"));

const USER_ID = "user-1";
const DA_ID_A = "da-design";
const DA_ID_B = "da-engineering";
const CYCLE_ID = "cycle-1";

// Build a fake prisma.$transaction that runs the callback with a mock tx
const mockTx: any = {
  interview: {
    findFirst: vi.fn(),
    update: vi.fn(),
  },
  interviewAssignment: {
    updateMany: vi.fn(),
  },
  interviewConfig: {
    findUnique: vi.fn(),
  },
};

const mockPrisma = prisma as unknown as {
  $transaction: ReturnType<typeof vi.fn>;
};

beforeEach(() => {
  vi.clearAllMocks();

  mockTx.interview.findFirst = vi.fn();
  mockTx.interview.update = vi.fn();
  mockTx.interviewAssignment.updateMany = vi.fn();
  mockTx.interviewConfig.findUnique = vi.fn().mockResolvedValue({ rescheduleNoticeHours: 12, bookingNoticeHours: 0, slotDurationMinutes: 45 });

  // $transaction receives (callback, options); invoke the callback with mockTx
  (mockPrisma as any).$transaction = vi.fn(async (cb: any) => cb(mockTx));

  vi.mocked(requireAuth).mockResolvedValue({
    ok: true,
    user: { sub: USER_ID },
  } as any);

  vi.mocked(assignInterviewers).mockResolvedValue({ id: "new-int" } as any);
  vi.mocked(loadApplicantInterview).mockResolvedValue({ id: "new-int", status: "Scheduled", mode: "online" } as any);
});

const scheduled = (over: Record<string, unknown> = {}) => ({
  id: "int-design",
  applicationCycleId: CYCLE_ID,
  interviewRoundId: "interviews",
  domainApplicationId: DA_ID_A,
  startTime: new Date(Date.now() + 48 * 60 * 60_000),
  endTime: new Date(Date.now() + 48 * 60 * 60_000 + 30 * 60_000),
  roomId: null,
  domainApplication: { domainId: "domain-design" },
  ...over,
});

const reschedule = (body: Record<string, unknown>) =>
  action({ request: makeRequest({ domainApplicationId: DA_ID_A, ...body }), params: {}, context: {} } as any);

describe("reschedule derives the slot server-side", () => {
  it("ends the new slot after the round's slot duration, ignoring a client end time", async () => {
    mockTx.interview.findFirst.mockResolvedValue(scheduled());

    await reschedule({ newStart: "2027-01-01T10:00:00Z", newEnd: "2027-01-01T13:00:00Z" });

    const call = vi.mocked(assignInterviewers).mock.calls[0];
    expect(call[4]).toEqual(new Date("2027-01-01T10:00:00Z"));
    expect(call[5]).toEqual(new Date("2027-01-01T10:45:00Z"));
  });

  it("keeps the existing interview's length when the round has no config", async () => {
    mockTx.interview.findFirst.mockResolvedValue(scheduled());
    mockTx.interviewConfig.findUnique.mockResolvedValue(null);

    await reschedule({ newStart: "2027-01-01T10:00:00Z" });

    expect(vi.mocked(assignInterviewers).mock.calls[0][5]).toEqual(new Date("2027-01-01T10:30:00Z"));
  });

  it("keeps an in-person interview in person, whatever mode the client sends", async () => {
    mockTx.interview.findFirst.mockResolvedValue(scheduled({ roomId: "room-1" }));

    await reschedule({ newStart: "2027-01-01T10:00:00Z", mode: "online" });

    expect(vi.mocked(assignInterviewers).mock.calls[0][7]).toBe("in-person");
  });

  it("keeps an online interview online, whatever mode the client sends", async () => {
    mockTx.interview.findFirst.mockResolvedValue(scheduled());

    await reschedule({ newStart: "2027-01-01T10:00:00Z", mode: "in-person" });

    expect(vi.mocked(assignInterviewers).mock.calls[0][7]).toBe("online");
  });

  it("returns only the applicant view of the new interview", async () => {
    mockTx.interview.findFirst.mockResolvedValue(scheduled());
    vi.mocked(assignInterviewers).mockResolvedValue({ id: "new-int", recommendation: "Hire", assignments: [{ id: "a1" }] } as any);

    const res = await reschedule({ newStart: "2027-01-01T10:00:00Z" });

    expect(res.status).toBe(201);
    expect(loadApplicantInterview).toHaveBeenCalledWith("new-int");
    expect(await res.json()).toEqual({ id: "new-int", status: "Scheduled", mode: "online" });
  });

  it("says plainly when it's too late to reschedule", async () => {
    mockTx.interview.findFirst.mockResolvedValue(scheduled({ startTime: new Date(Date.now() + 60 * 60_000) }));

    const res = await reschedule({ newStart: "2027-01-01T10:00:00Z" });

    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "It's too late to reschedule. Email the DALI team for a new time." });
  });

  it("says plainly when the new time is too soon", async () => {
    mockTx.interview.findFirst.mockResolvedValue(scheduled());
    mockTx.interviewConfig.findUnique.mockResolvedValue({ rescheduleNoticeHours: 12, bookingNoticeHours: 12, slotDurationMinutes: 30 });

    const res = await reschedule({ newStart: new Date(Date.now() + 60 * 60_000).toISOString() });

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "That time is too soon. Pick a later time." });
  });

  it("hides internal booking errors behind a friendly message", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mockTx.interview.findFirst.mockResolvedValue(scheduled());
    vi.mocked(assignInterviewers).mockRejectedValue(new Error("No in-domain interviewer available for this slot"));

    const res = await reschedule({ newStart: "2027-01-01T10:00:00Z" });

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "That time is no longer available. Pick another time." });
  });
});

function makeRequest(body: Record<string, unknown>) {
  return new Request("http://localhost/api/my-interview/reschedule", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/hiring/my-interview/reschedule", () => {
  it("returns 400 when domainApplicationId is missing", async () => {
    const res = await action({
      request: makeRequest({ newStart: "2027-01-01T10:00:00Z", newEnd: "2027-01-01T10:30:00Z" }),
      params: {},
      context: {},
    } as any);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.details?.fieldErrors?.domainApplicationId).toBeTruthy();
  });

  it("scopes the query to the given domainApplicationId", async () => {
    mockTx.interview.findFirst.mockResolvedValue({
      id: "int-1",
      applicationCycleId: CYCLE_ID,
      interviewRoundId: "interviews",
      domainApplicationId: DA_ID_A,
      startTime: new Date(Date.now() + 48 * 60 * 60_000),
      domainApplication: { domainId: "domain-design" },
    });
    mockTx.interview.update.mockResolvedValue({});

    await action({
      request: makeRequest({
        domainApplicationId: DA_ID_A,
        newStart: "2027-01-01T10:00:00Z",
        newEnd: "2027-01-01T10:30:00Z",
      }),
      params: {},
      context: {},
    } as any);

    expect(mockTx.interview.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          domainApplicationId: DA_ID_A,
          domainApplication: { application: { userId: USER_ID } },
          status: "Scheduled",
        }),
      }),
    );
  });

  it("cancels old interview and creates new one for the correct DA", async () => {
    mockTx.interview.findFirst.mockResolvedValue({
      id: "int-design",
      applicationCycleId: CYCLE_ID,
      interviewRoundId: "interviews",
      domainApplicationId: DA_ID_A,
      startTime: new Date(Date.now() + 48 * 60 * 60_000),
      domainApplication: { domainId: "domain-design" },
    });
    mockTx.interview.update.mockResolvedValue({});

    const res = await action({
      request: makeRequest({
        domainApplicationId: DA_ID_A,
        newStart: "2027-01-01T10:00:00Z",
        newEnd: "2027-01-01T10:30:00Z",
      }),
      params: {},
      context: {},
    } as any);

    expect(res.status).toBe(201);

    // Old interview cancelled
    expect(mockTx.interview.update).toHaveBeenCalledWith({
      where: { id: "int-design" },
      data: { status: "CancelledByApplicant" },
    });

    // Old slot's assignments released so it leaves interviewer dashboards
    expect(mockTx.interviewAssignment.updateMany).toHaveBeenCalledWith({
      where: { interviewId: "int-design", status: "Active" },
      data: { status: "Declined" },
    });

    // New interview assigned to correct DA
    // ...in the same Interviews round as the one it replaces.
    expect(assignInterviewers).toHaveBeenCalledWith(
      CYCLE_ID,
      "interviews",
      DA_ID_A,
      ["domain-design"],
      expect.any(Date),
      expect.any(Date),
      mockTx,
      "online",
      { userId: USER_ID, request: expect.any(Request) },
    );
    expect(emit).toHaveBeenCalledWith(mockTx, expect.objectContaining({ type: "hiring.interview.cancelled", entityId: "int-design", data: expect.objectContaining({ by: "rescheduled" }) }));
    expect(emit).toHaveBeenCalledWith(mockTx, expect.objectContaining({ type: "hiring.interview.rescheduled", entityId: "new-int", data: expect.objectContaining({ previousInterviewId: "int-design" }) }));
  });

  it("books interviewers from the interview's own domain, not the application's other domain rows", async () => {
    mockTx.interview.findFirst.mockResolvedValue({
      id: "int-design",
      applicationCycleId: CYCLE_ID,
      interviewRoundId: "interviews",
      domainApplicationId: DA_ID_A,
      startTime: new Date(Date.now() + 48 * 60 * 60_000),
      domainApplication: {
        domainId: "domain-design",
        application: {
          domainApplications: [
            { domainId: "domain-design", selected: true },
            { domainId: "domain-eng", selected: false },
          ],
        },
      },
    });

    await action({
      request: makeRequest({
        domainApplicationId: DA_ID_A,
        newStart: "2027-01-01T10:00:00Z",
        newEnd: "2027-01-01T10:30:00Z",
      }),
      params: {},
      context: {},
    } as any);

    expect(vi.mocked(assignInterviewers).mock.calls[0][3]).toEqual(["domain-design"]);
  });

  it("cancels the old slot's calendar event for the interviewers who held it", async () => {
    const oldInterviewers = [{ email: "ada@example.edu", firstName: "Ada" }];
    vi.mocked(getInterviewerRecipients).mockResolvedValue(oldInterviewers);
    mockTx.interview.findFirst.mockResolvedValue({
      id: "int-design",
      applicationCycleId: CYCLE_ID,
      interviewRoundId: "interviews",
      domainApplicationId: DA_ID_A,
      startTime: new Date(Date.now() + 48 * 60 * 60_000),
      domainApplication: { domainId: "domain-design" },
    });
    vi.mocked(assignInterviewers).mockResolvedValue({
      id: "int-new",
      applicationCycleId: CYCLE_ID,
      assignments: [],
    } as any);

    await action({
      request: makeRequest({
        domainApplicationId: DA_ID_A,
        newStart: "2027-01-01T10:00:00Z",
        newEnd: "2027-01-01T10:30:00Z",
      }),
      params: {},
      context: {},
    } as any);

    expect(getInterviewerRecipients).toHaveBeenCalledWith("int-design", mockTx);
    expect(vi.mocked(getInterviewerRecipients).mock.invocationCallOrder[0]).toBeLessThan(
      mockTx.interviewAssignment.updateMany.mock.invocationCallOrder[0],
    );
    expect(sendInterviewCancelEmails).toHaveBeenCalledWith("int-design", DA_ID_A, oldInterviewers);
  });

  it("tells the old slot's interviewers in-app that the interview moved", async () => {
    vi.mocked(getActiveInterviewerUserIds).mockResolvedValue(["u-ada", "u-grace"]);
    mockTx.interview.findFirst.mockResolvedValue({
      id: "int-design",
      applicationCycleId: CYCLE_ID,
      interviewRoundId: "interviews",
      domainApplicationId: DA_ID_A,
      startTime: new Date(Date.now() + 48 * 60 * 60_000),
      domainApplication: { domainId: "domain-design" },
    });
    vi.mocked(assignInterviewers).mockResolvedValue({
      id: "int-new",
      applicationCycleId: CYCLE_ID,
      assignments: [],
    } as any);

    await action({
      request: makeRequest({
        domainApplicationId: DA_ID_A,
        newStart: "2027-01-01T10:00:00Z",
        newEnd: "2027-01-01T10:30:00Z",
      }),
      params: {},
      context: {},
    } as any);

    expect(getActiveInterviewerUserIds).toHaveBeenCalledWith("int-design", mockTx);
    expect(vi.mocked(getActiveInterviewerUserIds).mock.invocationCallOrder[0]).toBeLessThan(
      mockTx.interviewAssignment.updateMany.mock.invocationCallOrder[0],
    );
    expect(notifyInterviewCancelled).toHaveBeenCalledWith({
      interviewId: "int-design",
      interviewerUserIds: ["u-ada", "u-grace"],
      reason: "moved",
      createdByUserId: USER_ID,
    });
  });

  it("returns 404 when no scheduled interview for that DA", async () => {
    mockTx.interview.findFirst.mockResolvedValue(null);

    const res = await action({
      request: makeRequest({
        domainApplicationId: DA_ID_B,
        newStart: "2027-01-01T10:00:00Z",
        newEnd: "2027-01-01T10:30:00Z",
      }),
      params: {},
      context: {},
    } as any);

    expect(res.status).toBe(404);
  });
});
