import { describe, expect, it, vi } from "vitest";
import { prisma } from "~/lib/db.server";
import {
  createExcuseRequest,
  decideExcuseRequest,
  withdrawExcuseRequest,
} from "~/calendar/lib/excuse-requests.server";
import { makeMeeting, makeUser } from "~/lib/__tests__/integration-fixtures.calendar";

vi.mock("~/lib/notify.server", () => ({ notify: vi.fn().mockResolvedValue({ inApp: 1, emailed: 0, slackDmed: 0 }) }));

const START = new Date("2026-10-06T23:00:00Z");
const before = new Date(START.getTime() - 3_600_000);
const during = new Date(START.getTime() + 20 * 60_000);

async function setup() {
  const org = await makeUser("Riley", "Park");
  const ava = await makeUser("Ava", "Brooks");
  const meeting = await makeMeeting(org.id, {
    selectedAt: START,
    participantUserIds: [ava.id],
    meetingType: "Other",
  });
  const ask = (reason = "Exam at 7", now = before) =>
    createExcuseRequest({ meetingId: meeting.id, occurrenceStart: START, userId: ava.id, reason, now });
  const decide = (requestId: string, decision: "approve" | "decline", now = before) =>
    decideExcuseRequest({ meetingId: meeting.id, requestId, decision, actorId: org.id, actorIsCoreOrAdmin: false, now });
  const attendance = () =>
    prisma.meetingAttendance.findUnique({
      where: { scheduledMeetingId_occurrenceStart_userId: { scheduledMeetingId: meeting.id, occurrenceStart: START, userId: ava.id } },
    });
  return { org, ava, meeting, ask, decide, attendance };
}

describe("can't make it requests against Postgres", () => {
  it("keeps one pending request per person and sitting, even when two arrive at once", async () => {
    const { ask, meeting } = await setup();
    const [a, b] = await Promise.all([ask("One"), ask("Two")]);
    expect(a.kind).toBe("ok");
    expect(b.kind).toBe("ok");
    expect(await prisma.meetingExcuseRequest.count({ where: { scheduledMeetingId: meeting.id, state: "Pending" } })).toBe(1);
  });

  it("refuses a second pending row at the database", async () => {
    const { meeting, ava } = await setup();
    const data = { scheduledMeetingId: meeting.id, occurrenceStart: START, userId: ava.id, reason: "x" };
    await prisma.meetingExcuseRequest.create({ data });
    await expect(prisma.meetingExcuseRequest.create({ data })).rejects.toMatchObject({ code: "P2002" });
    await prisma.meetingExcuseRequest.create({ data: { ...data, state: "Withdrawn" } });
  });

  it("approving marks the person Excused with the reason and a history row", async () => {
    const { ask, decide, attendance, org, ava } = await setup();
    const asked = await ask();
    if (asked.kind !== "ok") throw new Error(asked.kind);
    expect(await decide(asked.request.id, "approve")).toMatchObject({ kind: "ok", request: { state: "Approved" } });
    expect(await attendance()).toMatchObject({ status: "Excused", absenceNote: "Exam at 7", present: false, source: "Marker" });
    const history = await prisma.meetingAttendanceChange.findMany({ where: { userId: ava.id } });
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({ toStatus: "Excused", actorUserId: org.id, toNote: "Exam at 7" });
    const stored = await prisma.meetingExcuseRequest.findUniqueOrThrow({ where: { id: asked.request.id } });
    expect(stored).toMatchObject({ state: "Approved", decidedByUserId: org.id });
    expect(await ask("Again")).toEqual({ kind: "invalid", error: "You’re already excused." });
  });

  it("declining after the start marks the person Absent", async () => {
    const { ask, decide, attendance } = await setup();
    const asked = await ask();
    if (asked.kind !== "ok") throw new Error(asked.kind);
    await decide(asked.request.id, "decline", during);
    expect(await attendance()).toMatchObject({ status: "Absent", present: false });
  });

  it("can't be decided twice or withdrawn once decided", async () => {
    const { ask, decide, ava, meeting } = await setup();
    const asked = await ask();
    if (asked.kind !== "ok") throw new Error(asked.kind);
    const results = await Promise.all([decide(asked.request.id, "approve"), decide(asked.request.id, "decline")]);
    expect(results.map((r) => r.kind).sort()).toEqual(["already_decided", "ok"]);
    expect(await withdrawExcuseRequest({ meetingId: meeting.id, requestId: asked.request.id, userId: ava.id })).toMatchObject({
      kind: "already_decided",
    });
  });

  it("lets the person withdraw and ask again", async () => {
    const { ask, ava, meeting } = await setup();
    const first = await ask();
    if (first.kind !== "ok") throw new Error(first.kind);
    expect(await withdrawExcuseRequest({ meetingId: meeting.id, requestId: first.request.id, userId: ava.id })).toMatchObject({
      kind: "ok",
      request: { state: "Withdrawn" },
    });
    const second = await ask("Changed plans");
    expect(second).toMatchObject({ kind: "ok", request: { reason: "Changed plans", state: "Pending" } });
    expect(second.kind === "ok" && second.request.id).not.toBe(first.request.id);
  });
});
