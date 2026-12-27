import { describe, expect, it } from "vitest";
import { prisma } from "~/lib/db.server";
import { subscribe } from "~/lib/realtime-bus.server";
import { setAttendanceStatus } from "~/calendar/lib/attendance-write.server";
import { attendanceTopic } from "~/calendar/lib/attendance-events.server";
import {
  attendancePromptPayload,
  claimAttendancePrompt,
  loadPromptContext,
  type PromptContext,
} from "~/calendar/lib/attendance-prompt.server";
import { makeMeeting, makeUser } from "~/lib/__tests__/integration-fixtures.calendar";

const START = new Date("2026-09-24T15:00:00Z");
const at = (min: number, sec = 0) => new Date(START.getTime() + min * 60_000 + sec * 1000);

async function setup(overrides: Parameters<typeof makeMeeting>[1] = {}) {
  const org = await makeUser("Ada", "Organizer");
  const ava = await makeUser("Ava", "Member");
  const ben = await makeUser("Ben", "Marker");
  const meeting = await makeMeeting(org.id, {
    selectedAt: START,
    participantUserIds: [ava.id, ben.id],
    meetingType: "Other",
    ...overrides,
  });
  const loaded = await loadPromptContext({ user: { sub: org.id } }, meeting.id, START);
  if (loaded.kind !== "ok") throw new Error(`context: ${loaded.kind}`);
  const orgCtx = loaded.ctx;
  const markerCtx: PromptContext = {
    ...orgCtx,
    caps: { canMark: true, canSeeTimes: false, isCoreOrAdmin: false, isOrganizer: false },
    rank: "marker",
  };
  const claims = () =>
    prisma.meetingReminderLog.findMany({ where: { scheduledMeetingId: meeting.id, kind: "AttendancePrompt" } });
  return { org, ava, ben, meeting, orgCtx, markerCtx, claims };
}

describe("attendance prompt claim against Postgres", () => {
  it("gives the modal to exactly one of two claimants racing at the same moment", async () => {
    const { org, ben, orgCtx, markerCtx, claims } = await setup();
    const results = await Promise.all([
      claimAttendancePrompt(orgCtx, org.id, at(6)),
      claimAttendancePrompt(markerCtx, ben.id, at(6)),
    ]);
    expect(results.map((r) => r.kind).sort()).toEqual(["claimed", "taken"]);
    const rows = await claims();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ userId: org.id, occurrenceStart: START });
    const winner = results[0]!.kind === "claimed" ? org.id : ben.id;
    expect(rows[0]!.claimedByUserId).toBe(winner);
  });

  it("keys the ledger to the organizer so a later claimant can't win a second row", async () => {
    const { org, ben, orgCtx, markerCtx, claims } = await setup();
    expect(await claimAttendancePrompt(orgCtx, org.id, at(5))).toEqual({ kind: "claimed" });
    expect(await claimAttendancePrompt(markerCtx, ben.id, at(6))).toEqual({ kind: "taken" });
    expect(await claimAttendancePrompt(orgCtx, org.id, at(7))).toEqual({ kind: "claimed" });
    expect(await claims()).toHaveLength(1);
  });

  it("refuses a claim before the claimant's turn, and after the meeting ends", async () => {
    const { org, ben, orgCtx, markerCtx, claims } = await setup();
    expect(await claimAttendancePrompt(orgCtx, org.id, at(4, 50))).toEqual({ kind: "too_early", askAt: at(5) });
    expect(await claimAttendancePrompt(markerCtx, ben.id, at(5, 30))).toEqual({ kind: "too_early", askAt: at(5, 40) });
    expect(await claimAttendancePrompt(orgCtx, org.id, at(60))).toEqual({ kind: "over" });
    expect(await claims()).toHaveLength(0);
  });

  it("doesn't open when everyone required is already marked, excused or optional", async () => {
    const { org, ava, ben, meeting, claims } = await setup();
    const mark = (userId: string, status: "Here" | "Excused") =>
      setAttendanceStatus({ meetingId: meeting.id, occurrenceStart: START, userId, status, actorId: org.id, source: "Marker", now: at(1) });
    await mark(org.id, "Here");
    await mark(ava.id, "Excused");
    await prisma.scheduledMeeting.update({ where: { id: meeting.id }, data: { optionalUserIds: [ben.id] } });
    const reloaded = await loadPromptContext({ user: { sub: org.id } }, meeting.id, START);
    expect(reloaded.kind).toBe("ok");
    if (reloaded.kind !== "ok") return;
    expect(await claimAttendancePrompt(reloaded.ctx, org.id, at(6))).toEqual({ kind: "all_marked" });
    expect(await claims()).toHaveLength(0);
  });

  it("leaves people with a pending can't make it request out of the unmarked count", async () => {
    const { org, ava, ben, meeting, orgCtx } = await setup();
    await setAttendanceStatus({ meetingId: meeting.id, occurrenceStart: START, userId: org.id, status: "Here", actorId: org.id, source: "Marker", now: at(1) });
    await setAttendanceStatus({ meetingId: meeting.id, occurrenceStart: START, userId: ben.id, status: "Here", actorId: org.id, source: "Marker", now: at(1) });
    await prisma.meetingExcuseRequest.create({
      data: { scheduledMeetingId: meeting.id, occurrenceStart: START, userId: ava.id, reason: "Exam" },
    });
    expect(await claimAttendancePrompt(orgCtx, org.id, at(6))).toEqual({ kind: "all_marked" });
  });

  it("never offers the modal on a meeting with self check-in on, or to someone who can't mark", async () => {
    const org = await makeUser("Ada", "Organizer");
    const ava = await makeUser("Ava", "Member");
    const selfCheckIn = await makeMeeting(org.id, {
      selectedAt: START,
      participantUserIds: [ava.id],
      meetingType: "Other",
      attendanceMode: "SelfCheckIn",
    });
    expect((await loadPromptContext({ user: { sub: org.id } }, selfCheckIn.id, START)).kind).toBe("self_check_in");
    const roster = await makeMeeting(org.id, { selectedAt: START, participantUserIds: [ava.id], meetingType: "Other" });
    expect((await loadPromptContext({ user: { sub: ava.id } }, roster.id, START)).kind).toBe("forbidden");
  });

  it("strips other people's times from the payload for a marker who isn't a time viewer", async () => {
    const { org, ava, meeting, orgCtx, markerCtx, ben } = await setup();
    await setAttendanceStatus({ meetingId: meeting.id, occurrenceStart: START, userId: ava.id, status: "Here", actorId: org.id, source: "Scan", now: at(2) });
    const forOrg = await attendancePromptPayload(orgCtx, org.id, at(6));
    const forBen = await attendancePromptPayload(markerCtx, ben.id, at(6));
    expect(forOrg.panel.rows.find((r) => r.userId === ava.id)?.checkedInAt).toBe(at(2).toISOString());
    const avaForBen = forBen.panel.rows.find((r) => r.userId === ava.id);
    expect(avaForBen).toMatchObject({ status: "Here", checkedInAt: null, arrivedAt: null, markedAt: null });
    expect(forBen.askAt).toBe(at(5, 40).toISOString());
    expect(forOrg.askAt).toBe(at(5).toISOString());
    expect(forOrg.panel.rows.map((r) => r.userId).sort()).toEqual([org.id, ava.id, ben.id].sort());
  });

  it("publishes on the meeting's attendance topic when a status changes, and not on a no-op", async () => {
    const { org, ava, meeting } = await setup();
    const heard: string[] = [];
    const off = subscribe(attendanceTopic(meeting.id), (event) => heard.push(event));
    const mark = () =>
      setAttendanceStatus({ meetingId: meeting.id, occurrenceStart: START, userId: ava.id, status: "Here", actorId: org.id, source: "Scan", now: at(2) });
    await mark();
    await mark();
    off();
    expect(heard).toEqual(["change"]);
  });
});
