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
import { action } from "~/hiring/routes/api.my-interview.reschedule";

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
  mockTx.interviewConfig.findUnique = vi.fn().mockResolvedValue({ rescheduleNoticeHours: 12, bookingNoticeHours: 0 });

  // $transaction receives (callback, options); invoke the callback with mockTx
  (mockPrisma as any).$transaction = vi.fn(async (cb: any) => cb(mockTx));

  vi.mocked(requireAuth).mockResolvedValue({
    ok: true,
    user: { sub: USER_ID },
  } as any);

  vi.mocked(assignInterviewers).mockResolvedValue({ id: "new-int" } as any);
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
