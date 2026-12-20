import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
}));
vi.mock("~/hiring/lib/cycles");
vi.mock("~/lib/s3.server", () => ({
  getDownloadUrl: vi.fn(),
}));
vi.mock("~/hiring/lib/interview-emails", () => ({
  getInterviewerRecipients: vi.fn(),
  sendInterviewCancelEmails: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/hiring/lib/interview-notifications", () => ({
  getActiveInterviewerUserIds: vi.fn().mockResolvedValue([]),
  notifyInterviewCancelled: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("~/hiring/lib/interview-meet", () => ({
  deprovisionInterviewMeet: vi.fn().mockResolvedValue(undefined),
}));

import { emit } from "~/lib/events/emit.server";
import { prisma } from "~/lib/db.server";
import { deprovisionInterviewMeet } from "~/hiring/lib/interview-meet";
import { requireAuth } from "~/lib/auth";
import { getActiveCycleById } from "~/hiring/lib/cycles";
import { getInterviewerRecipients, sendInterviewCancelEmails } from "~/hiring/lib/interview-emails";
import { getActiveInterviewerUserIds, notifyInterviewCancelled } from "~/hiring/lib/interview-notifications";
import { action } from "~/routes/portal.application";

const mockTx: any = {
  applicationStatusUpdate: { create: vi.fn(), findFirst: vi.fn() },
  interview: {
    findMany: vi.fn(),
    update: vi.fn(),
  },
  interviewAssignment: { updateMany: vi.fn() },
};

const mockPrisma = prisma as unknown as {
  application: { findFirst: ReturnType<typeof vi.fn> };
  $transaction: ReturnType<typeof vi.fn>;
};

const USER_ID = "user-1";
const APP_ID = "app-1";
const CYCLE_ID = "cycle-1";

beforeEach(() => {
  vi.clearAllMocks();
  (mockPrisma as any).application = { findFirst: vi.fn() };

  mockTx.applicationStatusUpdate.create = vi.fn().mockResolvedValue({});
  mockTx.interview.findMany = vi.fn().mockResolvedValue([]);
  mockTx.applicationStatusUpdate.findFirst = vi.fn().mockResolvedValue(null);
  mockTx.interview.update = vi.fn().mockResolvedValue({});
  mockTx.interviewAssignment.updateMany = vi.fn().mockResolvedValue({ count: 0 });

  (mockPrisma as any).$transaction = vi.fn(async (cb: any) => cb(mockTx));

  vi.mocked(getActiveCycleById).mockResolvedValue({ id: CYCLE_ID, currentStatus: "Open" } as any);
  vi.mocked(requireAuth).mockResolvedValue({
    ok: true,
    user: { sub: USER_ID, email: "u@x.com", type: "dartmouth" },
  } as any);
});

function makeRequest(body: Record<string, string> = { intent: "withdraw", cycleId: CYCLE_ID }) {
  const form = new URLSearchParams(body);
  return new Request("http://localhost/portal/application", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: form.toString(),
  });
}

describe("POST /portal/application (withdraw)", () => {
  it("returns 401 when not authenticated", async () => {
    vi.mocked(requireAuth).mockResolvedValueOnce({
      ok: false,
      response: new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 }),
    } as any);

    const res = await action({ request: makeRequest(), params: {}, context: {} } as any);
    expect(res.status).toBe(401);
  });

  it("returns 400 for unknown intent", async () => {
    const res = await action({
      request: makeRequest({ intent: "save" }),
      params: {},
      context: {},
    } as any);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error).toMatch(/intent/i);
  });

  it("returns 400 when the posted cycle isn't active", async () => {
    vi.mocked(getActiveCycleById).mockResolvedValueOnce(null);

    const res = await action({ request: makeRequest(), params: {}, context: {} } as any);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error).toMatch(/cycle/i);
  });

  it("returns 404 when the user has no application for the posted cycle", async () => {
    mockPrisma.application.findFirst.mockResolvedValue(null);

    const res = await action({ request: makeRequest(), params: {}, context: {} } as any);
    expect(res.status).toBe(404);
  });

  it("looks up the caller's application in the posted cycle", async () => {
    mockPrisma.application.findFirst.mockResolvedValue(null);

    await action({ request: makeRequest(), params: {}, context: {} } as any);
    expect(getActiveCycleById).toHaveBeenCalledWith(CYCLE_ID);
    expect(mockPrisma.application.findFirst.mock.calls[0][0].where).toEqual({
      userId: USER_ID,
      applicationCycleId: CYCLE_ID,
    });
  });

  it("returns 400 when the application is still a Draft", async () => {
    mockPrisma.application.findFirst.mockResolvedValue({
      id: APP_ID,
      statusUpdates: [{ newStatus: "Draft" }],
    });

    const res = await action({ request: makeRequest(), params: {}, context: {} } as any);
    expect(res.status).toBe(400);
    expect(mockTx.applicationStatusUpdate.create).not.toHaveBeenCalled();
  });

  it("returns 400 when the application is already Withdrawn (idempotent guard)", async () => {
    mockPrisma.application.findFirst.mockResolvedValue({
      id: APP_ID,
      statusUpdates: [{ newStatus: "Withdrawn" }],
    });

    const res = await action({ request: makeRequest(), params: {}, context: {} } as any);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error).toMatch(/withdrawn/i);
    expect(mockTx.applicationStatusUpdate.create).not.toHaveBeenCalled();
  });

  it("creates exactly one Withdrawn status update with the caller's userId on success", async () => {
    mockPrisma.application.findFirst.mockResolvedValue({
      id: APP_ID,
      statusUpdates: [{ newStatus: "Submitted" }], domainApplications: [{ closureReason: null, decisions: [] }],
    });

    const res = await action({ request: makeRequest(), params: {}, context: {} } as any);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(true);

    expect(mockTx.applicationStatusUpdate.create).toHaveBeenCalledTimes(1);
    expect(mockTx.applicationStatusUpdate.create).toHaveBeenCalledWith({
      data: {
        applicationId: APP_ID,
        userId: USER_ID,
        newStatus: "Withdrawn",
      },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(mockTx, {
      type: "hiring.application.withdrawn",
      entityId: APP_ID,
      actor: { kind: "member", userId: USER_ID },
      data: { cycleId: CYCLE_ID, cancelledInterviews: 0 },
      request: expect.any(Request),
    });
  });

  it("does nothing and emits nothing when the application was already withdrawn", async () => {
    mockPrisma.application.findFirst.mockResolvedValue({ id: APP_ID, statusUpdates: [{ newStatus: "Submitted" }], domainApplications: [{ closureReason: null, decisions: [] }] });
    mockTx.applicationStatusUpdate.findFirst.mockResolvedValue({ id: "w", newStatus: "Withdrawn" });
    await action({ request: makeRequest(), params: {}, context: {} } as any);
    expect(mockTx.applicationStatusUpdate.create).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("cancels scheduled interviews and flips Active assignments to Declined", async () => {
    mockPrisma.application.findFirst.mockResolvedValue({
      id: APP_ID,
      statusUpdates: [{ newStatus: "Submitted" }], domainApplications: [{ closureReason: null, decisions: [] }],
    });
    mockTx.interview.findMany.mockResolvedValue([
      { id: "int-1", applicationCycleId: CYCLE_ID, domainApplicationId: "da-1", calendarEventId: "evt-1", startTime: new Date("2026-11-02T15:00:00Z") },
      { id: "int-2", applicationCycleId: CYCLE_ID, domainApplicationId: "da-2", calendarEventId: null, startTime: new Date("2026-11-03T15:00:00Z") },
    ]);

    const ada = { email: "ada@example.edu", firstName: "Ada" };
    const grace = { email: "grace@example.edu", firstName: "Grace" };
    vi.mocked(getInterviewerRecipients).mockImplementation(async (id) => (id === "int-1" ? [ada] : [grace]));
    vi.mocked(getActiveInterviewerUserIds).mockImplementation(async (id) => (id === "int-1" ? ["u-ada"] : ["u-grace"]));

    const res = await action({ request: makeRequest(), params: {}, context: {} } as any);
    expect(res.status).toBe(200);

    expect(mockTx.interview.findMany).toHaveBeenCalledWith({
      where: {
        status: "Scheduled",
        applicationCycleId: CYCLE_ID,
        domainApplication: { applicationId: APP_ID },
      },
      select: {
        id: true,
        applicationCycleId: true,
        domainApplicationId: true,
        startTime: true,
        calendarEventId: true,
        roomBookingId: true,
        roomBooking: { select: { userId: true } },
      },
    });
    // Each cancelled interview's hiring-calendar event is dropped too.
    expect(deprovisionInterviewMeet).toHaveBeenCalledTimes(2);
    expect(deprovisionInterviewMeet).toHaveBeenCalledWith({ id: "int-1", calendarEventId: "evt-1" });
    expect(mockTx.interview.update).toHaveBeenCalledWith({
      where: { id: "int-1" },
      data: { status: "CancelledByApplicant" },
    });
    expect(mockTx.interview.update).toHaveBeenCalledWith({
      where: { id: "int-2" },
      data: { status: "CancelledByApplicant" },
    });
    expect(mockTx.interviewAssignment.updateMany).toHaveBeenCalledWith({
      where: { interviewId: "int-1", status: "Active" },
      data: { status: "Declined" },
    });
    expect(emit).toHaveBeenCalledWith(mockTx, expect.objectContaining({
      type: "hiring.interview.cancelled",
      entityId: "int-1",
      data: { cycleId: CYCLE_ID, domainApplicationId: "da-1", by: "withdrawal" },
    }));
    expect(sendInterviewCancelEmails).toHaveBeenCalledTimes(2);
    expect(getInterviewerRecipients).toHaveBeenCalledWith("int-1", mockTx);
    expect(getInterviewerRecipients).toHaveBeenCalledWith("int-2", mockTx);
    expect(vi.mocked(getInterviewerRecipients).mock.invocationCallOrder[1]).toBeLessThan(
      mockTx.interviewAssignment.updateMany.mock.invocationCallOrder[0],
    );
    expect(sendInterviewCancelEmails).toHaveBeenCalledWith("int-1", "da-1", [ada]);
    expect(sendInterviewCancelEmails).toHaveBeenCalledWith("int-2", "da-2", [grace]);
    expect(vi.mocked(getActiveInterviewerUserIds).mock.invocationCallOrder[1]).toBeLessThan(
      mockTx.interviewAssignment.updateMany.mock.invocationCallOrder[0],
    );
    expect(notifyInterviewCancelled).toHaveBeenCalledWith({
      interviewId: "int-1",
      interviewerUserIds: ["u-ada"],
      reason: "applicant",
      createdByUserId: USER_ID,
    });
    expect(notifyInterviewCancelled).toHaveBeenCalledWith({
      interviewId: "int-2",
      interviewerUserIds: ["u-grace"],
      reason: "applicant",
      createdByUserId: USER_ID,
    });
  });

  it("skips interview cancellation work when no scheduled interviews exist", async () => {
    mockPrisma.application.findFirst.mockResolvedValue({
      id: APP_ID,
      statusUpdates: [{ newStatus: "Submitted" }], domainApplications: [{ closureReason: null, decisions: [] }],
    });
    mockTx.interview.findMany.mockResolvedValue([]);

    const res = await action({ request: makeRequest(), params: {}, context: {} } as any);
    expect(res.status).toBe(200);

    expect(mockTx.interview.update).not.toHaveBeenCalled();
    expect(mockTx.interviewAssignment.updateMany).not.toHaveBeenCalled();
    expect(sendInterviewCancelEmails).not.toHaveBeenCalled();
  });
});
