import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
  emitMany: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("~/lib/db.server");
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/roles", () => {
  const isCore = vi.fn();
  return { isCore, isCycleAdmin: vi.fn(async (userId: string) => !!(await isCore(userId))), isCoreCycle: vi.fn(async () => false) };
});
vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn().mockResolvedValue(undefined) }));
vi.mock("~/hiring/lib/confidentiality", () => ({ requireApiSignedOrForbidden: vi.fn().mockResolvedValue(null) }));
vi.mock("~/hiring/lib/scheduling", () => ({ availabilityByInterview: vi.fn() }));
vi.mock("~/hiring/lib/interview-emails", () => ({ sendReassignmentEmails: vi.fn().mockResolvedValue(undefined) }));
vi.mock("~/hiring/lib/interview-meet", () => ({ syncInterviewMeetAttendees: vi.fn().mockResolvedValue(undefined) }));
vi.mock("~/hiring/lib/interview-notifications", () => ({ notifyInterviewAssigned: vi.fn().mockResolvedValue(undefined) }));

import { emit } from "~/lib/events/emit.server";
import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { isCore } from "~/lib/roles";
import { availabilityByInterview } from "~/hiring/lib/scheduling";
import { logAuditEvent } from "~/lib/audit";
import { action } from "~/hiring/routes/api.interviews.$id.reassign";

const mockPrisma = prisma as unknown as Record<string, any>;

const ASSIGNMENT_ID = "cm0000000000000000000a001";
const PM_SEATED = "cm0000000000000000000c001";
const PM_FREE = "cm0000000000000000000c002";
const DATA_FREE = "cm0000000000000000000c003";
const CROSS_SEATED = "cm0000000000000000000c004";
const CROSS_PM_ROW = "cm0000000000000000000c005";
const OFF_ROSTER = "cm0000000000000000000c006";

const roster = [
  { id: PM_SEATED, userId: "u-seated", domainId: "pm" },
  { id: PM_FREE, userId: "u-pm", domainId: "pm" },
  { id: DATA_FREE, userId: "u-data", domainId: "data" },
  { id: CROSS_SEATED, userId: "u-cross", domainId: "data" },
  { id: CROSS_PM_ROW, userId: "u-cross", domainId: "pm" },
];

const reassign = (newCycleInterviewerId: string, extra: Record<string, unknown> = {}) =>
  action({
    request: new Request("http://localhost/api/hiring/interviews/int1/reassign", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ assignmentId: ASSIGNMENT_ID, newCycleInterviewerId, ...extra }),
    }),
    params: { id: "int1" },
    context: {},
  } as any) as Promise<Response>;

let tx: { interviewConfig: any; interviewAssignment: any };

const setAvailability = (userId: string, availability: string) =>
  vi.mocked(availabilityByInterview).mockResolvedValue(
    new Map([["int1", { "u-seated": "booked", "u-pm": availability, "u-data": "free", "u-cross": "booked" }]]) as any,
  );

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "lead" } } as any);
  vi.mocked(isCore).mockResolvedValue(true);
  setAvailability("u-pm", "free");
  mockPrisma.interviewAssignment = {
    findUnique: vi.fn().mockResolvedValue({
      id: ASSIGNMENT_ID,
      role: "InDomain",
      status: "Active",
      cycleInterviewerId: PM_SEATED,
      interviewId: "int1",
      interview: {
        id: "int1",
        status: "Scheduled",
        applicationCycleId: "c1",
        interviewRoundId: "interviews",
        domainApplicationId: "da1",
        startTime: new Date("2027-01-04T15:00:00Z"),
        endTime: new Date("2027-01-04T15:30:00Z"),
        domainApplication: { domainId: "pm" },
      },
    }),
    findFirst: vi.fn().mockResolvedValue(null),
    findMany: vi.fn().mockResolvedValue([
      { cycleInterviewer: { userId: "u-seated" } },
      { cycleInterviewer: { userId: "u-cross" } },
    ]),
  };
  mockPrisma.cycleInterviewer = { findMany: vi.fn().mockResolvedValue(roster) };
  tx = {
    interviewConfig: { findUnique: vi.fn().mockResolvedValue({ bufferMinutes: 15 }) },
    interviewAssignment: {
      findFirst: vi.fn().mockResolvedValue(null),
      update: vi.fn().mockResolvedValue({}),
      create: vi.fn().mockResolvedValue({ id: "new-assignment" }),
    },
  };
  mockPrisma.$transaction = vi.fn(async (cb: any) => cb(tx));
});

describe("POST /api/hiring/interviews/:id/reassign", () => {
  it("swaps in an eligible interviewer who is free", async () => {
    const res = await reassign(PM_FREE);

    expect(res.status).toBe(200);
    expect(tx.interviewAssignment.update).toHaveBeenCalledWith({
      where: { id: ASSIGNMENT_ID },
      data: { status: "Replaced" },
    });
    expect(tx.interviewAssignment.create.mock.calls[0][0].data).toMatchObject({
      cycleInterviewerId: PM_FREE,
      role: "InDomain",
      status: "Active",
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(tx, expect.objectContaining({
      type: "hiring.interview.reassigned",
      actor: { kind: "member", userId: expect.any(String) },
      auditMetadata: expect.objectContaining({ oldAssignmentId: ASSIGNMENT_ID, newAssignmentId: "new-assignment" }),
    }));
  });

  it("rejects another domain's interviewer for the in-domain seat", async () => {
    const res = await reassign(DATA_FREE);

    expect(res.status).toBe(400);
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });

  it("rejects the applicant's domain for the cross-domain seat", async () => {
    mockPrisma.interviewAssignment.findUnique.mockResolvedValue({
      ...(await mockPrisma.interviewAssignment.findUnique()),
      role: "CrossDomain",
    });

    const res = await reassign(PM_FREE);

    expect(res.status).toBe(400);
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });

  it("rejects a member already on the interview, even through their other domain row", async () => {
    const res = await reassign(CROSS_PM_ROW);

    expect(res.status).toBe(400);
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });

  it("rejects an interviewer who is busy on their calendar, without changing any assignment", async () => {
    setAvailability("u-pm", "busy");

    const res = await reassign(PM_FREE);

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "This interviewer isn't free at this time", availability: "busy" });
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });

  it.each(["busy", "no-calendar"])("seats a %s interviewer when the lead overrides, and audits it", async (availability) => {
    setAvailability("u-pm", availability);

    const res = await reassign(PM_FREE, { override: true });

    expect(res.status).toBe(200);
    expect(tx.interviewAssignment.create.mock.calls[0][0].data).toMatchObject({ cycleInterviewerId: PM_FREE });
    expect(vi.mocked(emit).mock.calls[0]![1]).toMatchObject({
      type: "hiring.interview.reassigned",
      auditMetadata: { calendarOverride: availability },
    });
  });

  it("never seats someone on another interview at that time, even with an override", async () => {
    setAvailability("u-pm", "booked");

    const res = await reassign(PM_FREE, { override: true });

    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("This interviewer is already assigned to another interview at this time");
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });

  it("doesn't audit an override when the interviewer was free anyway", async () => {
    const res = await reassign(PM_FREE, { override: true });

    expect(res.status).toBe(200);
    expect(vi.mocked(emit).mock.calls[0]![1].auditMetadata).not.toHaveProperty("calendarOverride");
  });

  it("treats a round with no free-time data as unknown: blocked unless overridden", async () => {
    vi.mocked(availabilityByInterview).mockResolvedValue(new Map());

    expect((await reassign(PM_FREE)).status).toBe(409);
    expect((await reassign(PM_FREE, { override: true })).status).toBe(200);
  });

  it("checks the seat before reading calendars", async () => {
    await reassign(DATA_FREE);

    expect(availabilityByInterview).not.toHaveBeenCalled();
  });

  it("rejects someone outside this round's roster", async () => {
    const res = await reassign(OFF_ROSTER);

    expect(res.status).toBe(404);
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });

  it("still catches an interview booked after the free check", async () => {
    tx.interviewAssignment.findFirst.mockResolvedValue({ id: "clash" });

    const res = await reassign(PM_FREE);

    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("This interviewer is already assigned to another interview at this time");
    expect(tx.interviewAssignment.update).not.toHaveBeenCalled();
  });
});

describe("POST /api/hiring/interviews/:id/reassign as a non-Core interviewer", () => {
  beforeEach(() => {
    vi.mocked(isCore).mockResolvedValue(false);
  });

  it("lets an interviewer on the interview replace the other seat", async () => {
    // The caller's own, different Active assignment on this interview.
    mockPrisma.interviewAssignment.findFirst.mockResolvedValue({ id: "own-seat" });

    const res = await reassign(PM_FREE);

    expect(res.status).toBe(200);
    expect(mockPrisma.interviewAssignment.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          interviewId: "int1",
          status: "Active",
          id: { not: ASSIGNMENT_ID },
          cycleInterviewer: { userId: "lead" },
        }),
      }),
    );
    expect(tx.interviewAssignment.create.mock.calls[0][0].data).toMatchObject({
      cycleInterviewerId: PM_FREE,
      status: "Active",
    });
  });

  it("forbids someone who holds no seat on the interview", async () => {
    const res = await reassign(PM_FREE);

    expect(res.status).toBe(403);
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });

  it("forbids handing off your own seat: no other active assignment matches", async () => {
    // Reassigning the only seat you hold → the id≠target query finds nothing.
    const res = await reassign(PM_FREE);

    expect(res.status).toBe(403);
    expect(mockPrisma.interviewAssignment.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: { not: ASSIGNMENT_ID } }),
      }),
    );
  });

  it("refuses once the interview is no longer scheduled", async () => {
    mockPrisma.interviewAssignment.findFirst.mockResolvedValue({ id: "own-seat" });
    const base = await mockPrisma.interviewAssignment.findUnique();
    mockPrisma.interviewAssignment.findUnique.mockResolvedValue({
      ...base,
      interview: { ...base.interview, status: "Completed" },
    });

    const res = await reassign(PM_FREE);

    expect(res.status).toBe(400);
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });

  it("refuses a seat that was already replaced", async () => {
    mockPrisma.interviewAssignment.findFirst.mockResolvedValue({ id: "own-seat" });
    const base = await mockPrisma.interviewAssignment.findUnique();
    mockPrisma.interviewAssignment.findUnique.mockResolvedValue({ ...base, status: "Replaced" });

    const res = await reassign(PM_FREE);

    expect(res.status).toBe(400);
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });

  it("Core still reassigns a non-scheduled interview (lead cleanup path unchanged)", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    const base = await mockPrisma.interviewAssignment.findUnique();
    mockPrisma.interviewAssignment.findUnique.mockResolvedValue({
      ...base,
      interview: { ...base.interview, status: "Completed" },
    });

    const res = await reassign(PM_FREE);

    expect(res.status).toBe(200);
  });
});
