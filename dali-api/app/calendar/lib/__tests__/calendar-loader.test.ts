import { describe, it, expect, beforeEach, vi } from "vitest";

const prisma = vi.hoisted(() => ({
  userAvailabilitySettings: { findUnique: vi.fn() },
  user: { findUnique: vi.fn(), findMany: vi.fn() },
  userEmail: { findMany: vi.fn() },
  workingHoursDay: { findMany: vi.fn() },
  userCalendarLink: { findMany: vi.fn() },
  memberClass: { findMany: vi.fn() },
  timeEntry: { findMany: vi.fn() },
  scheduledMeeting: { findMany: vi.fn() },
  educationSession: { findMany: vi.fn() },
  interview: { findMany: vi.fn() },
}));
vi.mock("~/lib/db.server", () => ({ prisma }));
vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
  forbidden: vi.fn(),
  redirectToPortalUnlessLabMember: vi.fn(),
  isImpersonating: vi.fn(() => false),
}));
vi.mock("~/lib/roles", () => ({
  isLabMember: vi.fn(),
  currentTerm: vi.fn(),
  getUserRoleInstances: vi.fn(),
  canViewForms: vi.fn(),
  isCore: vi.fn(),
  getUserRoles: vi.fn(),
}));
vi.mock("~/lib/terms", () => ({ resolveTermFilter: vi.fn() }));
vi.mock("~/calendar/lib/repeat-terms.server", () => ({ repeatTermOptions: vi.fn(async () => [{ code: "26F", startDate: "2026-09-23T00:00:00.000Z", endDate: "2026-11-25T00:00:00.000Z" }]) }));
vi.mock("~/hiring/lib/public-hiring-events.server", () => ({ listPublicHiringEvents: vi.fn(async () => []) }));
vi.mock("~/lib/read-only-roles.server", () => ({ readOnlyRoles: vi.fn() }));
vi.mock("~/calendar/lib/booking-links-sidebar.server", () => ({ loadSidebarBookingLinks: vi.fn(async () => undefined) }));
vi.mock("~/calendar/lib/meeting-link.server", () => ({ meetingLinkRedirect: vi.fn(async () => null) }));
vi.mock("~/calendar/lib/google-reconcile.server", () => ({ reconcileAfterResponse: vi.fn() }));
vi.mock("~/calendar/lib/calendar-external.server", async (orig) => {
  const actual = await orig<typeof import("~/calendar/lib/calendar-external.server")>();
  return { ...actual, meetingsForExternalEvents: vi.fn(actual.meetingsForExternalEvents) };
});
vi.mock("~/calendar/lib/google-calendar.server", () => ({
  fetchCalendarEvents: vi.fn(),
  getValidAccessTokenForLink: vi.fn(),
  listCalendarsForLink: vi.fn(),
}));

import { requireAuth, redirectToPortalUnlessLabMember, isImpersonating } from "~/lib/auth";
import { readOnlyRoles } from "~/lib/read-only-roles.server";
import { isLabMember, currentTerm, getUserRoleInstances, canViewForms, isCore, getUserRoles } from "~/lib/roles";
import { resolveTermFilter } from "~/lib/terms";
import { fetchCalendarEvents, getValidAccessTokenForLink, listCalendarsForLink } from "~/calendar/lib/google-calendar.server";
import { invalidateExternalCache } from "~/calendar/lib/external-cache.server";
import { reconcileAfterResponse } from "~/calendar/lib/google-reconcile.server";
import { meetingsForExternalEvents } from "~/calendar/lib/calendar-external.server";
import { loadCalendarData } from "~/calendar/lib/calendar-loader.server";
import { loadSidebarBookingLinks } from "~/calendar/lib/booking-links-sidebar.server";
import { listPublicHiringEvents } from "~/hiring/lib/public-hiring-events.server";

const USER = "u1";
const LINK = {
  id: "l1",
  provider: "Google",
  externalEmail: "ada@example.edu",
  displayName: null,
  enabled: true,
  primary: true,
  syncError: null,
  subCalendarIds: [],
};
const event = (over: Record<string, unknown> = {}) => ({
  startIso: "2026-11-02T15:00:00.000Z",
  endIso: "2026-11-02T16:00:00.000Z",
  title: "Standup",
  calendarId: "primary",
  eventId: "ev1",
  linkId: "l1",
  allDay: false,
  writable: true,
  ...over,
});
const request = new Request("http://localhost/calendar");
const run = (opts?: { portal?: boolean }) => loadCalendarData(request, opts) as Promise<any>;

beforeEach(() => {
  vi.resetAllMocks();
  invalidateExternalCache(USER);
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: USER } } as never);
  vi.mocked(redirectToPortalUnlessLabMember).mockResolvedValue(null as never);
  vi.mocked(readOnlyRoles).mockResolvedValue({ hasAlumniView: false } as never);
  vi.mocked(isImpersonating).mockReturnValue(false);
  vi.mocked(isLabMember).mockResolvedValue(true);
  vi.mocked(currentTerm).mockResolvedValue({ id: "t1", code: "26F" } as never);
  vi.mocked(getUserRoleInstances).mockResolvedValue([] as never);
  vi.mocked(canViewForms).mockResolvedValue(false);
  vi.mocked(isCore).mockResolvedValue(false);
  vi.mocked(loadSidebarBookingLinks).mockResolvedValue(undefined);
  vi.mocked(resolveTermFilter).mockResolvedValue({ terms: [], termIds: [] } as never);
  vi.mocked(getValidAccessTokenForLink).mockResolvedValue("tok");
  vi.mocked(listCalendarsForLink).mockResolvedValue([
    { id: "primary", summary: "Primary", primary: true, accessRole: "owner" },
  ] as never);
  vi.mocked(fetchCalendarEvents).mockResolvedValue([event()] as never);
  prisma.userAvailabilitySettings.findUnique.mockResolvedValue({
    defaultEventBufferMin: 10,
    timesheetGoogleSync: false,
    timesheetCalendarId: null,
  });
  prisma.user.findUnique.mockResolvedValue({ timeZone: "America/New_York", calendarDataChangedAt: null });
  prisma.workingHoursDay.findMany.mockResolvedValue([]);
  prisma.userCalendarLink.findMany.mockResolvedValue([LINK]);
  prisma.memberClass.findMany.mockResolvedValue([]);
  prisma.timeEntry.findMany.mockResolvedValue([]);
  prisma.scheduledMeeting.findMany.mockResolvedValue([]);
  prisma.educationSession.findMany.mockResolvedValue([]);
  prisma.interview.findMany.mockResolvedValue([]);
  vi.mocked(listPublicHiringEvents).mockResolvedValue([]);
});

describe("loadCalendarData", () => {
  it("sends an alumni viewer to Community before reading anything", async () => {
    vi.mocked(readOnlyRoles).mockResolvedValue({ hasAlumniView: true } as never);
    const res = await run();
    expect(res).toBeInstanceOf(Response);
    expect(res.headers.get("Location")).toBe("/community");
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
    expect(getValidAccessTokenForLink).not.toHaveBeenCalled();
  });

  it("sends a lab member on the portal mount to /calendar before reading anything", async () => {
    const res = await run({ portal: true });
    expect(res).toBeInstanceOf(Response);
    expect(res.headers.get("Location")).toBe("/calendar");
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
    expect(getValidAccessTokenForLink).not.toHaveBeenCalled();
  });

  it("serves a non-member on the portal mount without the directory", async () => {
    vi.mocked(isLabMember).mockResolvedValue(false);
    const data = await run({ portal: true });
    expect(data.hasDirectory).toBe(false);
  });

  it("never offers a non-member the lab's general calendar, which only members can subscribe to", async () => {
    vi.stubEnv("DALI_GENERAL_CALENDAR_ID", "general@group.calendar.google.com");
    expect((await run()).generalCalendar).toBe("missing");
    vi.mocked(isLabMember).mockResolvedValue(false);
    invalidateExternalCache(USER);
    expect((await run({ portal: true })).generalCalendar).toBe("not-configured");
    vi.unstubAllEnvs();
  });

  it("adds a portal viewer's course sessions and interviews to the events", async () => {
    vi.mocked(isLabMember).mockResolvedValue(false);
    vi.mocked(fetchCalendarEvents).mockResolvedValue([]);
    prisma.educationSession.findMany.mockResolvedValue([
      {
        id: "s1",
        sequence: 1,
        title: null,
        datetime: new Date(Date.now() + 3_600_000),
        endsAt: new Date(+new Date(Date.now() + 3_600_000) + 3_600_000),
        location: null,
        notes: null,
        inviteEventId: null,
        offering: { id: "off1", title: "Intro to Design" },
      },
    ]);
    prisma.interview.findMany.mockResolvedValue([
      {
        id: "iv1",
        startTime: new Date(Date.now() + 7_200_000),
        endTime: new Date(Date.now() + 9_000_000),
        videoUrl: null,
        zoomJoinUrl: null,
        room: { name: "Pod Momo" },
        domainApplication: { domain: { displayName: "Design" } },
      },
    ]);
    const data = await run({ portal: true });
    expect(data.externalEvents.map((e: { title: string }) => e.title)).toEqual([
      "Intro to Design: Session 1",
      "DALI interview: Design",
    ]);
    expect(data.externalEvents[0].links[0].href).toBe("/portal/education/off1/hub");
  });

  it("shows a session once when its Google invite is already on the member's calendar", async () => {
    prisma.educationSession.findMany.mockResolvedValue([
      {
        id: "s1",
        sequence: 1,
        title: null,
        datetime: new Date(Date.now() + 3_600_000),
        endsAt: new Date(+new Date(Date.now() + 3_600_000) + 3_600_000),
        location: null,
        notes: null,
        inviteEventId: "ev1",
        offering: { id: "off1", title: "Intro to Design" },
      },
    ]);
    const data = await run();
    expect(data.externalEvents.map((e: { eventId?: string }) => e.eventId)).toEqual(["ev1"]);
  });

  it("assembles events, linked calendars and the database layers together", async () => {
    prisma.workingHoursDay.findMany.mockResolvedValue([
      { id: "w1", dayOfWeek: 1, startMinute: 540, endMinute: 1020, location: null, enabled: true },
    ]);
    const data = await run();
    expect(data.externalEvents).toMatchObject([{ eventId: "ev1", title: "Standup" }]);
    expect(data.ingestionError).toBeNull();
    expect(data.calendarLinks).toMatchObject([{ id: "l1", subCalendars: [{ id: "primary", writable: true }] }]);
    expect(data.timezone).toBe("America/New_York");
    expect(data.defaultEventBufferMin).toBe(10);
    expect(data.hasPersistedWorkingHours).toBe(true);
    expect(data.hasDirectory).toBe(true);
    expect(data.classTerm).toEqual({ id: "t1", code: "26F" });
    expect(getUserRoleInstances).toHaveBeenCalledWith(USER, "t1", request);
    expect(data.repeatTerms).toEqual([{ code: "26F", startDate: "2026-09-23T00:00:00.000Z", endDate: "2026-11-25T00:00:00.000Z" }]);
    expect(getUserRoles).not.toHaveBeenCalled();
  });

  it("hands the meetings behind the visible events to the Google reconcile, to run after the response", async () => {
    vi.mocked(meetingsForExternalEvents).mockResolvedValueOnce(new Map([["ev1", { meetingId: "m7" }]]) as never);
    await run();
    expect(reconcileAfterResponse).toHaveBeenCalledWith(["m7"]);
  });

  it("reports a Google failure as ingestionError and still returns the rest of the page", async () => {
    vi.mocked(fetchCalendarEvents).mockRejectedValue(new Error("Google is down"));
    prisma.timeEntry.findMany.mockResolvedValue([
      {
        id: "te1",
        source: "Manual",
        scheduledMeetingId: null,
        sourceEventId: null,
        assignmentType: null,
        roleRefId: null,
        projectId: null,
        date: new Date("2026-11-02"),
        hours: 1,
        note: null,
        startTime: null,
        endTime: null,
        occurrenceStart: null,
        meeting: null,
      },
    ]);
    const data = await run();
    expect(data.ingestionError).toBe("Google is down");
    expect(data.externalEvents).toEqual([]);
    expect(data.timeEntries).toHaveLength(1);
  });

  it("marks a link's calendars unknown when its token cannot be minted", async () => {
    vi.mocked(getValidAccessTokenForLink).mockRejectedValue(new Error("revoked"));
    const data = await run();
    expect(data.calendarLinks[0].subCalendars).toBeNull();
  });

  it("mints no Google token and shows no events while impersonating", async () => {
    vi.mocked(isImpersonating).mockReturnValue(true);
    const data = await run();
    expect(getValidAccessTokenForLink).not.toHaveBeenCalled();
    expect(fetchCalendarEvents).not.toHaveBeenCalled();
    expect(data.externalEvents).toEqual([]);
    expect(data.googleHidden).toBe(true);
  });

  it("drops events from the timesheet mirror calendar", async () => {
    prisma.userAvailabilitySettings.findUnique.mockResolvedValue({
      defaultEventBufferMin: null,
      timesheetGoogleSync: true,
      timesheetCalendarId: "mirror",
    });
    vi.mocked(fetchCalendarEvents).mockResolvedValue([
      event(),
      event({ eventId: "ev2", calendarId: "mirror" }),
    ] as never);
    const data = await run();
    expect(data.externalEvents.map((e: { eventId: string }) => e.eventId)).toEqual(["ev1"]);
  });

  it("starts the database reads while the Google token is still pending", async () => {
    let release!: (t: string) => void;
    vi.mocked(getValidAccessTokenForLink).mockReturnValue(new Promise((r) => (release = r)));
    const pending = run();
    await vi.waitFor(() => expect(getValidAccessTokenForLink).toHaveBeenCalled());
    await vi.waitFor(() => {
      expect(prisma.timeEntry.findMany).toHaveBeenCalled();
      expect(prisma.workingHoursDay.findMany).toHaveBeenCalled();
      expect(resolveTermFilter).toHaveBeenCalled();
    });
    release("tok");
    await expect(pending).resolves.toMatchObject({ currentUserId: USER });
  });

  it("reads logged time in a window bounded at both ends around the visible week", async () => {
    await run();
    const where = prisma.timeEntry.findMany.mock.calls[0][0].where;
    expect(where.userId).toBe(USER);
    expect(where.date.gte).toBeInstanceOf(Date);
    expect(where.date.lte).toBeInstanceOf(Date);
    expect(where.date.lte.getTime()).toBeGreaterThan(where.date.gte.getTime());
  });
});

describe("loadCalendarData window and cookies", () => {
  const at = (qs: string, headers: Record<string, string> = {}) =>
    loadCalendarData(new Request(`http://localhost/calendar${qs}`, { headers }), {}) as Promise<any>;

  it("anchors a YYYY-MM-DD param to that local calendar day, so the week containing the fall-back DST change is 169 hours", async () => {
    const d = await at("?anchor=2026-11-01");

    expect(d.view).toBe("week");
    expect(d.weekStartIso).toBe("2026-11-01T04:00:00.000Z");
    expect(d.weekEndIso).toBe("2026-11-08T05:00:00.000Z");
    expect(d.rangeStartIso).toBe(d.weekStartIso);
  });

  it("still honours the legacy weekStart param", async () => {
    const d = await at("?weekStart=2026-11-04");

    expect(d.weekStartIso).toBe("2026-11-01T04:00:00.000Z");
  });

  it("prefers anchor over weekStart", async () => {
    const d = await at("?anchor=2026-11-15&weekStart=2026-11-01");

    expect(d.weekStartIso).toBe("2026-11-15T05:00:00.000Z");
  });

  it("falls back to parsing a full ISO instant as the anchor", async () => {
    const d = await at("?anchor=2026-11-04T17:00:00.000Z");

    expect(d.weekStartIso).toBe("2026-11-01T04:00:00.000Z");
  });

  it("ignores an unparseable anchor and shows the current week", async () => {
    const d = await at("?anchor=not-a-date");
    const current = await at("");

    expect(d.weekStartIso).toBe(current.weekStartIso);
  });

  it("narrows the visible range to one day in day view while the week stays whole", async () => {
    const d = await at("?anchor=2026-11-04&view=day");

    expect(d.view).toBe("day");
    expect(d.weekStartIso).toBe("2026-11-01T04:00:00.000Z");
    expect(d.rangeStartIso).toBe("2026-11-04T05:00:00.000Z");
    expect(d.rangeEndIso).toBe("2026-11-05T05:00:00.000Z");
  });

  it("reads the last-used destination and a valid default duration from cookies", async () => {
    const d = await at("", { Cookie: "a=1; dali_event_dest=l1%3Acal1; dali_event_duration=90" });

    expect(d.defaultEventDest).toBe("l1:cal1");
    expect(d.defaultEventDurationMin).toBe(90);
  });

  it.each(["77", "abc", ""])("falls back to 60 minutes for a duration cookie of %j", async (v) => {
    const d = await at("", { Cookie: `dali_event_duration=${v}` });

    expect(d.defaultEventDurationMin).toBe(60);
    expect(d.defaultEventDest).toBeNull();
  });
});

describe("loadCalendarData guests", () => {
  const guestEvent: Record<string, any> = event({
    organizerName: "ada.lovelace@dartmouth.edu",
    organizerEmail: "ada.lovelace@dartmouth.edu",
    attendees: [
      { name: "ada.lovelace@dartmouth.edu", email: "ada.lovelace@dartmouth.edu", responseStatus: "accepted", organizer: true },
      { name: "Bo Diddley", email: "bo@example.com", responseStatus: "needsAction" },
      { name: "cy@example.com", email: "cy@example.com", responseStatus: "tentative" },
    ],
  });

  beforeEach(() => {
    prisma.user.findMany.mockResolvedValue([
      {
        id: "m1",
        firstName: "Ada",
        lastName: "Lovelace",
        photoUrl: "https://img.test/ada.jpg",
        daliEmail: null,
        dartmouthEmail: "ada.lovelace@dartmouth.edu",
        personalEmail: null,
        email: "ada.lovelace@dartmouth.edu",
      },
    ]);
    prisma.userEmail.findMany.mockResolvedValue([]);
  });

  it("names and pictures member guests and the organizer, and leaves non-members alone", async () => {
    vi.mocked(fetchCalendarEvents).mockResolvedValue([guestEvent, event({ eventId: "ev2", attendees: guestEvent.attendees })] as never);
    const data = await run();
    const [first] = data.externalEvents;
    expect(first.organizerName).toBe("Ada Lovelace");
    expect(first.attendees).toEqual([
      expect.objectContaining({ name: "Ada Lovelace", photoUrl: "https://img.test/ada.jpg", email: "ada.lovelace@dartmouth.edu", organizer: true }),
      expect.objectContaining({ name: "Bo Diddley", email: "bo@example.com", status: "Pending" }),
      expect.objectContaining({ name: "cy@example.com", email: "cy@example.com", status: "Tentative" }),
    ]);
    expect(first.attendees[1]).not.toHaveProperty("photoUrl");
  });

  it("looks members up once for the whole window, not once per event", async () => {
    vi.mocked(fetchCalendarEvents).mockResolvedValue([guestEvent, event({ eventId: "ev2", attendees: guestEvent.attendees })] as never);
    await run();
    expect(prisma.user.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.userEmail.findMany).toHaveBeenCalledTimes(1);
  });

  it("does not query members when no event has guests", async () => {
    await run();
    expect(prisma.user.findMany).not.toHaveBeenCalled();
  });
});

describe("loadCalendarData booking links", () => {
  const links = [{ id: "l1", title: "General meeting", artSalt: null, paused: false, url: "https://os.example.edu/book/ada/chat" }];

  it("passes the member's booking links to the sidebar", async () => {
    vi.mocked(loadSidebarBookingLinks).mockResolvedValue(links);
    const data = await run();
    expect(loadSidebarBookingLinks).toHaveBeenCalledWith(USER, request);
    expect(data.bookingLinks).toEqual(links);
  });

  it("leaves the field off when the flag is off for the viewer", async () => {
    const data = await run();
    expect(data).not.toHaveProperty("bookingLinks");
  });

  it("still serves the calendar when the booking links read fails", async () => {
    vi.mocked(loadSidebarBookingLinks).mockRejectedValue(new Error("db down"));
    const data = await run();
    expect(data).not.toHaveProperty("bookingLinks");
    expect(data.timezone).toBe("America/New_York");
  });

  it("does not read booking links on the portal mount", async () => {
    vi.mocked(isLabMember).mockResolvedValue(false);
    await run({ portal: true });
    expect(loadSidebarBookingLinks).not.toHaveBeenCalled();
  });
});
