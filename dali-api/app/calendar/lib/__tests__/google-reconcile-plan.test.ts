import { describe, expect, it } from "vitest";
import {
  exdatesOf,
  normalizeGoogleRule,
  pruneOptional,
  planGoogleReconcile,
  rruleLine,
  splitParentId,
  type CopyRead,
  type DiscoveredSplit,
  type GoogleReadResult,
  type PlanContext,
  type PlanMeeting,
} from "~/calendar/lib/google-reconcile-plan";
import type { GoogleEventView } from "~/calendar/lib/google-event-reads.server";

const NOW = new Date("2026-10-14T16:00:00Z");
const WEEKLY = "FREQ=WEEKLY;BYDAY=TU";
const START = new Date("2026-09-01T14:00:00Z");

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
    organizerEmail: "lead@dali.dartmouth.edu",
    organizerSelf: true,
    creatorEmail: "lead@dali.dartmouth.edu",
    guestsCanModify: false,
    continuation: null,
    attendeeEmails: ["lead@dali.dartmouth.edu"],
    optionalAttendeeEmails: null,
    ...over,
  };
}

function instance(originalIso: string, over: Partial<GoogleEventView> = {}): GoogleEventView {
  const original = new Date(originalIso);
  return view({
    id: `evt1_${originalIso.replace(/[-:]/g, "").replace(".000", "")}`,
    recurrence: [],
    recurringEventId: "evt1",
    originalStart: original,
    start: original,
    end: new Date(original.getTime() + 3_600_000),
    ...over,
  });
}

function meeting(over: Partial<PlanMeeting> = {}): PlanMeeting {
  return {
    id: "m1",
    organizerId: "u-org",
    title: "Weekly sync",
    selectedAt: START,
    durationMinutes: 60,
    recurrenceRule: WEEKLY,
    status: "Confirmed",
    cancelReason: null,
    googleEventOrigin: "Tracked",
    externalEventId: "evt1",
    iCalUID: "evt1@google.com",
    participantUserIds: [],
    optionalUserIds: [],
    googleOptionalSynced: null,
    googleAddedUserIds: [],
    googleOrganizerEmail: "lead@dali.dartmouth.edu",
    organizerCalendarLinkId: "l1",
    organizerCalendarId: null,
    googleSnapshot: null,
    googlePushPending: false,
    exceptions: [],
    ...over,
  };
}

function ctx(over: Partial<PlanContext> = {}): PlanContext {
  return { usersByEmail: new Map(), dataKeys: new Set(), knownExternalIds: new Set(), ...over };
}

function read(
  master: GoogleEventView,
  instances: GoogleEventView[] = [],
  over: Partial<Extract<GoogleReadResult, { ok: true }>> = {},
): GoogleReadResult {
  const organizerCopy: CopyRead = { linkId: "l1", master, instances };
  return {
    ok: true,
    organizerCopy,
    otherCopies: [],
    organizerState: "read",
    splits: [],
    windowStart: new Date(NOW.getTime() - 86_400_000),
    windowEnd: new Date(NOW.getTime() + 21 * 86_400_000),
    ...over,
  };
}

const kinds = (p: ReturnType<typeof planGoogleReconcile>) => p.writes.map((w) => w.kind).filter((k) => k !== "sync_state");
const find = <K extends string>(p: ReturnType<typeof planGoogleReconcile>, kind: K) =>
  p.writes.find((w) => w.kind === kind) as Extract<ReturnType<typeof planGoogleReconcile>["writes"][number], { kind: K }> | undefined;

describe("rule helpers", () => {
  it("picks the RRULE line even when an EXDATE line comes first", () => {
    expect(rruleLine(["EXDATE;TZID=America/New_York:20261020T100000", "RRULE:FREQ=WEEKLY;BYDAY=TU"])).toBe("FREQ=WEEKLY;BYDAY=TU");
    expect(rruleLine(["EXDATE:20261020T140000Z"])).toBeNull();
  });

  it("reads EXDATE in its zone and in UTC", () => {
    const dates = exdatesOf([
      "EXDATE;TZID=America/New_York:20261020T100000,20261117T100000",
      "EXDATE:20261201T150000Z",
    ]);
    expect(dates.map((d) => d.toISOString())).toEqual([
      "2026-10-20T14:00:00.000Z",
      "2026-11-17T15:00:00.000Z",
      "2026-12-01T15:00:00.000Z",
    ]);
  });

  it("turns COUNT into the UNTIL of the last occurrence", () => {
    const n = normalizeGoogleRule("FREQ=WEEKLY;BYDAY=TU;COUNT=3", START)!;
    expect(n.rule).toBe("FREQ=WEEKLY;BYDAY=TU;UNTIL=20260915T140000Z");
    expect(n.last?.toISOString()).toBe("2026-09-15T14:00:00.000Z");
  });

  it("reads the parent id off a split id, including a split of a split", () => {
    expect(splitParentId("evt1_R20261020T140000")).toBe("evt1");
    expect(splitParentId("evt1_R20261020T140000_R20261110T150000")).toBe("evt1_R20261020T140000");
    expect(splitParentId("evt1")).toBeNull();
  });
});

describe("occurrence exceptions from instances", () => {
  it("cancels an occurrence Google reports cancelled", () => {
    const plan = planGoogleReconcile(meeting(), read(view(), [instance("2026-10-20T14:00:00.000Z", { status: "cancelled" })]), ctx(), NOW);
    expect(find(plan, "exception")).toMatchObject({
      originalStart: new Date("2026-10-20T14:00:00Z"),
      cancelled: true,
    });
  });

  it("never cancels an occurrence that has started", () => {
    const plan = planGoogleReconcile(meeting(), read(view(), [instance("2026-10-13T14:00:00.000Z", { status: "cancelled" })]), ctx(), NOW);
    expect(kinds(plan)).toEqual([]);
  });

  it("never cancels or moves an occurrence that holds data", () => {
    const key = new Date("2026-10-20T14:00:00.000Z");
    const withData = ctx({ dataKeys: new Set([key.getTime()]) });
    const cancel = planGoogleReconcile(meeting(), read(view(), [instance(key.toISOString(), { status: "cancelled" })]), withData, NOW);
    const move = planGoogleReconcile(
      meeting(),
      read(view(), [instance(key.toISOString(), { start: new Date("2026-10-21T14:00:00Z"), end: new Date("2026-10-21T15:00:00Z") })]),
      withData,
      NOW,
    );
    expect(kinds(cancel)).toEqual([]);
    expect(kinds(move)).toEqual([]);
  });

  it("does nothing when an occurrence is missing from the instances", () => {
    const plan = planGoogleReconcile(meeting(), read(view(), []), ctx(), NOW);
    expect(kinds(plan)).toEqual([]);
  });

  it("moves an occurrence to its new start and duration", () => {
    const moved = instance("2026-10-20T14:00:00.000Z", {
      start: new Date("2026-10-21T18:00:00Z"),
      end: new Date("2026-10-21T19:30:00Z"),
    });
    const plan = planGoogleReconcile(meeting(), read(view(), [moved]), ctx(), NOW);
    expect(find(plan, "exception")).toEqual({
      kind: "exception",
      originalStart: new Date("2026-10-20T14:00:00Z"),
      overrideStart: new Date("2026-10-21T18:00:00Z"),
      overrideDurationMin: 90,
      cancelled: false,
    });
  });

  it("skips a move DALI already has", () => {
    const moved = instance("2026-10-20T14:00:00.000Z", {
      start: new Date("2026-10-21T18:00:00Z"),
      end: new Date("2026-10-21T19:00:00Z"),
    });
    const m = meeting({
      exceptions: [
        { originalStart: new Date("2026-10-20T14:00:00Z"), overrideStart: new Date("2026-10-21T18:00:00Z"), overrideDurationMin: null, cancelled: false },
      ],
    });
    expect(kinds(planGoogleReconcile(m, read(view(), [moved]), ctx(), NOW))).toEqual([]);
  });

  it("clears an exception when the instance moves back", () => {
    const m = meeting({
      exceptions: [
        { originalStart: new Date("2026-10-20T14:00:00Z"), overrideStart: new Date("2026-10-21T18:00:00Z"), overrideDurationMin: null, cancelled: false },
      ],
    });
    const plan = planGoogleReconcile(m, read(view(), [instance("2026-10-20T14:00:00.000Z")]), ctx(), NOW);
    expect(find(plan, "clear_exception")).toEqual({ kind: "clear_exception", originalStart: new Date("2026-10-20T14:00:00Z") });
  });

  it("clears a cancelled exception on a tracked meeting when Google shows the instance again", () => {
    const m = meeting({
      exceptions: [{ originalStart: new Date("2026-10-20T14:00:00Z"), overrideStart: null, overrideDurationMin: null, cancelled: true }],
    });
    const plan = planGoogleReconcile(m, read(view(), [instance("2026-10-20T14:00:00.000Z")]), ctx(), NOW);
    expect(find(plan, "clear_exception")).toBeDefined();
  });

  it("keeps a DALI cancel on a created meeting when Google still shows the instance", () => {
    const m = meeting({
      googleEventOrigin: "Created",
      exceptions: [{ originalStart: new Date("2026-10-20T14:00:00Z"), overrideStart: null, overrideDurationMin: null, cancelled: true }],
    });
    const plan = planGoogleReconcile(m, read(view(), [instance("2026-10-20T14:00:00.000Z")]), ctx(), NOW);
    expect(find(plan, "clear_exception")).toBeUndefined();
  });

  it("maps EXDATE lines to cancelled exceptions when the RRULE is not the first line", () => {
    const master = view({
      recurrence: ["EXDATE;TZID=America/New_York:20261020T100000", `RRULE:${WEEKLY}`],
    });
    const plan = planGoogleReconcile(meeting(), read(master), ctx(), NOW);
    expect(find(plan, "exception")).toMatchObject({ originalStart: new Date("2026-10-20T14:00:00Z"), cancelled: true });
  });

  it("keeps the wall-clock time across the November clock change", () => {
    const afterDst = instance("2026-11-03T15:00:00.000Z");
    const plan = planGoogleReconcile(meeting(), read(view(), [afterDst]), ctx(), NOW);
    expect(kinds(plan)).toEqual([]);
  });

  it("ignores an instance that is not on DALI's rule", () => {
    const plan = planGoogleReconcile(meeting(), read(view(), [instance("2026-10-21T14:00:00.000Z", { status: "cancelled" })]), ctx(), NOW);
    expect(kinds(plan)).toEqual([]);
    expect(plan.skipped).toContain("unmatched_instance");
  });
});

describe("rule-less tracked rows", () => {
  const oneOff = () => meeting({ recurrenceRule: null, selectedAt: new Date("2026-10-20T14:00:00Z") });

  it("keys the cancel on selectedAt", () => {
    const plan = planGoogleReconcile(oneOff(), read(view(), [instance("2026-10-20T14:00:00.000Z", { status: "cancelled" })]), ctx(), NOW);
    expect(find(plan, "exception")).toMatchObject({ originalStart: new Date("2026-10-20T14:00:00Z"), cancelled: true });
  });

  it("keys a move on selectedAt", () => {
    const moved = instance("2026-10-20T14:00:00.000Z", { start: new Date("2026-10-22T14:00:00Z"), end: new Date("2026-10-22T15:00:00Z") });
    const plan = planGoogleReconcile(oneOff(), read(view(), [moved]), ctx(), NOW);
    expect(find(plan, "exception")).toMatchObject({ overrideStart: new Date("2026-10-22T14:00:00Z") });
  });

  it("does not treat a week it does not hold as its own", () => {
    const plan = planGoogleReconcile(oneOff(), read(view(), [instance("2026-10-27T14:00:00.000Z", { status: "cancelled" })]), ctx(), NOW);
    expect(kinds(plan)).toEqual([]);
  });

  it("follows a non-recurring Google event that moved", () => {
    const m = meeting({ recurrenceRule: null, selectedAt: new Date("2026-10-20T14:00:00Z") });
    const master = view({ recurrence: [], start: new Date("2026-10-22T14:00:00Z"), end: new Date("2026-10-22T15:00:00Z") });
    const plan = planGoogleReconcile(m, read(master), ctx(), NOW);
    expect(find(plan, "exception")).toMatchObject({ originalStart: new Date("2026-10-20T14:00:00Z"), overrideStart: new Date("2026-10-22T14:00:00Z") });
  });
});

describe("cancel and reopen", () => {
  it("cancels only on an explicit cancelled from the organizer copy", () => {
    const plan = planGoogleReconcile(meeting(), read(view({ status: "cancelled" })), ctx(), NOW);
    expect(kinds(plan)).toEqual(["cancel"]);
    expect(plan.notices).toEqual(["cancelled_in_google"]);
  });

  it("only flags the organizer when the cancelled copy is an attendee's", () => {
    const attendee: CopyRead = { linkId: "l2", master: view({ status: "cancelled" }), instances: [] };
    const r: GoogleReadResult = { ...(read(view()) as Extract<GoogleReadResult, { ok: true }>), organizerCopy: null, otherCopies: [attendee], organizerState: "unreadable" };
    const plan = planGoogleReconcile(meeting(), r, ctx(), NOW);
    expect(kinds(plan)).toEqual([]);
    expect(plan.notices).toEqual(["delete_unconfirmed"]);
  });

  it("flags rather than cancels when the organizer copy 404s and nothing else is readable", () => {
    const r: GoogleReadResult = { ...(read(view()) as Extract<GoogleReadResult, { ok: true }>), organizerCopy: null, otherCopies: [], organizerState: "not_found" };
    const plan = planGoogleReconcile(meeting(), r, ctx(), NOW);
    expect(kinds(plan)).toEqual([]);
    expect(plan.notices).toEqual(["delete_unconfirmed"]);
  });

  it("does not flag a 404 on the organizer copy when an attendee copy still shows the event", () => {
    const attendee: CopyRead = { linkId: "l2", master: view(), instances: [] };
    const r: GoogleReadResult = { ...(read(view()) as Extract<GoogleReadResult, { ok: true }>), organizerCopy: null, otherCopies: [attendee], organizerState: "not_found" };
    expect(planGoogleReconcile(meeting(), r, ctx(), NOW).notices).toEqual([]);
  });

  it("does not cancel a one-off that has started", () => {
    const m = meeting({ recurrenceRule: null, selectedAt: new Date("2026-10-14T15:00:00Z") });
    const plan = planGoogleReconcile(m, read(view({ status: "cancelled", recurrence: [] })), ctx(), NOW);
    expect(kinds(plan)).toEqual([]);
    expect(plan.notices).toEqual(["delete_unconfirmed"]);
  });

  it("reopens a row cancelled because Google deleted it once the event is back", () => {
    const m = meeting({ status: "Cancelled", cancelReason: "DeletedInGoogle" });
    expect(kinds(planGoogleReconcile(m, read(view()), ctx(), NOW))).toEqual(["reopen"]);
  });

  it("never reopens a folded, stopped or DALI-cancelled row", () => {
    for (const cancelReason of ["Folded", "Stopped", "CancelledInDali", null] as const) {
      const m = meeting({ status: "Cancelled", cancelReason });
      expect(kinds(planGoogleReconcile(m, read(view()), ctx(), NOW))).toEqual([]);
    }
  });

  it("does nothing for an already cancelled row when Google still shows it cancelled", () => {
    const m = meeting({ status: "Cancelled", cancelReason: "DeletedInGoogle" });
    expect(planGoogleReconcile(m, read(view({ status: "cancelled" })), ctx(), NOW).writes).toEqual([]);
  });
});

describe("title", () => {
  it("takes a changed title", () => {
    const plan = planGoogleReconcile(meeting(), read(view({ summary: "Renamed" })), ctx(), NOW);
    expect(find(plan, "fields")?.data).toEqual({ title: "Renamed" });
  });

  it("never writes an empty title", () => {
    for (const summary of ["", "   ", null]) {
      const plan = planGoogleReconcile(meeting(), read(view({ summary })), ctx(), NOW);
      expect(find(plan, "fields")).toBeUndefined();
    }
  });
});

describe("organizer email", () => {
  it("stores the organizer as Google gives it", () => {
    const plan = planGoogleReconcile(meeting({ googleOrganizerEmail: null }), read(view({ organizerEmail: "someone@dali.dartmouth.edu" })), ctx(), NOW);
    expect(find(plan, "fields")?.data).toEqual({ googleOrganizerEmail: "someone@dali.dartmouth.edu" });
  });

  it("stores a calendar id as the organizer for a general calendar event and still cancels from that copy", () => {
    const calendarId = "dali-general@group.calendar.google.com";
    const master = view({ organizerEmail: calendarId, creatorEmail: "core@dali.dartmouth.edu", status: "cancelled" });
    const plan = planGoogleReconcile(meeting({ googleOrganizerEmail: null }), read(master), ctx(), NOW);
    expect(kinds(plan)).toEqual(["cancel"]);
    const live = planGoogleReconcile(meeting({ googleOrganizerEmail: null }), read({ ...master, status: "confirmed" }), ctx(), NOW);
    expect(find(live, "fields")?.data).toEqual({ googleOrganizerEmail: calendarId });
  });
});

describe("series time and rule changes", () => {
  it("cuts a continuation at the first future occurrence and leaves past weeks alone", () => {
    const master = view({
      recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=TU"],
      start: new Date("2026-09-01T15:00:00Z"),
      end: new Date("2026-09-01T16:00:00Z"),
    });
    const plan = planGoogleReconcile(meeting(), read(master), ctx(), NOW);
    const cut = find(plan, "continue")!;
    expect(cut.cut).toEqual(new Date("2026-10-20T14:00:00Z"));
    expect(cut.parentRule).toBe("FREQ=WEEKLY;BYDAY=TU;UNTIL=20261020T135959Z");
    expect(cut.continuation.selectedAt.getTime()).toBeGreaterThanOrEqual(new Date("2026-10-20T10:00:00Z").getTime());
    expect(cut.continuation.externalEventId).toBe("evt1");
    expect(cut.shiftMs).toBe(cut.continuation.selectedAt.getTime() - cut.cut.getTime());
    expect(plan.writes.some((w) => w.kind === "exception")).toBe(false);
  });

  it("keys the first new occurrence by the Eastern wall clock", () => {
    const master = view({ start: new Date("2026-09-01T16:00:00Z"), end: new Date("2026-09-01T17:00:00Z") });
    const cut = find(planGoogleReconcile(meeting(), read(master), ctx(), NOW), "continue")!;
    expect(cut.continuation.selectedAt.toISOString()).toBe("2026-10-20T16:00:00.000Z");
    expect(cut.shiftMs).toBe(2 * 3_600_000);
  });

  it("restarts in place when every occurrence is still ahead", () => {
    const m = meeting({ selectedAt: new Date("2026-10-20T14:00:00Z") });
    const master = view({ start: new Date("2026-10-20T16:00:00Z"), end: new Date("2026-10-20T17:00:00Z") });
    const plan = planGoogleReconcile(m, read(master), ctx(), NOW);
    expect(find(plan, "restart_in_place")).toMatchObject({
      selectedAt: new Date("2026-10-20T16:00:00Z"),
      from: new Date("2026-10-20T14:00:00Z"),
      shiftMs: 2 * 3_600_000,
    });
    expect(find(plan, "continue")).toBeUndefined();
  });

  it("changes the rule in place when only the end changed", () => {
    const master = view({ recurrence: [`RRULE:${WEEKLY};UNTIL=20261201T150000Z`] });
    const plan = planGoogleReconcile(meeting(), read(master), ctx(), NOW);
    expect(find(plan, "fields")?.data).toEqual({ recurrenceRule: `${WEEKLY};UNTIL=20261201T150000Z` });
    expect(find(plan, "continue")).toBeUndefined();
  });

  it("refuses to shorten a series past an occurrence that holds data", () => {
    const master = view({ recurrence: [`RRULE:${WEEKLY};UNTIL=20260915T140000Z`] });
    const data = ctx({ dataKeys: new Set([new Date("2026-10-06T14:00:00Z").getTime()]) });
    const plan = planGoogleReconcile(meeting(), read(master), data, NOW);
    expect(find(plan, "fields")).toBeUndefined();
    expect(plan.skipped).toContain("shortens_past_data");
  });

  it("makes no change when nothing differs", () => {
    expect(kinds(planGoogleReconcile(meeting(), read(view()), ctx(), NOW))).toEqual([]);
  });

  it("skips an all-day series, an RDATE series and a series in another zone", () => {
    const allDay = planGoogleReconcile(meeting(), read(view({ allDay: true })), ctx(), NOW);
    const rdate = planGoogleReconcile(meeting(), read(view({ recurrence: [`RRULE:${WEEKLY}`, "RDATE:20261111T150000Z"] })), ctx(), NOW);
    const zone = planGoogleReconcile(meeting(), read(view({ timeZone: "Europe/London" })), ctx(), NOW);
    expect(allDay.skipped).toEqual(["all_day"]);
    expect(rdate.skipped).toEqual(["rdate"]);
    expect(zone.skipped).toEqual(["time_zone"]);
    for (const p of [allDay, rdate, zone]) expect(kinds(p)).toEqual([]);
  });
});

describe("new _R series", () => {
  const OWN = { linkId: "l1", calendarId: "primary" };
  const split = (over: Partial<DiscoveredSplit> = {}): DiscoveredSplit => ({
    ...view({
      id: "evt1_R20261020T140000",
      iCalUID: "evt1_R20261020T140000@google.com",
      start: new Date("2026-10-20T16:00:00Z"),
      end: new Date("2026-10-20T17:00:00Z"),
    }),
    source: OWN,
    ...over,
  });

  it("adopts a split as a continuation cut at the split stamp", () => {
    const master = view({ recurrence: [`RRULE:${WEEKLY};UNTIL=20261019T235959Z`] });
    const plan = planGoogleReconcile(meeting(), read(master, [], { splits: [split()] }), ctx(), NOW);
    const adopt = find(plan, "adopt")!;
    expect(adopt.parentExternalId).toBe("evt1");
    expect(adopt.cut).toEqual(new Date("2026-10-20T14:00:00Z"));
    expect(adopt.parentRule).toBe("FREQ=WEEKLY;BYDAY=TU;UNTIL=20261020T135959Z");
    expect(adopt.shiftMs).toBe(2 * 3_600_000);
    expect(adopt.continuation).toMatchObject({ externalEventId: "evt1_R20261020T140000", recurrenceRule: WEEKLY });
  });

  it("leaves a parent rule alone when it already ended before the cut", () => {
    const ended = `${WEEKLY};UNTIL=20261006T235959Z`;
    const master = view({ recurrence: [`RRULE:${ended}`] });
    const plan = planGoogleReconcile(meeting({ recurrenceRule: ended }), read(master, [], { splits: [split()] }), ctx(), NOW);
    expect(find(plan, "adopt")!.parentRule).toBe(ended);
  });

  describe("a continuation inserted by a tracked following edit", () => {
    const CUT = new Date("2026-10-20T14:00:00Z");
    const inserted = (over: Partial<DiscoveredSplit> = {}): DiscoveredSplit => ({
      ...view({
        id: "newevt",
        iCalUID: "newevt@google.com",
        start: new Date("2026-10-20T16:00:00Z"),
        end: new Date("2026-10-20T17:00:00Z"),
        continuation: { parentEventId: "evt1", cut: CUT },
      }),
      source: OWN,
      ...over,
    });

    it.each([
      ["another calendar link", { source: { linkId: "l-other", calendarId: "primary" } }, {}, "split_wrong_calendar"],
      ["another calendar on the same link", { source: { linkId: "l1", calendarId: "side@group.calendar.google.com" } }, {}, "split_wrong_calendar"],
      ["a meeting with no stored link", {}, { organizerCalendarLinkId: null }, "split_wrong_calendar"],
      ["someone who is not the stored organizer", { organizerEmail: "mallory@gmail.com" }, {}, "split_wrong_organizer"],
      ["an event with no organizer", { organizerEmail: null }, {}, "split_wrong_organizer"],
    ])("is ignored, with the reason recorded, when it comes from %s", (_label, over, meetingOver, reason) => {
      const plan = planGoogleReconcile(meeting(meetingOver), read(view(), [], { splits: [inserted(over)] }), ctx(), NOW);
      expect(kinds(plan)).toEqual([]);
      expect(plan.skipped).toEqual([reason]);
    });

    it("cannot empty the parent from another calendar by naming a cut before its first occurrence", () => {
      const planted = inserted({
        continuation: { parentEventId: "evt1", cut: new Date("2026-01-01T00:00:00Z") },
        organizerEmail: "mallory@gmail.com",
        source: { linkId: "l-mallory", calendarId: "primary" },
      });
      const plan = planGoogleReconcile(meeting(), read(view(), [], { splits: [planted] }), ctx(), NOW);
      expect(find(plan, "adopt")).toBeUndefined();
      expect(find(plan, "sync_state")!.pushPending).toBe(false);
    });

    it("is not adopted on the word of a guest's copy when the meeting has no stored organizer", () => {
      const guestRead = read(view({ organizerSelf: true }), [], { splits: [inserted()] });
      if (guestRead.ok) guestRead.organizerCopy!.linkId = "l-guest";
      const plan = planGoogleReconcile(meeting({ googleOrganizerEmail: null }), guestRead, ctx(), NOW);
      expect(find(plan, "adopt")).toBeUndefined();
      expect(plan.skipped).toContain("split_wrong_organizer");
    });

    it("is adopted for a meeting with no stored organizer when its own link's copy names the same organizer", () => {
      const plan = planGoogleReconcile(meeting({ googleOrganizerEmail: null }), read(view(), [], { splits: [inserted()] }), ctx(), NOW);
      expect(find(plan, "adopt")!.continuation.externalEventId).toBe("newevt");
    });

    it("is adopted from a named calendar the meeting is linked through", () => {
      const cal = "side@group.calendar.google.com";
      const plan = planGoogleReconcile(
        meeting({ organizerCalendarId: cal }),
        read(view(), [], { splits: [inserted({ source: { linkId: "l1", calendarId: cal } })] }),
        ctx(),
        NOW,
      );
      expect(find(plan, "adopt")).toBeDefined();
    });

    it("is adopted under the parent it names, cut where the edit cut it, though its id carries no _R suffix", () => {
      const plan = planGoogleReconcile(meeting(), read(view(), [], { splits: [inserted()] }), ctx(), NOW);
      const adopt = find(plan, "adopt")!;
      expect(adopt.parentExternalId).toBe("evt1");
      expect(adopt.cut).toEqual(CUT);
      expect(adopt.parentRule).toBe("FREQ=WEEKLY;BYDAY=TU;UNTIL=20261020T135959Z");
      expect(adopt.shiftMs).toBe(2 * 3_600_000);
      expect(adopt.continuation).toMatchObject({ externalEventId: "newevt", iCalUID: "newevt@google.com", recurrenceRule: WEEKLY });
    });

    it("is not adopted twice once a live row holds it, or when it was cancelled", () => {
      const known = planGoogleReconcile(meeting(), read(view(), [], { splits: [inserted()] }), ctx({ knownExternalIds: new Set(["newevt"]) }), NOW);
      const gone = planGoogleReconcile(meeting(), read(view(), [], { splits: [inserted({ status: "cancelled" })] }), ctx(), NOW);
      expect(find(known, "adopt")).toBeUndefined();
      expect(find(gone, "adopt")).toBeUndefined();
    });

    it("is ignored when it names a parent this meeting isn't", () => {
      const stray = inserted({ continuation: { parentEventId: "other", cut: CUT } });
      expect(find(planGoogleReconcile(meeting(), read(view(), [], { splits: [stray] }), ctx(), NOW), "adopt")).toBeUndefined();
    });
  });

  it("ignores a split read from a calendar the meeting is not linked through", () => {
    const plan = planGoogleReconcile(meeting(), read(view(), [], { splits: [split({ source: { linkId: "l-other", calendarId: "primary" } })] }), ctx(), NOW);
    expect(find(plan, "adopt")).toBeUndefined();
    expect(plan.skipped).toEqual(["split_wrong_calendar"]);
  });

  it("skips a split a live row already holds, and a cancelled one", () => {
    const known = planGoogleReconcile(meeting(), read(view(), [], { splits: [split()] }), ctx({ knownExternalIds: new Set(["evt1_R20261020T140000"]) }), NOW);
    const gone = planGoogleReconcile(meeting(), read(view(), [], { splits: [split({ status: "cancelled" })] }), ctx(), NOW);
    expect(find(known, "adopt")).toBeUndefined();
    expect(find(gone, "adopt")).toBeUndefined();
  });

  it("adopts a split of a split on top of the first", () => {
    const second = split({
      id: "evt1_R20261020T140000_R20261110T150000",
      iCalUID: "x@google.com",
      start: new Date("2026-11-10T15:00:00Z"),
      end: new Date("2026-11-10T16:00:00Z"),
    });
    const plan = planGoogleReconcile(meeting(), read(view(), [], { splits: [second, split()] }), ctx(), NOW);
    const adopts = plan.writes.filter((w) => w.kind === "adopt") as Extract<(typeof plan.writes)[number], { kind: "adopt" }>[];
    expect(adopts.map((a) => a.continuation.externalEventId)).toEqual(["evt1_R20261020T140000", "evt1_R20261020T140000_R20261110T150000"]);
    expect(adopts[1]!.parentExternalId).toBe("evt1_R20261020T140000");
    expect(adopts[1]!.cut).toEqual(new Date("2026-11-10T17:00:00Z"));
  });

  it("marks the parent empty when the split replaces its whole run", () => {
    const m = meeting({ selectedAt: new Date("2026-10-20T14:00:00Z") });
    const adopt = find(planGoogleReconcile(m, read(view(), [], { splits: [split()] }), ctx(), NOW), "adopt")!;
    expect(adopt.parentRule).toBeNull();
  });

  it("ignores a split whose parent is not in this lineage", () => {
    const stray = split({ id: "other_R20261020T140000" });
    expect(find(planGoogleReconcile(meeting(), read(view(), [], { splits: [stray] }), ctx(), NOW), "adopt")).toBeUndefined();
  });
});

describe("tracked guests", () => {
  const users = new Map([
    ["ada@dali.dartmouth.edu", "u-ada"],
    ["grace@dali.dartmouth.edu", "u-grace"],
  ]);

  it("adds guests that match DALI users and skips the organizer", () => {
    const master = view({ attendeeEmails: ["ada@dali.dartmouth.edu", "nobody@example.com"] });
    const plan = planGoogleReconcile(meeting(), read(master), ctx({ usersByEmail: new Map([...users, ["lead@dali.dartmouth.edu", "u-org"]]) }), NOW);
    expect(find(plan, "guests")).toEqual({ kind: "guests", add: ["u-ada"], remove: [] });
  });

  it("removes only people who were added from Google", () => {
    const m = meeting({ participantUserIds: ["u-ada", "u-grace"], googleAddedUserIds: ["u-ada"] });
    const master = view({ attendeeEmails: ["grace@dali.dartmouth.edu"] });
    const plan = planGoogleReconcile(m, read(master), ctx({ usersByEmail: users }), NOW);
    expect(find(plan, "guests")).toEqual({ kind: "guests", add: [], remove: ["u-ada"] });
  });

  it("never removes from a hidden or empty guest list", () => {
    const m = meeting({ participantUserIds: ["u-ada"], googleAddedUserIds: ["u-ada"] });
    for (const attendeeEmails of [null, []]) {
      const plan = planGoogleReconcile(m, read(view({ attendeeEmails })), ctx({ usersByEmail: users }), NOW);
      expect(find(plan, "guests")).toBeUndefined();
    }
  });

  it("takes no guest changes from a copy that is not the organizer's", () => {
    const a: CopyRead = { linkId: "l2", master: view({ attendeeEmails: ["ada@dali.dartmouth.edu"] }), instances: [] };
    const b: CopyRead = { linkId: "l3", master: view({ attendeeEmails: ["ada@dali.dartmouth.edu"] }), instances: [] };
    const r: GoogleReadResult = { ...(read(view()) as Extract<GoogleReadResult, { ok: true }>), organizerCopy: null, otherCopies: [a, b], organizerState: "unreadable" };
    const plan = planGoogleReconcile(meeting({ participantUserIds: [] }), r, ctx({ usersByEmail: users }), NOW);
    expect(find(plan, "guests")).toBeUndefined();
  });

  it("leaves a created meeting's guest list to DALI", () => {
    const plan = planGoogleReconcile(meeting({ googleEventOrigin: "Created" }), read(view({ attendeeEmails: ["ada@dali.dartmouth.edu"] })), ctx({ usersByEmail: users }), NOW);
    expect(find(plan, "guests")).toBeUndefined();
  });
});

describe("trusting a copy", () => {
  it("applies nothing from a single attendee copy", () => {
    const only: CopyRead = { linkId: "l2", master: view({ summary: "Renamed" }), instances: [] };
    const r: GoogleReadResult = { ...(read(view()) as Extract<GoogleReadResult, { ok: true }>), organizerCopy: null, otherCopies: [only], organizerState: "unreadable" };
    const plan = planGoogleReconcile(meeting(), r, ctx(), NOW);
    expect(plan.writes).toEqual([]);
    expect(plan.skipped).toContain("no_trusted_copy");
  });

  it("applies time and title from attendee copies that agree with each other", () => {
    const a: CopyRead = { linkId: "l2", master: view({ summary: "Renamed" }), instances: [] };
    const b: CopyRead = { linkId: "l3", master: view({ summary: "Renamed" }), instances: [] };
    const r: GoogleReadResult = { ...(read(view()) as Extract<GoogleReadResult, { ok: true }>), organizerCopy: null, otherCopies: [a, b], organizerState: "unreadable" };
    expect(find(planGoogleReconcile(meeting(), r, ctx(), NOW), "fields")?.data).toEqual({ title: "Renamed" });
  });

  it("does nothing on a failed read", () => {
    expect(planGoogleReconcile(meeting(), { ok: false, error: "x" }, ctx(), NOW).writes).toEqual([]);
  });
});

describe("created meetings: three-way compare with the last-synced snapshot", () => {
  const snap = { startIso: START.toISOString(), durationMinutes: 60, rule: WEEKLY, title: "Weekly sync" };
  const created = (over: Partial<PlanMeeting> = {}) => meeting({ googleEventOrigin: "Created", googleSnapshot: snap, ...over });

  it("takes Google when only Google changed", () => {
    const plan = planGoogleReconcile(created(), read(view({ summary: "From Google" })), ctx(), NOW);
    expect(find(plan, "fields")?.data).toEqual({ title: "From Google" });
    expect(plan.notices).toEqual([]);
    expect(find(plan, "sync_state")).toMatchObject({ pushPending: false, snapshot: { title: "From Google" } });
  });

  it("marks a push pending and keeps the DALI value when only DALI changed", () => {
    const plan = planGoogleReconcile(created({ title: "From DALI" }), read(view()), ctx(), NOW);
    expect(find(plan, "fields")).toBeUndefined();
    expect(find(plan, "sync_state")).toMatchObject({ pushPending: true, snapshot: { title: "Weekly sync" } });
  });

  it("takes Google and tells the organizer when both changed", () => {
    const plan = planGoogleReconcile(created({ title: "From DALI" }), read(view({ summary: "From Google" })), ctx(), NOW);
    expect(find(plan, "fields")?.data).toEqual({ title: "From Google" });
    expect(plan.notices).toEqual(["google_conflict"]);
  });

  it("takes Google when there is no snapshot yet and the values differ", () => {
    const plan = planGoogleReconcile(created({ googleSnapshot: null }), read(view({ summary: "From Google" })), ctx(), NOW);
    expect(find(plan, "fields")?.data).toEqual({ title: "From Google" });
    expect(plan.notices).toEqual([]);
  });

  it("starts a snapshot from Google when nothing differs", () => {
    const plan = planGoogleReconcile(created({ googleSnapshot: null }), read(view()), ctx(), NOW);
    expect(find(plan, "sync_state")?.snapshot).toEqual(snap);
  });

  it("cuts a continuation for a Google-only series time change", () => {
    const master = view({ start: new Date("2026-09-01T15:00:00Z"), end: new Date("2026-09-01T16:00:00Z") });
    expect(find(planGoogleReconcile(created(), read(master), ctx(), NOW), "continue")).toBeDefined();
  });

  it("waits to push a DALI-only time change instead of overwriting it", () => {
    const m = created({ selectedAt: new Date("2026-09-01T15:00:00Z"), googlePushPending: false });
    const plan = planGoogleReconcile(m, read(view()), ctx(), NOW);
    expect(find(plan, "continue")).toBeUndefined();
    expect(find(plan, "restart_in_place")).toBeUndefined();
    expect(find(plan, "sync_state")).toMatchObject({ pushPending: true });
  });

  it("keeps a tracked meeting on Google's values without a snapshot", () => {
    const plan = planGoogleReconcile(meeting(), read(view({ summary: "From Google" })), ctx(), NOW);
    expect(find(plan, "fields")?.data).toEqual({ title: "From Google" });
    expect(find(plan, "sync_state")?.snapshot).toBeNull();
  });
});

describe("folding a continuation back after Google rejoins a split", () => {
  const TRUNCATED = "FREQ=WEEKLY;BYDAY=TU;UNTIL=20261020T135959Z";
  const parent = (over: Partial<PlanMeeting> = {}) => meeting({ recurrenceRule: TRUNCATED, ...over });
  const at = (iso: string) => new Date(iso).getTime();
  const child = (over: Partial<NonNullable<PlanContext["children"]>[number]> = {}) => ({
    id: "k1",
    externalEventId: "evt1_R20261020T140000",
    selectedAt: new Date("2026-10-20T14:00:00Z"),
    durationMinutes: 60,
    recurrenceRule: WEEKLY,
    googleGone: true,
    hasLiveChild: false,
    keys: [at("2026-10-20T14:00:00Z"), at("2026-10-27T14:00:00Z")],
    ...over,
  });
  const run = (c: ReturnType<typeof child>, extra: Partial<PlanContext> = {}, m = parent()) =>
    planGoogleReconcile(m, read(view()), ctx({ children: [c], ownKeys: new Set([at("2026-10-13T14:00:00Z")]), ...extra }), NOW);

  it("moves the continuation's keys to the parent, re-extends the rule to Google's and folds it", () => {
    const plan = run(child());
    expect(find(plan, "fields")?.data).toEqual({ recurrenceRule: WEEKLY });
    expect(find(plan, "fold")).toMatchObject({
      childId: "k1",
      unshiftMs: 0,
      parentRule: WEEKLY,
      childExternalId: "evt1_R20261020T140000",
      start: new Date("2026-10-20T14:00:00Z"),
      end: new Date("2026-10-20T15:00:00Z"),
    });
    expect(plan.skipped).toEqual([]);
  });

  it("undoes a time shift the split carried", () => {
    const plan = run(child({ selectedAt: new Date("2026-10-20T15:00:00Z"), keys: [at("2026-10-20T15:00:00Z"), at("2026-10-27T15:00:00Z")] }));
    expect(find(plan, "fold")).toMatchObject({ unshiftMs: -3_600_000, start: new Date("2026-10-20T14:00:00Z") });
  });

  it("does nothing while the continuation still exists in Google", () => {
    expect(find(run(child({ googleGone: false })), "fold")).toBeUndefined();
  });

  it("flags instead of folding when a key would collide with one the parent already has", () => {
    const plan = run(child(), { ownKeys: new Set([at("2026-10-27T14:00:00Z")]) });
    expect(find(plan, "fold")).toBeUndefined();
    expect(plan.skipped).toContain("fold_collision");
  });

  it("flags instead of folding when a key would land off the parent's rule", () => {
    const plan = run(child({ keys: [at("2026-10-20T14:00:00Z"), at("2026-10-28T14:00:00Z")] }));
    expect(find(plan, "fold")).toBeUndefined();
    expect(plan.skipped).toContain("fold_off_rule");
  });

  it("flags instead of folding when Google's rule ends before the continuation does", () => {
    const master = view({ recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=TU;UNTIL=20261101T000000Z"] });
    const plan = planGoogleReconcile(parent(), read(master), ctx({ children: [child()], ownKeys: new Set() }), NOW);
    expect(find(plan, "fold")).toBeUndefined();
    expect(plan.skipped).toContain("fold_not_covered");
  });

  it("flags instead of folding when the parent's own shape changed or the continuation has a continuation", () => {
    const moved = view({ start: new Date("2026-09-01T15:00:00Z"), end: new Date("2026-09-01T16:00:00Z") });
    const changed = planGoogleReconcile(parent(), read(moved), ctx({ children: [child()], ownKeys: new Set() }), NOW);
    expect(find(changed, "fold")).toBeUndefined();
    expect(changed.skipped).toContain("fold_parent_changed");
    expect(run(child({ hasLiveChild: true })).skipped).toContain("fold_not_ready");
  });

  it("folds a continuation with no keys", () => {
    expect(find(run(child({ keys: [] })), "fold")).toBeDefined();
  });
});

describe("tracked optional guests", () => {
  const users = new Map([
    ["lead@dali.dartmouth.edu", "u-org"],
    ["ada@dali.dartmouth.edu", "u-ada"],
    ["grace@dali.dartmouth.edu", "u-grace"],
  ]);
  const both = ["lead@dali.dartmouth.edu", "ada@dali.dartmouth.edu", "grace@dali.dartmouth.edu"];
  const plan = (m: Partial<PlanMeeting>, optional: string[] | null) =>
    planGoogleReconcile(
      meeting({ participantUserIds: ["u-ada", "u-grace"], ...m }),
      read(view({ attendeeEmails: both, optionalAttendeeEmails: optional })),
      ctx({ usersByEmail: users }),
      NOW,
    );

  it("takes Google's optional guests on the first sync, never the organizer", () => {
    const p = plan({}, ["ada@dali.dartmouth.edu", "lead@dali.dartmouth.edu", "nobody@example.com"]);
    expect(find(p, "optional")).toEqual({ kind: "optional", optionalUserIds: ["u-ada"], synced: ["u-ada"], conflict: false });
  });

  it("takes a change made only in Google", () => {
    const p = plan({ optionalUserIds: ["u-ada"], googleOptionalSynced: ["u-ada"] }, ["grace@dali.dartmouth.edu"]);
    expect(find(p, "optional")).toEqual({ kind: "optional", optionalUserIds: ["u-grace"], synced: ["u-grace"], conflict: false });
  });

  it("keeps a change made only in DALI", () => {
    const p = plan({ optionalUserIds: ["u-grace"], googleOptionalSynced: ["u-ada"] }, ["ada@dali.dartmouth.edu"]);
    expect(find(p, "optional")).toBeUndefined();
  });

  it("lets DALI win when both sides changed, and flags it", () => {
    const p = plan({ optionalUserIds: ["u-grace"], googleOptionalSynced: [] }, ["ada@dali.dartmouth.edu"]);
    expect(find(p, "optional")).toEqual({ kind: "optional", optionalUserIds: ["u-grace"], synced: ["u-ada"], conflict: true });
  });

  it("records the synced set when both sides made the same change", () => {
    const p = plan({ optionalUserIds: ["u-ada"], googleOptionalSynced: [] }, ["ada@dali.dartmouth.edu"]);
    expect(find(p, "optional")).toEqual({ kind: "optional", optionalUserIds: ["u-ada"], synced: ["u-ada"], conflict: false });
  });

  it("writes nothing once both sides agree with the last sync", () => {
    expect(find(plan({ optionalUserIds: ["u-ada"], googleOptionalSynced: ["u-ada"] }, ["ada@dali.dartmouth.edu"]), "optional")).toBeUndefined();
  });

  it("ignores events whose guest list Google hides, and created events", () => {
    expect(find(plan({}, null), "optional")).toBeUndefined();
    expect(find(plan({ googleEventOrigin: "Created" }, ["ada@dali.dartmouth.edu"]), "optional")).toBeUndefined();
  });
});

describe("pruneOptional", () => {
  it("keeps only invited guests other than the organizer, once each", () => {
    expect(pruneOptional(["u-ada", "u-ada", "u-org", "u-gone"], ["u-ada", "u-org"], "u-org")).toEqual(["u-ada"]);
  });
});
