import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/hiring/lib/interview-emails", () => ({
  getInterviewerRecipients: vi.fn().mockResolvedValue([]),
  sendInterviewCancelEmails: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/hiring/lib/interview-meet", () => ({ deprovisionInterviewMeet: vi.fn().mockResolvedValue(undefined) }));
vi.mock("~/hiring/lib/interview-notifications", () => ({
  getActiveInterviewerUserIds: vi.fn().mockResolvedValue([]),
  notifyInterviewCancelled: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/hiring/lib/interviews.server", () => ({ cancelInterview: vi.fn().mockResolvedValue({}) }));

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { cancelInterview } from "~/hiring/lib/interviews.server";
import { sendInterviewCancelEmails } from "~/hiring/lib/interview-emails";
import {
  reopenApplication,
  setApplicationHiringNote,
  submitApplication,
  withdrawApplication,
} from "~/hiring/lib/application-status.server";

const db = prisma as any;

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(db));
  db.applicationStatusUpdate = { findFirst: vi.fn().mockResolvedValue(null), create: vi.fn().mockResolvedValue({}) };
  db.interview = { findMany: vi.fn().mockResolvedValue([]) };
  db.application = { update: vi.fn().mockResolvedValue({}) };
});

describe("submitApplication", () => {
  const args = { applicationId: "a1", cycleId: "c1", userId: "u1", domainIds: ["d1"] };

  it("records the first submission and emits hiring.application.submitted", async () => {
    expect(await submitApplication(args)).toEqual({ firstSubmission: true });
    expect(db.applicationStatusUpdate.create).toHaveBeenCalledWith({
      data: { applicationId: "a1", newStatus: "Submitted", userId: "u1" },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "hiring.application.submitted",
      entityId: "a1",
      actor: { kind: "member", userId: "u1" },
      data: { cycleId: "c1", domainIds: ["d1"] },
      request: undefined,
    });
  });

  it("is a no-op when the application was already submitted", async () => {
    db.applicationStatusUpdate.findFirst.mockResolvedValue({ id: "s", newStatus: "Submitted" });
    expect(await submitApplication(args)).toEqual({ firstSubmission: false });
    expect(db.applicationStatusUpdate.create).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("records a new submission after a withdrawn application was reopened as a draft", async () => {
    db.applicationStatusUpdate.findFirst.mockImplementation(async ({ where }: any) =>
      where.newStatus ? { id: "old-submit", newStatus: "Submitted" } : { newStatus: "Draft" },
    );
    expect(await submitApplication(args)).toEqual({ firstSubmission: true });
    expect(db.applicationStatusUpdate.create).toHaveBeenCalledWith({
      data: { applicationId: "a1", newStatus: "Submitted", userId: "u1" },
    });
  });

  it("does not resubmit a withdrawn application that was never reopened", async () => {
    db.applicationStatusUpdate.findFirst.mockImplementation(async ({ where }: any) =>
      where.newStatus ? { id: "old-submit", newStatus: "Submitted" } : { newStatus: "Withdrawn" },
    );
    expect(await submitApplication(args)).toEqual({ firstSubmission: false });
    expect(db.applicationStatusUpdate.create).not.toHaveBeenCalled();
  });
});

describe("reopenApplication", () => {
  const args = { applicationId: "a1", cycleId: "c1", userId: "u1" };

  beforeEach(() => {
    db.applicationCycle = { findUniqueOrThrow: vi.fn().mockResolvedValue({ closeDate: null }) };
    db.domainApplicationCycle = {
      findMany: vi.fn().mockResolvedValue([{ domainId: "closed", closeDate: new Date("2020-01-01") }]),
    };
    db.domainApplication = { updateMany: vi.fn().mockResolvedValue({ count: 1 }) };
    db.interview.updateMany = vi.fn().mockResolvedValue({ count: 1 });
  });

  it("writes a draft and clears what the withdrawal left on open, undecided domains", async () => {
    await reopenApplication(args);
    expect(db.applicationStatusUpdate.create).toHaveBeenCalledWith({
      data: { applicationId: "a1", newStatus: "Draft", userId: "u1" },
    });
    expect(db.domainApplication.updateMany).toHaveBeenCalledWith({
      where: {
        applicationId: "a1",
        domainId: { notIn: ["closed"] },
        decisions: { none: { stage: "Released" } },
        OR: [{ closureReason: null }, { closureReason: "WithdrawnByApplicant" }],
      },
      data: { submittedAt: null, closureReason: null, closedAt: null },
    });
  });

  it("frees only the interviews cancelled by the withdrawal", async () => {
    const createdAt = new Date("2026-11-01T12:00:00Z");
    db.applicationStatusUpdate.findFirst.mockResolvedValue({ createdAt });
    await reopenApplication(args);
    expect(db.interview.updateMany).toHaveBeenCalledWith({
      where: {
        domainApplication: { applicationId: "a1" },
        status: "CancelledByApplicant",
        updatedAt: { gte: createdAt },
      },
      data: { status: "CancelledByAdmin" },
    });
  });
});

describe("withdrawApplication", () => {
  const args = { applicationId: "a1", cycleId: "c1", userId: "u1" };
  const iv = {
    id: "iv1",
    applicationCycleId: "c1",
    domainApplicationId: "da1",
    startTime: new Date(),
    calendarEventId: null,
    roomBookingId: null,
    roomBooking: null,
  };

  it("cancels every scheduled interview in the transaction, then emits, then sends the cancellations", async () => {
    db.interview.findMany.mockResolvedValue([iv]);
    expect(await withdrawApplication(args)).toEqual({ withdrawn: true });
    expect(cancelInterview).toHaveBeenCalledWith(
      { interview: iv, by: "withdrawal", actorId: "u1", request: undefined },
      db,
    );
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, expect.objectContaining({
      type: "hiring.application.withdrawn",
      data: { cycleId: "c1", cancelledInterviews: 1 },
    }));
    expect(vi.mocked(cancelInterview).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(emit).mock.invocationCallOrder[0]!,
    );
    expect(sendInterviewCancelEmails).toHaveBeenCalledWith("iv1", "da1", []);
  });

  it("does nothing and sends nothing when already withdrawn", async () => {
    db.applicationStatusUpdate.findFirst.mockResolvedValue({ id: "w", newStatus: "Withdrawn" });
    expect(await withdrawApplication(args)).toEqual({ withdrawn: false });
    expect(emit).not.toHaveBeenCalled();
    expect(sendInterviewCancelEmails).not.toHaveBeenCalled();
  });

  it("withdraws again after the applicant reopened and resubmitted", async () => {
    db.applicationStatusUpdate.findFirst.mockResolvedValue({ newStatus: "Submitted" });
    expect(await withdrawApplication(args)).toEqual({ withdrawn: true });
    expect(db.applicationStatusUpdate.create).toHaveBeenCalledWith({
      data: { applicationId: "a1", userId: "u1", newStatus: "Withdrawn" },
    });
  });

  it("sends no cancellations and emits nothing when the transaction fails", async () => {
    db.interview.findMany.mockResolvedValue([iv]);
    vi.mocked(cancelInterview).mockRejectedValueOnce(new Error("boom"));
    await expect(withdrawApplication(args)).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
    expect(sendInterviewCancelEmails).not.toHaveBeenCalled();
  });
});

describe("setApplicationHiringNote", () => {
  it("saves the note and emits an event that does not carry it", async () => {
    await setApplicationHiringNote({ applicationId: "a1", cycleId: "c1", note: "secret note", actorId: "u1" });
    expect(db.application.update).toHaveBeenCalledWith({ where: { id: "a1" }, data: { hiringNote: "secret note" } });
    const sent = vi.mocked(emit).mock.calls[0]![1];
    expect(sent).toMatchObject({ type: "hiring.application.note.updated", entityId: "a1", data: { cycleId: "c1" } });
    expect(JSON.stringify(sent)).not.toContain("secret note");
  });
});
