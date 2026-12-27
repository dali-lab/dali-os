import { describe, expect, it } from "vitest";
import { prisma } from "~/lib/db.server";
import { maybeDeletedVisible } from "~/calendar/lib/google-sync-ux";
import { applyGoogleReconcile } from "~/calendar/lib/google-reconcile-apply.server";
import type { CopyRead, DiscoveredSplit, GoogleReadResult, PlanContext } from "~/calendar/lib/google-reconcile-plan";
import type { GoogleEventView } from "~/calendar/lib/google-event-reads.server";
import { rekeyOccurrences } from "~/calendar/lib/occurrence-keys.server";
import { withEvents } from "~/lib/events/emit.server";
import { makeUser } from "../../../../integration/factories-misc";

const NOW = new Date("2026-10-14T16:00:00Z");
const START = new Date("2026-09-01T14:00:00Z");
const WEEKLY = "FREQ=WEEKLY;BYDAY=TU";

function view(over: Partial<GoogleEventView> = {}): GoogleEventView {
  return {
    id: "evt1",
    iCalUID: "evt1@google.com",
    etag: '"e1"',
    status: "confirmed",
    updated: "2026-10-01T00:00:00.000Z",
    summary: "Weekly sync",
    location: null,
    description: null,
    recurrence: [`RRULE:${WEEKLY}`],
    recurringEventId: null,
    start: START,
    end: new Date(START.getTime() + 3_600_000),
    allDay: false,
    timeZone: "America/New_York",
    originalStart: null,
    organizerEmail: "lead@example.edu",
    organizerSelf: true,
    creatorEmail: null,
    guestsCanModify: false,
    continuation: null,
    attendeeEmails: ["lead@example.edu"],
    optionalAttendeeEmails: null,
    ...over,
  };
}

const instance = (iso: string, over: Partial<GoogleEventView> = {}) =>
  view({ id: `evt1_${iso}`, recurrence: [], recurringEventId: "evt1", originalStart: new Date(iso), start: new Date(iso), end: new Date(new Date(iso).getTime() + 3_600_000), ...over });

function read(master: GoogleEventView, instances: GoogleEventView[] = [], found: GoogleEventView[] = []): GoogleReadResult {
  const splits: DiscoveredSplit[] = found.map((e) => ({ ...e, source: { linkId: LINK_ID, calendarId: "primary" } }));
  const organizerCopy: CopyRead = { linkId: "l1", master, instances };
  return { ok: true, organizerCopy, otherCopies: [], organizerState: "read", splits, windowStart: new Date(NOW.getTime() - 86_400_000), windowEnd: new Date(NOW.getTime() + 21 * 86_400_000) };
}

const ctx = (over: Partial<PlanContext> = {}): PlanContext => ({ usersByEmail: new Map(), dataKeys: new Set(), knownExternalIds: new Set(), ...over });

const LINK_ID = "l1";

async function makeMeeting(over: Record<string, unknown> = {}) {
  const organizer = await makeUser();
  await prisma.userCalendarLink.upsert({
    where: { id: LINK_ID },
    create: { id: LINK_ID, userId: organizer.id, provider: "Google", externalEmail: "lead@example.edu", oauthTokens: "enc" },
    update: {},
  });
  const meeting = await prisma.scheduledMeeting.create({
    data: {
      organizerId: organizer.id,
      title: "Weekly sync",
      durationMinutes: 60,
      scopeType: "UserList",
      participantUserIds: [],
      selectedAt: START,
      status: "Confirmed",
      recurrenceRule: WEEKLY,
      externalEventId: "evt1",
      iCalUID: "evt1@google.com",
      googleEventOrigin: "Tracked",
      ownerCalendarEmail: "lead@example.edu",
      googleOrganizerEmail: "lead@example.edu",
      organizerCalendarLinkId: LINK_ID,
      ...over,
    },
  });
  return { organizer, meeting };
}

const apply = (meetingId: string, r: GoogleReadResult, c: PlanContext = ctx(), error: string | null = null) =>
  applyGoogleReconcile({ meetingId, runId: "run1", read: r, ctx: c, now: NOW, readStatus: { error } });

describe("applyGoogleReconcile", () => {
  it("writes a cancelled exception once, logs before and after, and does nothing the second time", async () => {
    const { meeting } = await makeMeeting();
    const r = read(view(), [instance("2026-10-20T14:00:00.000Z", { status: "cancelled" })]);

    const first = await apply(meeting.id, r);
    const second = await apply(meeting.id, r);

    expect(first?.changes.map((c) => c.kind)).toEqual(["exception"]);
    expect(second?.changes).toEqual([]);
    expect(await prisma.meetingException.count({ where: { scheduledMeetingId: meeting.id, cancelled: true } })).toBe(1);
    const logs = await prisma.googleReconcileLog.findMany({ where: { scheduledMeetingId: meeting.id } });
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ kind: "exception", before: null, runId: "run1" });
    expect(logs[0]!.after).toMatchObject({ cancelled: true });
  });

  it("clears an exception and logs what it removed", async () => {
    const { meeting } = await makeMeeting();
    await prisma.meetingException.create({ data: { scheduledMeetingId: meeting.id, originalStart: new Date("2026-10-20T14:00:00Z"), cancelled: true } });

    await apply(meeting.id, read(view(), [instance("2026-10-20T14:00:00.000Z")]));

    expect(await prisma.meetingException.count({ where: { scheduledMeetingId: meeting.id } })).toBe(0);
    const log = await prisma.googleReconcileLog.findFirstOrThrow({ where: { scheduledMeetingId: meeting.id, kind: "clear_exception" } });
    expect(log.before).toMatchObject({ cancelled: true });
  });

  it("records read status: the failure count climbs on errors and resets on a clean read", async () => {
    const { meeting } = await makeMeeting();
    await apply(meeting.id, { ok: false, error: "boom" }, ctx(), "boom");
    await apply(meeting.id, { ok: false, error: "boom" }, ctx(), "boom");
    expect(await prisma.scheduledMeeting.findUniqueOrThrow({ where: { id: meeting.id } })).toMatchObject({
      googleReadFailures: 2,
      googleReadError: "boom",
      googleReadAt: NOW,
    });
    await apply(meeting.id, read(view()));
    expect(await prisma.scheduledMeeting.findUniqueOrThrow({ where: { id: meeting.id } })).toMatchObject({ googleReadFailures: 0, googleReadError: null });
  });

  it("sends no notifications and no outbound messages", async () => {
    const { meeting } = await makeMeeting({ participantUserIds: [] });
    await apply(meeting.id, read(view(), [instance("2026-10-20T14:00:00.000Z", { status: "cancelled" })]));
    expect(await prisma.notification.count()).toBe(0);
  });

  it("cuts a continuation for a series time change: past keys stay, future keys move, the Google id passes to the new row", async () => {
    const { organizer, meeting } = await makeMeeting();
    const past = new Date("2026-10-06T14:00:00Z");
    const future = new Date("2026-10-20T14:00:00Z");
    for (const occurrenceStart of [past, future]) {
      await prisma.meetingAttendance.create({ data: { scheduledMeetingId: meeting.id, userId: organizer.id, occurrenceStart, present: occurrenceStart === past, status: occurrenceStart === past ? "Here" : null } });
    }
    const master = view({ start: new Date("2026-09-01T15:00:00Z"), end: new Date("2026-09-01T16:00:00Z") });

    const out = await apply(meeting.id, read(master));

    expect(out?.changes.map((c) => c.kind)).toContain("continue");
    const parent = await prisma.scheduledMeeting.findUniqueOrThrow({ where: { id: meeting.id } });
    const next = await prisma.scheduledMeeting.findFirstOrThrow({ where: { continuesFromId: meeting.id } });
    expect(parent).toMatchObject({ externalEventId: null, iCalUID: "evt1@google.com", recurrenceRule: "FREQ=WEEKLY;BYDAY=TU;UNTIL=20261020T135959Z" });
    expect(next).toMatchObject({ externalEventId: "evt1", googleEventOrigin: "Tracked", status: "Confirmed", organizerId: organizer.id });
    const onParent = await prisma.meetingAttendance.findMany({ where: { scheduledMeetingId: meeting.id } });
    const onNext = await prisma.meetingAttendance.findMany({ where: { scheduledMeetingId: next.id } });
    expect(onParent.map((a) => a.occurrenceStart)).toEqual([past]);
    expect(onNext.map((a) => a.occurrenceStart)).toEqual([new Date("2026-10-20T15:00:00Z")]);
    expect(await prisma.scheduledMeeting.count({ where: { externalEventId: "evt1", status: { not: "Cancelled" } } })).toBe(1);
  });

  it("adopts a _R split as a continuation: truncates the parent, moves keys at the cut, copies the origin, invites nobody", async () => {
    const { organizer, meeting } = await makeMeeting({ googleEventOrigin: "Created" });
    for (const occurrenceStart of [new Date("2026-10-13T14:00:00Z"), new Date("2026-10-20T14:00:00Z")]) {
      await prisma.meetingAttendance.create({ data: { scheduledMeetingId: meeting.id, userId: organizer.id, occurrenceStart } });
    }
    const split = view({
      id: "evt1_R20261020T140000",
      iCalUID: "split@google.com",
      start: new Date("2026-10-20T16:00:00Z"),
      end: new Date("2026-10-20T17:00:00Z"),
    });

    const out = await apply(meeting.id, read(view(), [], [split]));

    expect(out?.changes.map((c) => c.kind)).toContain("adopt");
    const next = await prisma.scheduledMeeting.findFirstOrThrow({ where: { externalEventId: "evt1_R20261020T140000" } });
    expect(next).toMatchObject({ continuesFromId: meeting.id, googleEventOrigin: "Created", iCalUID: "split@google.com", recurrenceRule: WEEKLY });
    expect((await prisma.scheduledMeeting.findUniqueOrThrow({ where: { id: meeting.id } })).recurrenceRule).toBe("FREQ=WEEKLY;BYDAY=TU;UNTIL=20261020T135959Z");
    expect((await prisma.meetingAttendance.findMany({ where: { scheduledMeetingId: meeting.id } })).map((a) => a.occurrenceStart)).toEqual([new Date("2026-10-13T14:00:00Z")]);
    expect((await prisma.meetingAttendance.findMany({ where: { scheduledMeetingId: next.id } })).map((a) => a.occurrenceStart)).toEqual([new Date("2026-10-20T16:00:00Z")]);
    expect(await prisma.notification.count()).toBe(0);
  });

  it("adopts a split once even when two reconciles race on the same meeting", async () => {
    const { meeting } = await makeMeeting();
    const split = view({ id: "evt1_R20261020T140000", iCalUID: "split@google.com", start: new Date("2026-10-20T16:00:00Z"), end: new Date("2026-10-20T17:00:00Z") });
    const r = read(view(), [], [split]);

    await Promise.all([apply(meeting.id, r), apply(meeting.id, r)]);

    expect(await prisma.scheduledMeeting.count({ where: { externalEventId: "evt1_R20261020T140000" } })).toBe(1);
  });

  it("leaves the series alone when the split was read from a calendar the meeting is not linked through", async () => {
    const { organizer, meeting } = await makeMeeting({ googleEventOrigin: "Created" });
    await prisma.meetingAttendance.create({
      data: { scheduledMeetingId: meeting.id, userId: organizer.id, occurrenceStart: new Date("2026-10-20T14:00:00Z") },
    });
    const planted: DiscoveredSplit = {
      ...view({
        id: "planted",
        iCalUID: "planted@google.com",
        summary: "Not your meeting",
        organizerEmail: "mallory@example.com",
        start: new Date("2026-10-20T16:00:00Z"),
        end: new Date("2026-10-20T17:00:00Z"),
        continuation: { parentEventId: "evt1", cut: new Date("2026-09-01T00:00:00Z") },
      }),
      source: { linkId: "l-mallory", calendarId: "primary" },
    };
    const r = read(view());
    if (r.ok) r.splits = [planted];

    const out = await apply(meeting.id, r);

    expect(out?.changes.map((c) => c.kind)).not.toContain("adopt");
    expect(out?.skipped).toContain("split_wrong_calendar");
    expect(await prisma.scheduledMeeting.findUniqueOrThrow({ where: { id: meeting.id } })).toMatchObject({
      status: "Confirmed",
      recurrenceRule: WEEKLY,
      googlePushPending: false,
    });
    expect(await prisma.scheduledMeeting.count({ where: { continuesFromId: meeting.id } })).toBe(0);
    expect(await prisma.meetingAttendance.count({ where: { scheduledMeetingId: meeting.id } })).toBe(1);
  });

  it("skips adoption when a live row already holds the split id", async () => {
    const { meeting } = await makeMeeting();
    await makeMeeting({ externalEventId: "evt1_R20261020T140000", iCalUID: "other@google.com", recurrenceRule: null });
    const split = view({ id: "evt1_R20261020T140000", start: new Date("2026-10-20T16:00:00Z"), end: new Date("2026-10-20T17:00:00Z") });

    const out = await apply(meeting.id, read(view(), [], [split]));

    expect(out?.changes.map((c) => c.kind)).not.toContain("adopt");
    expect(await prisma.scheduledMeeting.count({ where: { continuesFromId: meeting.id } })).toBe(0);
  });

  it("folds a parent whose whole run the split replaces", async () => {
    const { meeting } = await makeMeeting({ selectedAt: new Date("2026-10-20T14:00:00Z") });
    const split = view({ id: "evt1_R20261020T140000", start: new Date("2026-10-20T16:00:00Z"), end: new Date("2026-10-20T17:00:00Z") });

    await apply(meeting.id, read(view(), [], [split]));

    expect(await prisma.scheduledMeeting.findUniqueOrThrow({ where: { id: meeting.id } })).toMatchObject({ status: "Cancelled", cancelReason: "Folded" });
  });

  it("adds Google guests and removes only the ones it added", async () => {
    const ada = await makeUser({ daliEmail: "ada@example.edu" });
    const grace = await makeUser({ daliEmail: "grace@example.edu" });
    const { meeting } = await makeMeeting({ participantUserIds: [grace.id] });
    const users = new Map([["ada@example.edu", ada.id], ["grace@example.edu", grace.id]]);

    await apply(meeting.id, read(view({ attendeeEmails: ["ada@example.edu", "grace@example.edu"] })), ctx({ usersByEmail: users }));
    let row = await prisma.scheduledMeeting.findUniqueOrThrow({ where: { id: meeting.id } });
    expect(row.participantUserIds.sort()).toEqual([ada.id, grace.id].sort());
    expect(row.googleAddedUserIds).toEqual([ada.id]);

    await apply(meeting.id, read(view({ attendeeEmails: ["lead@example.edu"] })), ctx({ usersByEmail: users }));
    row = await prisma.scheduledMeeting.findUniqueOrThrow({ where: { id: meeting.id } });
    expect(row.participantUserIds).toEqual([grace.id]);
    expect(row.googleAddedUserIds).toEqual([]);
  });

  it("syncs optional guests from Google, remembers the synced set, and prunes them when Google drops the guest", async () => {
    const ada = await makeUser({ daliEmail: "ada@example.edu" });
    const grace = await makeUser({ daliEmail: "grace@example.edu" });
    const { meeting } = await makeMeeting({ participantUserIds: [grace.id] });
    const users = new Map([["ada@example.edu", ada.id], ["grace@example.edu", grace.id]]);
    const both = ["ada@example.edu", "grace@example.edu"];

    await apply(meeting.id, read(view({ attendeeEmails: both, optionalAttendeeEmails: ["ada@example.edu"] })), ctx({ usersByEmail: users }));
    let row = await prisma.scheduledMeeting.findUniqueOrThrow({ where: { id: meeting.id } });
    expect(row.optionalUserIds).toEqual([ada.id]);
    expect(row.googleSnapshot).toEqual({ optionalUserIds: [ada.id] });

    const again = await apply(meeting.id, read(view({ attendeeEmails: both, optionalAttendeeEmails: ["ada@example.edu"] })), ctx({ usersByEmail: users }));
    expect(again?.changes).toEqual([]);

    await prisma.scheduledMeeting.update({ where: { id: meeting.id }, data: { optionalUserIds: [ada.id, grace.id] } });
    await apply(meeting.id, read(view({ attendeeEmails: both, optionalAttendeeEmails: [] })), ctx({ usersByEmail: users }));
    row = await prisma.scheduledMeeting.findUniqueOrThrow({ where: { id: meeting.id } });
    expect(row.optionalUserIds).toEqual([ada.id, grace.id]);
    const conflict = await prisma.googleReconcileLog.findFirst({ where: { scheduledMeetingId: meeting.id, kind: "optional" }, orderBy: { createdAt: "desc" } });
    expect(conflict?.after).toMatchObject({ conflict: "dali_wins" });

    const request = await prisma.meetingExcuseRequest.create({
      data: { scheduledMeetingId: meeting.id, occurrenceStart: START, userId: ada.id, reason: "Away" },
    });
    await apply(meeting.id, read(view({ attendeeEmails: ["grace@example.edu"], optionalAttendeeEmails: [] })), ctx({ usersByEmail: users }));
    row = await prisma.scheduledMeeting.findUniqueOrThrow({ where: { id: meeting.id } });
    expect(row.participantUserIds).toEqual([grace.id]);
    expect(row.optionalUserIds).toEqual([grace.id]);
    expect((await prisma.meetingExcuseRequest.findUniqueOrThrow({ where: { id: request.id } })).state).toBe("Withdrawn");
  });

  it("cancels on a deleted Google event, releases the room holds, and reopens it when the event returns", async () => {
    const { organizer, meeting } = await makeMeeting();
    const room = await prisma.room.create({ data: { name: "Room A" } as never });
    await prisma.roomBooking.create({ data: { roomId: room.id, userId: organizer.id, start: START, end: new Date(START.getTime() + 3_600_000), sourceEventId: "evt1" } });

    const out = await apply(meeting.id, read(view({ status: "cancelled" })));

    expect(out?.cancelledMeeting).toBe(true);
    expect(await prisma.scheduledMeeting.findUniqueOrThrow({ where: { id: meeting.id } })).toMatchObject({ status: "Cancelled", cancelReason: "DeletedInGoogle" });
    expect((await prisma.roomBooking.findFirstOrThrow({ where: { sourceEventId: "evt1" } })).cancelledAt).not.toBeNull();

    await apply(meeting.id, read(view()));
    expect(await prisma.scheduledMeeting.findUniqueOrThrow({ where: { id: meeting.id } })).toMatchObject({ status: "Confirmed", cancelReason: null });
  });

  it("never reopens a folded row", async () => {
    const { meeting } = await makeMeeting({ status: "Cancelled", cancelReason: "Folded" });
    await apply(meeting.id, read(view()));
    expect((await prisma.scheduledMeeting.findUniqueOrThrow({ where: { id: meeting.id } })).status).toBe("Cancelled");
  });

  it("follows a moved one-off with the booking's start time", async () => {
    const host = await makeUser();
    const { meeting } = await makeMeeting({ recurrenceRule: null, selectedAt: new Date("2026-10-20T14:00:00Z") });
    const link = await prisma.bookingLink.create({ data: { ownerId: host.id, slug: "office", title: "Office", durations: [60] } as never });
    const booking = await prisma.booking.create({
      data: { linkId: link.id, scheduledMeetingId: meeting.id, startTime: new Date("2026-10-20T14:00:00Z"), durationMinutes: 60, guestName: "Ada", guestEmail: "g@example.edu", timezone: "America/New_York", status: "Confirmed" } as never,
    });
    const master = view({ recurrence: [], start: new Date("2026-10-22T14:00:00Z"), end: new Date("2026-10-22T15:00:00Z") });

    await apply(meeting.id, read(master));

    expect((await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } })).startTime).toEqual(new Date("2026-10-22T14:00:00Z"));
  });

  it("keeps the whole write inside one transaction: a failing write leaves nothing behind", async () => {
    const { meeting } = await makeMeeting();
    const r = read(view({ summary: "Renamed" }), [instance("2026-10-20T14:00:00.000Z", { status: "cancelled" })]);
    await prisma.$executeRawUnsafe(`ALTER TABLE "GoogleReconcileLog" ADD CONSTRAINT never CHECK ("kind" <> 'exception') NOT VALID`);
    try {
      await expect(apply(meeting.id, r)).rejects.toThrow();
    } finally {
      await prisma.$executeRawUnsafe(`ALTER TABLE "GoogleReconcileLog" DROP CONSTRAINT never`);
    }
    const row = await prisma.scheduledMeeting.findUniqueOrThrow({ where: { id: meeting.id } });
    expect(row.title).toBe("Weekly sync");
    expect(await prisma.meetingException.count({ where: { scheduledMeetingId: meeting.id } })).toBe(0);
  });
});

describe("folding a continuation back into its parent", () => {
  const TRUNCATED = "FREQ=WEEKLY;BYDAY=TU;UNTIL=20261020T135959Z";
  const OCT20 = new Date("2026-10-20T14:00:00Z");
  const OCT27 = new Date("2026-10-27T14:00:00Z");

  async function setup() {
    const { organizer, meeting } = await makeMeeting({ recurrenceRule: TRUNCATED, googleEventOrigin: "Created" });
    const child = await prisma.scheduledMeeting.create({
      data: {
        organizerId: organizer.id,
        title: "Weekly sync",
        durationMinutes: 60,
        scopeType: "UserList",
        participantUserIds: [],
        ownerCalendarEmail: "lead@example.edu",
        selectedAt: OCT20,
        status: "Confirmed",
        recurrenceRule: WEEKLY,
        externalEventId: "evt1_R20261020T140000",
        continuesFromId: meeting.id,
        googleEventOrigin: "Created",
      },
    });
    for (const occurrenceStart of [OCT20, OCT27]) {
      await prisma.meetingAttendance.create({ data: { scheduledMeetingId: child.id, userId: organizer.id, occurrenceStart } });
      await prisma.page.create({
        data: { workspaceType: "Lab", createdById: organizer.id, title: "Note", meetingNoteId: child.id, meetingOccurrenceStart: occurrenceStart },
      });
    }
    const childCtx = (over: Partial<NonNullable<PlanContext["children"]>[number]> = {}) => ({
      id: child.id,
      externalEventId: child.externalEventId,
      selectedAt: OCT20,
      durationMinutes: 60,
      recurrenceRule: WEEKLY,
      googleGone: true,
      hasLiveChild: false,
      keys: [OCT20.getTime(), OCT27.getTime()],
      ...over,
    });
    return { organizer, meeting, child, childCtx };
  }

  it("moves the keys to the parent, re-extends its rule, cancels the continuation as Folded and keeps the notes", async () => {
    const { meeting, child, childCtx } = await setup();

    const out = await apply(meeting.id, read(view()), ctx({ children: [childCtx()], ownKeys: new Set() }));

    expect(out?.changes.map((c) => c.kind)).toContain("fold");
    expect(await prisma.scheduledMeeting.findUniqueOrThrow({ where: { id: child.id } })).toMatchObject({ status: "Cancelled", cancelReason: "Folded" });
    expect((await prisma.scheduledMeeting.findUniqueOrThrow({ where: { id: meeting.id } })).recurrenceRule).toBe(WEEKLY);
    expect((await prisma.meetingAttendance.findMany({ where: { scheduledMeetingId: meeting.id }, orderBy: { occurrenceStart: "asc" } })).map((a) => a.occurrenceStart)).toEqual([OCT20, OCT27]);
    expect(await prisma.meetingAttendance.count({ where: { scheduledMeetingId: child.id } })).toBe(0);
    const pages = await prisma.page.findMany({ where: { meetingNoteId: meeting.id } });
    expect(pages).toHaveLength(2);
    expect(await prisma.page.count({ where: { title: "Note" } })).toBe(2);
    expect(out?.holdMoves).toHaveLength(1);
    expect(out?.holdMoves[0]).toMatchObject({ sourceEventId: "evt1_R20261020T140000", continuationEventId: "evt1" });
  });

  it("undoes a time shift on the way back", async () => {
    const { organizer, meeting, child, childCtx } = await setup();
    await prisma.meetingAttendance.deleteMany({ where: { scheduledMeetingId: child.id } });
    const shifted = [OCT20, OCT27].map((d) => new Date(d.getTime() + 3_600_000));
    for (const occurrenceStart of shifted) await prisma.meetingAttendance.create({ data: { scheduledMeetingId: child.id, userId: organizer.id, occurrenceStart } });
    await prisma.scheduledMeeting.update({ where: { id: child.id }, data: { selectedAt: shifted[0]! } });

    await apply(meeting.id, read(view()), ctx({ children: [childCtx({ selectedAt: shifted[0]!, keys: shifted.map((d) => d.getTime()) })], ownKeys: new Set() }));

    expect((await prisma.meetingAttendance.findMany({ where: { scheduledMeetingId: meeting.id }, orderBy: { occurrenceStart: "asc" } })).map((a) => a.occurrenceStart)).toEqual([OCT20, OCT27]);
  });

  it("leaves everything alone and flags it when a key would collide", async () => {
    const { meeting, child, childCtx } = await setup();

    const out = await apply(meeting.id, read(view()), ctx({ children: [childCtx()], ownKeys: new Set([OCT27.getTime()]) }));

    expect(out?.skipped).toContain("fold_collision");
    expect((await prisma.scheduledMeeting.findUniqueOrThrow({ where: { id: child.id } })).status).toBe("Confirmed");
    expect(await prisma.meetingAttendance.count({ where: { scheduledMeetingId: child.id } })).toBe(2);
  });

  it("does not fold a continuation that Google still has", async () => {
    const { meeting, child, childCtx } = await setup();
    await apply(meeting.id, read(view()), ctx({ children: [childCtx({ googleGone: false })], ownKeys: new Set() }));
    expect((await prisma.scheduledMeeting.findUniqueOrThrow({ where: { id: child.id } })).status).toBe("Confirmed");
  });
});

describe("the live externalEventId index", () => {
  it("refuses a second live row for one Google event but allows it once the first is cancelled", async () => {
    const { meeting } = await makeMeeting();
    await expect(makeMeeting()).rejects.toMatchObject({ code: "P2002" });
    await prisma.scheduledMeeting.update({ where: { id: meeting.id }, data: { status: "Cancelled" } });
    await expect(makeMeeting()).resolves.toBeDefined();
  });

  it("lets any number of rows have no event id", async () => {
    await makeMeeting({ externalEventId: null });
    await expect(makeMeeting({ externalEventId: null })).resolves.toBeDefined();
  });
});

describe("rekeyOccurrences with a from bound", () => {
  it("shifts only keys at and after the bound, leaving past keys alone", async () => {
    const { organizer, meeting } = await makeMeeting();
    const keys = [new Date("2026-10-06T14:00:00Z"), new Date("2026-10-13T14:00:00Z"), new Date("2026-10-20T14:00:00Z")];
    for (const occurrenceStart of keys) {
      await prisma.meetingAttendance.create({ data: { scheduledMeetingId: meeting.id, userId: organizer.id, occurrenceStart } });
    }

    await withEvents((tx) => rekeyOccurrences(meeting.id, { kind: "shift", ms: 3_600_000, from: new Date("2026-10-13T14:00:00Z") }, tx));

    const after = (await prisma.meetingAttendance.findMany({ where: { scheduledMeetingId: meeting.id }, orderBy: { occurrenceStart: "asc" } })).map((a) => a.occurrenceStart.toISOString());
    expect(after).toEqual(["2026-10-06T14:00:00.000Z", "2026-10-13T15:00:00.000Z", "2026-10-20T15:00:00.000Z"]);
  });

  it("shifts everything when no bound is given", async () => {
    const { organizer, meeting } = await makeMeeting();
    await prisma.meetingAttendance.create({ data: { scheduledMeetingId: meeting.id, userId: organizer.id, occurrenceStart: new Date("2026-10-06T14:00:00Z") } });
    await withEvents((tx) => rekeyOccurrences(meeting.id, { kind: "shift", ms: 3_600_000 }, tx));
    expect((await prisma.meetingAttendance.findFirstOrThrow({ where: { scheduledMeetingId: meeting.id } })).occurrenceStart).toEqual(new Date("2026-10-06T15:00:00Z"));
  });
});

describe("the maybe-deleted flag", () => {
  const goneRead = (): GoogleReadResult => ({
    ok: true,
    organizerCopy: null,
    otherCopies: [],
    organizerState: "not_found",
    splits: [],
    windowStart: new Date(NOW.getTime() - 86_400_000),
    windowEnd: new Date(NOW.getTime() + 21 * 86_400_000),
  });
  const failedRead = (): GoogleReadResult => ({ ok: false, error: "slow down" });
  const at = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
  const applyAt = (id: string, r: GoogleReadResult, now: Date) =>
    applyGoogleReconcile({ meetingId: id, runId: "run1", read: r, ctx: ctx(), now, readStatus: { error: r.ok ? null : r.error } });
  const flags = async (id: string) =>
    prisma.scheduledMeeting.findUniqueOrThrow({ where: { id }, select: { status: true, googleMaybeDeletedAt: true, googleMaybeDeletedDismissedAt: true } });
  const visible = async (id: string) => {
    const row = await flags(id);
    return maybeDeletedVisible({ isOrganizer: true, status: row.status, flaggedAt: row.googleMaybeDeletedAt, dismissedAt: row.googleMaybeDeletedDismissedAt });
  };

  it("stamps the flag on a delete-unconfirmed result and leaves the meeting alone", async () => {
    const { meeting } = await makeMeeting({ googleEventOrigin: "Created" });
    const out = await applyAt(meeting.id, goneRead(), NOW);
    expect(out?.notices).toEqual(["delete_unconfirmed"]);
    const row = await flags(meeting.id);
    expect(row.status).toBe("Confirmed");
    expect(row.googleMaybeDeletedAt).toEqual(NOW);
  });

  it("keeps the first stamp while it stays flagged", async () => {
    const { meeting } = await makeMeeting({ googleEventOrigin: "Created" });
    await applyAt(meeting.id, goneRead(), NOW);
    await applyAt(meeting.id, goneRead(), at(30));
    expect((await flags(meeting.id)).googleMaybeDeletedAt).toEqual(NOW);
  });

  it("clears the flag on a good read that no longer raises it", async () => {
    const { meeting } = await makeMeeting({ googleEventOrigin: "Created" });
    await applyAt(meeting.id, goneRead(), NOW);
    await applyAt(meeting.id, read(view()), at(30));
    expect((await flags(meeting.id)).googleMaybeDeletedAt).toBeNull();
  });

  it("leaves the flag alone on a failed read", async () => {
    const { meeting } = await makeMeeting({ googleEventOrigin: "Created" });
    await applyAt(meeting.id, goneRead(), NOW);
    await applyAt(meeting.id, failedRead(), at(30));
    expect((await flags(meeting.id)).googleMaybeDeletedAt).toEqual(NOW);
  });

  it("hides the row after a dismissal until the flag is stamped again", async () => {
    const { meeting } = await makeMeeting({ googleEventOrigin: "Created" });
    await applyAt(meeting.id, goneRead(), NOW);
    expect(await visible(meeting.id)).toBe(true);

    await prisma.scheduledMeeting.update({ where: { id: meeting.id }, data: { googleMaybeDeletedDismissedAt: at(10) } });
    expect(await visible(meeting.id)).toBe(false);

    await applyAt(meeting.id, goneRead(), at(20));
    expect(await visible(meeting.id)).toBe(false);

    await applyAt(meeting.id, read(view()), at(30));
    await applyAt(meeting.id, goneRead(), at(40));
    expect(await visible(meeting.id)).toBe(true);
  });
});
