import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../ce-credits.server", () => ({ syncCreditForAttendance: vi.fn().mockResolvedValue(undefined) }));
vi.mock("../feedback.server", () => ({
  requestSessionFeedback: vi.fn().mockResolvedValue(undefined),
  setFormBinding: vi.fn(),
}));
vi.mock("../access.server", () => ({ isOfferingManager: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { syncCreditForAttendance } from "../ce-credits.server";
import { requestSessionFeedback } from "../feedback.server";
import { getAttendanceMatrix, saveAttendance } from "../attendance.server";
import { setSessionCheckInOpen, selfCheckInToSession } from "../session-checkin.server";
import { isOfferingManager } from "../access.server";

const m = prisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>> & {
  $transaction: ReturnType<typeof vi.fn>;
};
const actor = { kind: "member", userId: "ins-1" };
const request = new Request("http://x");

beforeEach(() => {
  vi.resetAllMocks();
  m.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(prisma));
  vi.mocked(emit).mockResolvedValue(undefined);
  vi.mocked(syncCreditForAttendance).mockResolvedValue(undefined);
  vi.mocked(requestSessionFeedback).mockResolvedValue(undefined as never);
  vi.mocked(isOfferingManager).mockResolvedValue(true);
  m.educationSession.findUnique.mockResolvedValue({ offeringId: "off-1", datetime: new Date("2026-09-01") });
  m.educationApplication.findMany.mockResolvedValue([{ id: "app-1", applicantUserId: "st-1" }]);
});

describe("saveAttendance", () => {
  const args = { offeringId: "off-1", sessionId: "s1", marks: [{ applicationId: "app-1", status: "Present" as const }], actorId: "ins-1" };

  it("emits attendance.updated with the number of accepted marks and passes the actor to the credit sync", async () => {
    expect(await saveAttendance({ ...args, request })).toEqual({ ok: true });
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "education.attendance.updated",
      entityId: "s1",
      actor,
      data: { offeringId: "off-1", count: 1 },
      request,
    });
    expect(syncCreditForAttendance).toHaveBeenCalledWith(
      prisma,
      expect.objectContaining({ userId: "st-1", sessionId: "s1", status: "Present", actorId: "ins-1", request }),
    );
  });

  it("drops marks for applications that are not Approved in this offering, and emits nothing when none remain", async () => {
    m.educationApplication.findMany.mockResolvedValue([]);
    await saveAttendance(args);
    expect(m.educationAttendance.upsert).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("emits nothing for a session of another offering or an invalid status", async () => {
    m.educationSession.findUnique.mockResolvedValue({ offeringId: "other", datetime: new Date() });
    expect(await saveAttendance(args)).toMatchObject({ status: 404 });
    m.educationSession.findUnique.mockResolvedValue({ offeringId: "off-1", datetime: new Date() });
    expect(await saveAttendance({ ...args, marks: [{ applicationId: "app-1", status: "Late" as never }] })).toMatchObject({ status: 400 });
    expect(emit).not.toHaveBeenCalled();
  });

  it("emits nothing when a mark write throws", async () => {
    m.educationAttendance.upsert.mockRejectedValueOnce(new Error("db"));
    await expect(saveAttendance(args)).rejects.toThrow("db");
    expect(emit).not.toHaveBeenCalled();
  });

  it("asks Present students for feedback once the session has ended", async () => {
    m.educationSession.findUnique.mockResolvedValue({
      offeringId: "off-1",
      datetime: new Date(Date.now() - 2 * 3_600_000),
      endsAt: new Date(Date.now() - 3_600_000),
    });
    await saveAttendance(args);
    expect(requestSessionFeedback).toHaveBeenCalledWith({ offeringId: "off-1", sessionId: "s1", presentUserIds: ["st-1"] });
  });

  it("leaves feedback to the end-of-session sweep while the session is still running", async () => {
    m.educationSession.findUnique.mockResolvedValue({
      offeringId: "off-1",
      datetime: new Date(Date.now() - 600_000),
      endsAt: new Date(Date.now() + 3_600_000),
    });
    expect(await saveAttendance(args)).toEqual({ ok: true });
    expect(m.educationAttendance.upsert).toHaveBeenCalled();
    expect(requestSessionFeedback).not.toHaveBeenCalled();
  });

  it("uses a passed tx instead of opening a transaction", async () => {
    const tx = { educationAttendance: { upsert: vi.fn(), deleteMany: vi.fn() } };
    await saveAttendance(args, tx as never);
    expect(m.$transaction).not.toHaveBeenCalled();
    expect(tx.educationAttendance.upsert).toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith(tx, expect.objectContaining({ type: "education.attendance.updated" }));
  });
});

describe("setSessionCheckInOpen", () => {
  const args = { offeringId: "off-1", sessionId: "s1", open: true, actorId: "ins-1" };

  it("emits session.updated for the check-in field", async () => {
    m.educationSession.findUnique.mockResolvedValue({ offeringId: "off-1", endsAt: new Date(Date.now() + 3_600_000) });
    expect(await setSessionCheckInOpen({ ...args, request })).toEqual({ ok: true });
    expect(m.educationSession.update.mock.calls[0][0].data.checkInOpenAt).toBeInstanceOf(Date);
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "education.session.updated",
      entityId: "s1",
      actor,
      data: { offeringId: "off-1", fields: ["checkInOpenAt"] },
      request,
    });
  });

  it("won't open once the session is over and its grace has run out, but can still close", async () => {
    const endsAt = new Date(Date.now() - 31 * 60_000);
    m.educationSession.findUnique.mockResolvedValue({ offeringId: "off-1", endsAt });
    expect(await setSessionCheckInOpen(args)).toEqual({ error: "This session has ended.", status: 400 });
    expect(m.educationSession.update).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
    expect(await setSessionCheckInOpen({ ...args, open: false })).toEqual({ ok: true });
    m.educationSession.findUnique.mockResolvedValue({ offeringId: "off-1", endsAt: new Date(Date.now() - 29 * 60_000) });
    expect(await setSessionCheckInOpen(args)).toEqual({ ok: true });
  });

  it("closing clears the timestamp, and refuses non-managers or a foreign session without emitting", async () => {
    m.educationSession.findUnique.mockResolvedValue({ offeringId: "off-1", endsAt: new Date(Date.now() + 3_600_000) });
    await setSessionCheckInOpen({ ...args, open: false });
    expect(m.educationSession.update.mock.calls[0][0].data).toEqual({ checkInOpenAt: null });
    vi.mocked(emit).mockClear();
    vi.mocked(isOfferingManager).mockResolvedValue(false);
    expect(await setSessionCheckInOpen(args)).toMatchObject({ status: 403 });
    vi.mocked(isOfferingManager).mockResolvedValue(true);
    m.educationSession.findUnique.mockResolvedValue({ offeringId: "other" });
    expect(await setSessionCheckInOpen(args)).toMatchObject({ status: 404 });
    expect(emit).not.toHaveBeenCalled();
  });

  it("emits nothing when the update throws", async () => {
    m.educationSession.findUnique.mockResolvedValue({ offeringId: "off-1", endsAt: new Date(Date.now() + 3_600_000) });
    m.educationSession.update.mockRejectedValueOnce(new Error("db"));
    await expect(setSessionCheckInOpen(args)).rejects.toThrow("db");
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("selfCheckInToSession", () => {
  it("marks the student present as themselves and carries the request through", async () => {
    const open = { id: "s1", offeringId: "off-1", datetime: new Date(Date.now() - 60_000), endsAt: new Date(Date.now() + 3_600_000), checkInOpenAt: new Date(Date.now() - 30_000) };
    m.educationSession.findUnique.mockResolvedValueOnce(open).mockResolvedValueOnce({ offeringId: "off-1", datetime: open.datetime, endsAt: open.endsAt });
    m.educationApplication.findFirst.mockResolvedValue({ id: "app-1" });
    m.educationAttendance.findUnique.mockResolvedValue(null);
    expect(await selfCheckInToSession({ sessionId: "s1", userId: "st-1", request })).toEqual({ ok: true, alreadyPresent: false });
    expect(requestSessionFeedback).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith(prisma, expect.objectContaining({
      type: "education.attendance.updated",
      actor: { kind: "member", userId: "st-1" },
      request,
    }));
  });
});

describe("getAttendanceMatrix", () => {
  it("counts held Present and Excused sessions toward attended, like the certificate rule", async () => {
    const DAY = 86_400_000;
    m.educationOffering.findUnique.mockResolvedValue({ type: "Miniseries" });
    m.educationSession.findMany.mockResolvedValue([
      { id: "s1", sequence: 1, datetime: new Date(Date.now() - 2 * DAY), endsAt: new Date(Date.now() - 2 * DAY) },
      { id: "s2", sequence: 2, datetime: new Date(Date.now() - DAY), endsAt: new Date(Date.now() - DAY) },
      { id: "s3", sequence: 3, datetime: new Date(Date.now() + DAY), endsAt: new Date(Date.now() + DAY) },
    ]);
    m.educationApplication.findMany.mockResolvedValue([{ id: "app-1", applicant: { firstName: "Ada", lastName: "L" } }]);
    m.educationAttendance.findMany.mockResolvedValue([
      { applicationId: "app-1", sessionId: "s1", status: "Present" },
      { applicationId: "app-1", sessionId: "s2", status: "Excused" },
      { applicationId: "app-1", sessionId: "s3", status: "Present" },
    ]);
    const out = await getAttendanceMatrix("off-1");
    expect(out.students[0]).toMatchObject({ applicationId: "app-1", attended: 2, unmarked: 0 });
    m.educationAttendance.findMany.mockResolvedValue([{ applicationId: "app-1", sessionId: "s1", status: "Absent" }]);
    expect((await getAttendanceMatrix("off-1")).students[0]).toMatchObject({ attended: 0, unmarked: 1 });
  });
});
