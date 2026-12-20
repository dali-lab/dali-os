import { revokedLinkIds } from "~/calendar/lib/google-read-error";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    userCalendarLink: { findMany: vi.fn() },
    scheduledMeeting: { findMany: vi.fn() },
    googleSyncCursor: { findUnique: vi.fn(), upsert: vi.fn() },
  },
}));
vi.mock("~/calendar/lib/fake-gcal.server", () => ({ fakeGcalEnabled: () => false, FAKE_GCAL_TOKEN: "fake" }));
vi.mock("~/calendar/lib/google-event-reads.server", async () => {
  const actual = await vi.importActual<typeof import("~/calendar/lib/google-event-reads.server")>("~/calendar/lib/google-event-reads.server");
  return { ...actual, readEventForLink: vi.fn(), readInstancesForLink: vi.fn(), readCalendarChanges: vi.fn() };
});

import { prisma } from "~/lib/db.server";
import {
  GoogleReadError,
  readCalendarChanges,
  readEventForLink,
  readInstancesForLink,
  toGoogleEventView,
  classifyGoogleFailure,
  type GoogleEventView,
} from "~/calendar/lib/google-event-reads.server";
import {
  discoverCalendarChanges,
  isOrganizerCopy,
  orderReaderCandidates,
  readGoogleForMeeting,
  type ReaderMeeting,
} from "~/calendar/lib/google-reconcile-read.server";

const db = prisma as unknown as {
  userCalendarLink: { findMany: ReturnType<typeof vi.fn> };
  scheduledMeeting: { findMany: ReturnType<typeof vi.fn> };
  googleSyncCursor: { findUnique: ReturnType<typeof vi.fn>; upsert: ReturnType<typeof vi.fn> };
};
const mockEvent = readEventForLink as unknown as ReturnType<typeof vi.fn>;
const mockInstances = readInstancesForLink as unknown as ReturnType<typeof vi.fn>;
const mockChanges = readCalendarChanges as unknown as ReturnType<typeof vi.fn>;

const NOW = new Date("2026-10-14T16:00:00Z");
const GENERAL = "dali-general@group.calendar.google.com";

const link = (id: string, email: string, userId = `u-${id}`) => ({ id, userId, externalEmail: email });

function meeting(over: Partial<ReaderMeeting> = {}): ReaderMeeting {
  return {
    id: "m1",
    organizerId: "u-org",
    participantUserIds: ["u-ada"],
    externalEventId: "evt1",
    iCalUID: "evt1@google.com",
    organizerCalendarLinkId: "tracker",
    organizerCalendarId: null,
    googleOrganizerEmail: null,
    googleEventOrigin: "Tracked",
    ...over,
  };
}

function view(over: Partial<GoogleEventView> = {}): GoogleEventView {
  return {
    id: "evt1",
    iCalUID: "evt1@google.com",
    etag: null,
    status: "confirmed",
    updated: null,
    summary: "Sync",
    location: null,
    description: null,
    recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=TU"],
    recurringEventId: null,
    start: new Date("2026-09-01T14:00:00Z"),
    end: new Date("2026-09-01T15:00:00Z"),
    allDay: false,
    timeZone: "America/New_York",
    originalStart: null,
    organizerEmail: "lead@example.edu",
    organizerSelf: false,
    creatorEmail: null,
    guestsCanModify: false,
    continuation: null,
    attendeeEmails: [],
    optionalAttendeeEmails: [],
    ...over,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe("orderReaderCandidates", () => {
  const links = [
    link("ada", "ada@example.edu"),
    link("tracker", "tracker@example.edu"),
    link("lead", "lead@example.edu"),
    link("org", "org@example.edu"),
  ];

  it("puts the link whose email matches the Google organizer first, then the stored link, then the participants", () => {
    const order = orderReaderCandidates(meeting({ googleOrganizerEmail: "Lead@Example.edu" }), links, [], null);
    expect(order.map((c) => c.linkId)).toEqual(["lead", "tracker", "ada", "org"]);
    expect(order[0]).toMatchObject({ organizerLikely: true, stored: false, calendarId: "primary" });
    expect(order[1]).toMatchObject({ stored: true, organizerLikely: false });
  });

  it("treats the stored link as the organizer's copy for a meeting DALI created", () => {
    const order = orderReaderCandidates(meeting({ googleEventOrigin: "Created" }), links, [], null);
    expect(order[0]).toMatchObject({ linkId: "tracker", organizerLikely: true });
  });

  it("reads the stored calendar through the stored link and the primary calendar through the others", () => {
    const order = orderReaderCandidates(meeting({ organizerCalendarId: "team@group.calendar.google.com" }), links, [], null);
    expect(order.find((c) => c.linkId === "tracker")?.calendarId).toBe("team@group.calendar.google.com");
    expect(order.find((c) => c.linkId === "ada")?.calendarId).toBe("primary");
  });

  it("reads a general calendar event through the general calendar on every link and counts each as the organizer copy", () => {
    const order = orderReaderCandidates(
      meeting({ organizerCalendarId: GENERAL, organizerCalendarLinkId: "tracker" }),
      links,
      [link("core", "core@example.edu")],
      GENERAL,
    );
    expect(order.map((c) => c.linkId)).toEqual(["tracker", "core", "ada", "lead", "org"]);
    expect(order.every((c) => c.calendarId === GENERAL)).toBe(true);
    expect(order.slice(0, 2).every((c) => c.organizerLikely)).toBe(true);
  });

  it("tries at most five links and none twice", () => {
    const many = Array.from({ length: 9 }, (_, i) => link(`l${i}`, `l${i}@example.edu`));
    const order = orderReaderCandidates(meeting({ organizerCalendarLinkId: "l3" }), many, many, null);
    expect(order).toHaveLength(5);
    expect(new Set(order.map((c) => c.linkId)).size).toBe(5);
  });
});

describe("isOrganizerCopy", () => {
  const cand = (over = {}) => ({ linkId: "l", email: "ada@example.edu", calendarId: "primary", stored: false, organizerLikely: false, ...over });

  it("trusts Google's own self flag or a matching email", () => {
    expect(isOrganizerCopy(view({ organizerSelf: true }), cand(), null)).toBe(true);
    expect(isOrganizerCopy(view({ organizerEmail: "ada@example.edu" }), cand(), null)).toBe(true);
    expect(isOrganizerCopy(view(), cand(), null)).toBe(false);
  });

  it("counts the event on the general calendar as the organizer copy, whoever created it", () => {
    const ev = view({ organizerEmail: GENERAL, creatorEmail: "core@example.edu" });
    expect(isOrganizerCopy(ev, cand({ calendarId: GENERAL }), GENERAL)).toBe(true);
    expect(isOrganizerCopy(ev, cand({ calendarId: "primary" }), GENERAL)).toBe(false);
  });
});

describe("readGoogleForMeeting", () => {
  const opts = (revoked: string[] = []) => ({ now: NOW, splits: [], revoked: new Set(revoked) });

  beforeEach(() => {
    db.userCalendarLink.findMany.mockResolvedValue([link("tracker", "tracker@example.edu"), link("lead", "lead@example.edu"), link("ada", "ada@example.edu")]);
  });

  it("stops at the organizer copy and reads its instances over the window", async () => {
    mockEvent.mockResolvedValue(view({ organizerSelf: true }));
    mockInstances.mockResolvedValue([view({ id: "evt1_x" })]);

    const out = await readGoogleForMeeting(meeting(), opts());

    expect(out.result).toMatchObject({ ok: true, organizerState: "read" });
    expect(mockEvent).toHaveBeenCalledTimes(1);
    expect(mockEvent).toHaveBeenCalledWith(expect.objectContaining({ linkId: "tracker", eventId: "evt1", iCalUID: "evt1@google.com" }));
    expect(mockInstances).toHaveBeenCalledWith(
      expect.objectContaining({
        eventId: "evt1",
        timeMin: new Date("2026-10-13T16:00:00Z"),
        timeMax: new Date("2026-11-04T16:00:00Z"),
      }),
    );
    expect(out.error).toBeNull();
  });

  it("resolves the event on another link by iCalUID, not by the stored id", async () => {
    mockEvent.mockRejectedValueOnce(new GoogleReadError("not_found", "x", 404)).mockResolvedValueOnce(view({ id: "their-copy", organizerSelf: true }));
    mockInstances.mockResolvedValue([]);

    await readGoogleForMeeting(meeting(), opts());

    expect(mockEvent.mock.calls[1]![0]).toMatchObject({ eventId: null, iCalUID: "evt1@google.com" });
    expect(mockInstances).toHaveBeenCalledWith(expect.objectContaining({ eventId: "their-copy" }));
  });

  it("does not read instances for a one-off or a cancelled series", async () => {
    mockEvent.mockResolvedValueOnce(view({ organizerSelf: true, recurrence: [] }));
    await readGoogleForMeeting(meeting(), opts());
    mockEvent.mockResolvedValueOnce(view({ organizerSelf: true, status: "cancelled" }));
    await readGoogleForMeeting(meeting(), opts());
    expect(mockInstances).not.toHaveBeenCalled();
  });

  it("reports a 404 from the organizer's copy as not found, never as a read of nothing", async () => {
    db.userCalendarLink.findMany.mockResolvedValue([link("tracker", "tracker@example.edu")]);
    mockEvent.mockRejectedValue(new GoogleReadError("not_found", "x", 404));

    const out = await readGoogleForMeeting(meeting({ googleEventOrigin: "Created" }), opts());

    expect(out.result).toMatchObject({ ok: true, organizerCopy: null, organizerState: "not_found" });
    expect(out.error).not.toBeNull();
  });

  it("keeps trying other links after a 404 and returns their copies for the planner to weigh", async () => {
    mockEvent
      .mockRejectedValueOnce(new GoogleReadError("not_found", "x", 404))
      .mockResolvedValueOnce(view({ id: "a", organizerEmail: "x@example.edu" }))
      .mockResolvedValueOnce(view({ id: "b", organizerEmail: "x@example.edu" }));
    mockInstances.mockResolvedValue([]);

    const out = await readGoogleForMeeting(meeting({ googleEventOrigin: "Created" }), opts());

    expect(out.result.ok && out.result.otherCopies).toHaveLength(2);
    expect(out.result.ok && out.result.organizerCopy).toBeNull();
  });

  it("drops a link on invalid_grant for the rest of the tick and reports it", async () => {
    mockEvent.mockRejectedValueOnce(new GoogleReadError("revoked", "bad")).mockResolvedValueOnce(view({ organizerSelf: true }));
    mockInstances.mockResolvedValue([]);
    const revoked = new Set<string>();

    const out = await readGoogleForMeeting(meeting(), { now: NOW, splits: [], revoked });

    expect(out.revokedLinks).toEqual(["tracker"]);
    expect(out.result.ok && out.result.organizerCopy).not.toBeNull();

    mockEvent.mockClear();
    mockEvent.mockResolvedValue(view({ organizerSelf: true }));
    await readGoogleForMeeting(meeting(), { now: NOW, splits: [], revoked: new Set(["tracker", "lead", "ada"]) });
    expect(mockEvent).not.toHaveBeenCalled();
  });

  it("names the revoked links in the recorded error, including ones skipped earlier in the tick", async () => {
    mockEvent.mockRejectedValue(new GoogleReadError("revoked", "Google token refresh failed (400)"));
    const first = await readGoogleForMeeting(meeting(), opts());
    expect(first.result.ok).toBe(false);
    expect(revokedLinkIds(first.error)).toEqual(expect.arrayContaining(["tracker"]));
    expect(first.error).toContain("|Google token refresh failed (400)");

    mockEvent.mockClear();
    const later = await readGoogleForMeeting(meeting(), opts(["tracker", "lead", "ada"]));
    expect(mockEvent).not.toHaveBeenCalled();
    expect(revokedLinkIds(later.error)).toEqual(["tracker", "lead", "ada"]);
    expect(later.error).toContain("|No calendar link can read this event");
  });

  it("leaves the error plain when no link was revoked", async () => {
    mockEvent.mockRejectedValue(new GoogleReadError("failed", "boom", 500));
    const out = await readGoogleForMeeting(meeting(), opts());
    expect(revokedLinkIds(out.error)).toEqual([]);
    expect(out.error).toBe("boom");
  });

  it("treats a rate limit as unreadable and stops reading", async () => {
    mockEvent.mockRejectedValue(new GoogleReadError("rate_limited", "slow down", 429));
    const out = await readGoogleForMeeting(meeting(), opts());
    expect(out.result).toEqual({ ok: false, error: "slow down" });
    expect(mockEvent).toHaveBeenCalledTimes(1);
  });

  it("treats a truncated instance list as unreadable", async () => {
    mockEvent.mockResolvedValue(view({ organizerSelf: true }));
    mockInstances.mockRejectedValue(new GoogleReadError("truncated", "too many"));
    const out = await readGoogleForMeeting(meeting(), opts());
    expect(out.result.ok).toBe(false);
  });

  it("is unreadable when no link is left", async () => {
    db.userCalendarLink.findMany.mockResolvedValue([]);
    const out = await readGoogleForMeeting(meeting(), opts());
    expect(out.result).toMatchObject({ ok: false });
    expect(mockEvent).not.toHaveBeenCalled();
  });

  it("reads a general calendar event through the general calendar link and takes it as the organizer copy", async () => {
    process.env.DALI_GENERAL_CALENDAR_ID = GENERAL;
    try {
      db.userCalendarLink.findMany.mockResolvedValue([link("tracker", "tracker@example.edu")]);
      mockEvent.mockResolvedValue(view({ organizerEmail: GENERAL, creatorEmail: "core@example.edu" }));
      mockInstances.mockResolvedValue([]);

      const out = await readGoogleForMeeting(meeting({ organizerCalendarId: GENERAL }), opts());

      expect(mockEvent).toHaveBeenCalledWith(expect.objectContaining({ linkId: "tracker", calendarId: GENERAL }));
      expect(out.result).toMatchObject({ ok: true, organizerState: "read" });
      expect(out.result.ok && out.result.organizerCopy?.master.organizerEmail).toBe(GENERAL);
    } finally {
      delete process.env.DALI_GENERAL_CALENDAR_ID;
    }
  });
});

describe("discoverCalendarChanges", () => {
  beforeEach(() => {
    db.scheduledMeeting.findMany.mockResolvedValue([{ organizerCalendarLinkId: "tracker", organizerCalendarId: null }]);
    db.googleSyncCursor.findUnique.mockResolvedValue({ discoveredAt: new Date("2026-10-14T15:00:00Z") });
  });

  it("asks for changes since the last run with a two minute overlap", async () => {
    mockChanges.mockResolvedValue([]);
    await discoverCalendarChanges(NOW, new Set());
    expect(mockChanges).toHaveBeenCalledWith({ linkId: "tracker", calendarId: "primary", updatedMin: new Date("2026-10-14T14:58:00Z") });
  });

  it("marks changed series dirty and collects _R splits that are not cancelled", async () => {
    mockChanges.mockResolvedValue([
      view({ id: "evt1" }),
      view({ id: "evt1_R20261020T140000", iCalUID: "split@google.com" }),
      view({ id: "gone_R20261020T140000", status: "cancelled" }),
    ]);
    const d = await discoverCalendarChanges(NOW, new Set());
    expect(d.dirtyKeys.has("evt1")).toBe(true);
    expect(d.dirtyKeys.has("split@google.com")).toBe(true);
    expect(d.splits.map((s) => s.id)).toEqual(["evt1_R20261020T140000"]);
  });

  it("collects a continuation inserted by a tracked edit even though its id has no _R suffix", async () => {
    mockChanges.mockResolvedValue([
      view({ id: "newevt", iCalUID: "newevt@google.com", continuation: { parentEventId: "evt1", cut: new Date("2026-10-20T14:00:00Z") } }),
      view({ id: "gone", status: "cancelled", continuation: { parentEventId: "evt1", cut: new Date("2026-10-20T14:00:00Z") } }),
    ]);
    const d = await discoverCalendarChanges(NOW, new Set());
    expect(d.splits.map((s) => s.id)).toEqual(["newevt"]);
    expect(d.dirtyKeys.has("newevt")).toBe(true);
  });

  it("tags each split with the calendar it was read from", async () => {
    const marked = { parentEventId: "evt1", cut: new Date("2026-10-20T14:00:00Z") };
    db.scheduledMeeting.findMany.mockResolvedValue([
      { organizerCalendarLinkId: "tracker", organizerCalendarId: null },
      { organizerCalendarLinkId: "mallory", organizerCalendarId: "side@group.calendar.google.com" },
    ]);
    mockChanges.mockImplementation(async ({ linkId }: { linkId: string }) =>
      linkId === "tracker" ? [view({ id: "evt1_R20261020T140000" })] : [view({ id: "planted", continuation: marked })],
    );
    const d = await discoverCalendarChanges(NOW, new Set());
    expect(d.splits.map((s) => [s.id, s.source])).toEqual([
      ["evt1_R20261020T140000", { linkId: "tracker", calendarId: "primary" }],
      ["planted", { linkId: "mallory", calendarId: "side@group.calendar.google.com" }],
    ]);
  });

  it("moves the cursor only when asked to commit, and only for calendars it read", async () => {
    mockChanges.mockResolvedValue([]);
    const d = await discoverCalendarChanges(NOW, new Set());
    expect(db.googleSyncCursor.upsert).not.toHaveBeenCalled();
    await d.commit();
    expect(db.googleSyncCursor.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ where: { linkId_calendarId: { linkId: "tracker", calendarId: "primary" } }, update: { discoveredAt: NOW } }),
    );
  });

  it("leaves the cursor alone when the read failed and drops a revoked link", async () => {
    mockChanges.mockRejectedValue(new GoogleReadError("revoked", "bad"));
    const revoked = new Set<string>();
    const d = await discoverCalendarChanges(NOW, revoked);
    await d.commit();
    expect(revoked.has("tracker")).toBe(true);
    expect(db.googleSyncCursor.upsert).not.toHaveBeenCalled();
    expect(d.errors).toEqual([{ linkId: "tracker", calendarId: "primary", error: expect.any(GoogleReadError) }]);
  });

  it("returns a failed calendar read instead of dropping it", async () => {
    mockChanges.mockRejectedValue(new GoogleReadError("rate_limited", "slow down", 429));
    const revoked = new Set<string>();
    const d = await discoverCalendarChanges(NOW, revoked);
    expect(d.errors.map((e) => [e.linkId, e.error.kind, e.error.message])).toEqual([["tracker", "rate_limited", "slow down"]]);
    expect(revoked.size).toBe(0);
  });

  it("still throws errors that are not Google read errors", async () => {
    mockChanges.mockRejectedValue(new Error("db down"));
    await expect(discoverCalendarChanges(NOW, new Set())).rejects.toThrow("db down");
  });

  it("skips links already revoked this tick", async () => {
    await discoverCalendarChanges(NOW, new Set(["tracker"]));
    expect(mockChanges).not.toHaveBeenCalled();
  });
});

describe("toGoogleEventView and classifyGoogleFailure", () => {
  it("returns null guests when Google hides them, and the original start of an instance", () => {
    const v = toGoogleEventView({
      id: "evt1_20261020T140000Z",
      status: "cancelled",
      originalStartTime: { dateTime: "2026-10-20T10:00:00-04:00" },
      attendeesOmitted: true,
      attendees: [{ email: "A@b.c" }],
    });
    expect(v.attendeeEmails).toBeNull();
    expect(v.status).toBe("cancelled");
    expect(v.originalStart?.toISOString()).toBe("2026-10-20T14:00:00.000Z");
  });

  it("reads which guests Google marks optional", () => {
    const v = toGoogleEventView({ id: "x", attendees: [{ email: "A@b.c", optional: true }, { email: "d@e.f" }] });
    expect(v.optionalAttendeeEmails).toEqual(["a@b.c"]);
    expect(toGoogleEventView({ id: "x", attendeesOmitted: true }).optionalAttendeeEmails).toBeNull();
  });

  it("lower-cases guests and flags all-day events", () => {
    const v = toGoogleEventView({ id: "x", start: { date: "2026-10-20" }, end: { date: "2026-10-21" }, attendees: [{ email: "A@B.c" }], organizer: { email: "O@b.c", self: true } });
    expect(v.allDay).toBe(true);
    expect(v.attendeeEmails).toEqual(["a@b.c"]);
    expect(v.organizerEmail).toBe("o@b.c");
    expect(v.organizerSelf).toBe(true);
  });

  it("reads the marker a tracked following edit leaves on the event it inserts", () => {
    const v = toGoogleEventView({
      id: "newevt",
      extendedProperties: { private: { daliContinuesFrom: "evt1", daliCut: "2026-10-20T14:00:00.000Z" } },
    });
    expect(v.continuation).toEqual({ parentEventId: "evt1", cut: new Date("2026-10-20T14:00:00.000Z") });
    expect(toGoogleEventView({ id: "x" }).continuation).toBeNull();
    expect(
      toGoogleEventView({ id: "x", extendedProperties: { private: { daliContinuesFrom: "evt1", daliCut: "nope" } } }).continuation,
    ).toBeNull();
  });

  it("reads whether guests can modify the event", () => {
    expect(toGoogleEventView({ id: "x", guestsCanModify: true }).guestsCanModify).toBe(true);
    expect(toGoogleEventView({ id: "x" }).guestsCanModify).toBe(false);
  });

  it("sorts failures into not found, rate limited, forbidden and failed", async () => {
    const res = (status: number, reason?: string) =>
      new Response(JSON.stringify({ error: { errors: [{ reason }] } }), { status });
    expect((await classifyGoogleFailure(res(404))).kind).toBe("not_found");
    expect((await classifyGoogleFailure(res(410))).kind).toBe("not_found");
    expect((await classifyGoogleFailure(res(429))).kind).toBe("rate_limited");
    expect((await classifyGoogleFailure(res(403, "rateLimitExceeded"))).kind).toBe("rate_limited");
    expect((await classifyGoogleFailure(res(403, "forbidden"))).kind).toBe("forbidden");
    expect((await classifyGoogleFailure(res(500))).kind).toBe("failed");
  });
});
