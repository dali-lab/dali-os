import { describe, it, expect, afterEach, vi } from "vitest";
import {
  calendarIdFromIcsUrl,
  fetchGeneralCalendarEvents,
  generalCalendarConfigured,
  generalCalendarId,
  generalCalendarName,
  generalCalendarState,
  isGeneralCalendarEvent,
  warmGeneralCalendarFeed,
} from "../general-calendar";

const ENV = process.env.DALI_GENERAL_CALENDAR_ICS;
afterEach(() => {
  if (ENV === undefined) delete process.env.DALI_GENERAL_CALENDAR_ICS;
  else process.env.DALI_GENERAL_CALENDAR_ICS = ENV;
  vi.restoreAllMocks();
});

function mockFetchIcs(body: string) {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({ ok: true, text: async () => body } as Response),
  );
}

// The ICS fetch is off the request path (stale-while-revalidate): a cold cache
// serves nothing and refreshes in the background, so the read never blocks. Tests
// that assert on parsed events prime the cache first via the startup-warm helper,
// which awaits the fetch, then read from the now-warm cache.
async function primeAndRead(body: string) {
  mockFetchIcs(body);
  await warmGeneralCalendarFeed();
  return fetchGeneralCalendarEvents(WINDOW_START, WINDOW_END);
}

const WINDOW_START = new Date("2026-05-24T00:00:00Z");
const WINDOW_END = new Date("2026-05-31T00:00:00Z");

// The parsed feed is cached at module level, keyed by URL — each test uses its
// own URL so cached results from one test can't leak into another.

describe("generalCalendarConfigured", () => {
  it("is false without the env var", () => {
    delete process.env.DALI_GENERAL_CALENDAR_ICS;
    expect(generalCalendarConfigured()).toBe(false);
  });
  it("is true with the env var", () => {
    process.env.DALI_GENERAL_CALENDAR_ICS = "https://example.com/cal.ics";
    expect(generalCalendarConfigured()).toBe(true);
  });
});

describe("fetchGeneralCalendarEvents", () => {
  it("returns [] when unconfigured (never fetches)", async () => {
    delete process.env.DALI_GENERAL_CALENDAR_ICS;
    const fetchFn = vi.fn();
    vi.stubGlobal("fetch", fetchFn);
    const events = await fetchGeneralCalendarEvents(WINDOW_START, WINDOW_END);
    expect(events).toEqual([]);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("parses a UTC timed event inside the window", async () => {
    process.env.DALI_GENERAL_CALENDAR_ICS = "https://example.com/utc.ics";
    const events = await primeAndRead(
      [
        "BEGIN:VCALENDAR",
        "BEGIN:VEVENT",
        "SUMMARY:Lab Meeting",
        "DTSTART:20260526T180000Z",
        "DTEND:20260526T190000Z",
        "END:VEVENT",
        "END:VCALENDAR",
      ].join("\r\n"),
    );
    expect(events).toHaveLength(1);
    expect(events[0].summary).toBe("Lab Meeting");
    expect(events[0].allDay).toBe(false);
    expect(events[0].start.toISOString()).toBe("2026-05-26T18:00:00.000Z");
  });

  it("unfolds folded lines and unescapes the summary", async () => {
    process.env.DALI_GENERAL_CALENDAR_ICS = "https://example.com/folded.ics";
    const events = await primeAndRead(
      // RFC 5545 folding: a continuation line begins with one space/tab which
      // is the fold marker and is dropped on unfold. So "...room 2 " + fold +
      // "(bring..." rejoins as "...room 2 (bring...".
      [
        "BEGIN:VEVENT",
        "SUMMARY:Design crit\\, room 2 ",
        " (bring laptops)",
        "DTSTART:20260527T140000Z",
        "DTEND:20260527T150000Z",
        "END:VEVENT",
      ].join("\r\n"),
    );
    expect(events).toHaveLength(1);
    expect(events[0].summary).toBe("Design crit, room 2 (bring laptops)");
  });

  it("flags an all-day (date-only) event", async () => {
    process.env.DALI_GENERAL_CALENDAR_ICS = "https://example.com/all-day.ics";
    const events = await primeAndRead(
      ["BEGIN:VEVENT", "SUMMARY:Holiday", "DTSTART;VALUE=DATE:20260525", "END:VEVENT"].join("\r\n"),
    );
    expect(events).toHaveLength(1);
    expect(events[0].allDay).toBe(true);
  });

  it("excludes events outside the window", async () => {
    process.env.DALI_GENERAL_CALENDAR_ICS = "https://example.com/windowed.ics";
    const events = await primeAndRead(
      [
        "BEGIN:VEVENT",
        "SUMMARY:Last week",
        "DTSTART:20260517T180000Z",
        "DTEND:20260517T190000Z",
        "END:VEVENT",
      ].join("\r\n"),
    );
    expect(events).toEqual([]);
  });

  it("returns [] (doesn't throw) on a non-ok response with no cached feed", async () => {
    process.env.DALI_GENERAL_CALENDAR_ICS = "https://example.com/non-ok.ics";
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false } as Response));
    await expect(fetchGeneralCalendarEvents(WINDOW_START, WINDOW_END)).resolves.toEqual([]);
  });

  it("expands a weekly RRULE into the current-week occurrence", async () => {
    process.env.DALI_GENERAL_CALENDAR_ICS = "https://example.com/rrule.ics";
    // Weekly Monday standup anchored well before the window. The window is
    // 2026-05-24 (Sun) .. 2026-05-31 (Sun), so the Monday occurrence is 05-25.
    const events = await primeAndRead(
      [
        "BEGIN:VEVENT",
        "SUMMARY:Weekly Standup",
        "DTSTART:20260105T150000Z",
        "DTEND:20260105T153000Z",
        "RRULE:FREQ=WEEKLY;BYDAY=MO",
        "END:VEVENT",
      ].join("\r\n"),
    );
    expect(events).toHaveLength(1);
    expect(events[0].summary).toBe("Weekly Standup");
    expect(events[0].start.toISOString()).toBe("2026-05-25T15:00:00.000Z");
    // Duration (30 min) is preserved on the occurrence.
    expect(events[0].end.toISOString()).toBe("2026-05-25T15:30:00.000Z");
  });

  it("resolves a TZID local time to the right UTC instant", async () => {
    process.env.DALI_GENERAL_CALENDAR_ICS = "https://example.com/tzid.ics";
    // 14:00 America/New_York on 2026-05-26 is EDT (UTC-4) → 18:00Z.
    const events = await primeAndRead(
      [
        "BEGIN:VEVENT",
        "SUMMARY:Tz event",
        "DTSTART;TZID=America/New_York:20260526T140000",
        "DTEND;TZID=America/New_York:20260526T150000",
        "END:VEVENT",
      ].join("\r\n"),
    );
    expect(events).toHaveLength(1);
    expect(events[0].start.toISOString()).toBe("2026-05-26T18:00:00.000Z");
  });

  it("caches the feed within the TTL and serves it stale while it revalidates", async () => {
    process.env.DALI_GENERAL_CALENDAR_ICS = "https://example.com/cached.ics";
    const fetchFn = vi.fn().mockResolvedValue({
      ok: true,
      text: async () =>
        [
          "BEGIN:VEVENT",
          "SUMMARY:Lab Meeting",
          "DTSTART:20260526T180000Z",
          "DTEND:20260526T190000Z",
          "END:VEVENT",
        ].join("\r\n"),
    } as Response);
    vi.stubGlobal("fetch", fetchFn);

    // Prime the cache off the request path (the read never blocks on the fetch).
    await warmGeneralCalendarFeed();
    expect(fetchFn).toHaveBeenCalledTimes(1);

    // Reads inside the TTL are served from cache with no refetch.
    await expect(fetchGeneralCalendarEvents(WINDOW_START, WINDOW_END)).resolves.toHaveLength(1);
    await expect(fetchGeneralCalendarEvents(WINDOW_START, WINDOW_END)).resolves.toHaveLength(1);
    expect(fetchFn).toHaveBeenCalledTimes(1);

    // Past the TTL the stale feed is served immediately while a background
    // refresh is kicked off — the read still returns the (stale) events, and it
    // never awaits the network. When that refresh fails, the stale feed stands.
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 6 * 60_000);
    fetchFn.mockResolvedValue({ ok: false } as Response);
    await expect(fetchGeneralCalendarEvents(WINDOW_START, WINDOW_END)).resolves.toHaveLength(1);
    await vi.waitFor(() => expect(fetchFn).toHaveBeenCalledTimes(2));
    // Stale feed is still served after the failed background refresh.
    await expect(fetchGeneralCalendarEvents(WINDOW_START, WINDOW_END)).resolves.toHaveLength(1);
  });
});

describe("calendarIdFromIcsUrl", () => {
  it("pulls the url-decoded calendar id out of a Google ical feed", () => {
    expect(
      calendarIdFromIcsUrl(
        "https://calendar.google.com/calendar/ical/c_abc123%40group.calendar.google.com/public/basic.ics",
      ),
    ).toBe("c_abc123@group.calendar.google.com");
  });

  it("returns null for a non-Google feed", () => {
    expect(calendarIdFromIcsUrl("https://example.com/feed.ics")).toBe(null);
  });
});

describe("generalCalendarId", () => {
  afterEach(() => {
    delete process.env.DALI_GENERAL_CALENDAR_ID;
  });

  it("is null when nothing is configured", () => {
    delete process.env.DALI_GENERAL_CALENDAR_ICS;
    expect(generalCalendarId()).toBe(null);
  });

  it("derives the id from the configured ics feed", () => {
    process.env.DALI_GENERAL_CALENDAR_ICS =
      "https://calendar.google.com/calendar/ical/dali%40dartmouth.edu/public/basic.ics";
    expect(generalCalendarId()).toBe("dali@dartmouth.edu");
  });

  it("prefers the explicit id over the feed", () => {
    process.env.DALI_GENERAL_CALENDAR_ICS =
      "https://calendar.google.com/calendar/ical/derived%40group.calendar.google.com/public/basic.ics";
    process.env.DALI_GENERAL_CALENDAR_ID = "explicit@group.calendar.google.com";
    expect(generalCalendarId()).toBe("explicit@group.calendar.google.com");
  });
});

// The lab's general calendar is authored in Google, so DALI sees its events as
// ordinary external ones. This is what tells the calendar surfaces that such an
// event is addressed to the whole lab — which is what lets a member reach its
// meeting note and attendance without having been individually invited.
describe("isGeneralCalendarEvent", () => {
  afterEach(() => {
    delete process.env.DALI_GENERAL_CALENDAR_ID;
  });

  it("recognises an event on the configured general calendar", () => {
    process.env.DALI_GENERAL_CALENDAR_ID = "dali@dartmouth.edu";
    expect(isGeneralCalendarEvent("dali@dartmouth.edu")).toBe(true);
  });

  it("rejects any other calendar", () => {
    process.env.DALI_GENERAL_CALENDAR_ID = "dali@dartmouth.edu";
    expect(isGeneralCalendarEvent("someone@dartmouth.edu")).toBe(false);
    expect(isGeneralCalendarEvent("primary")).toBe(false);
  });

  it("rejects an event with no calendar id", () => {
    process.env.DALI_GENERAL_CALENDAR_ID = "dali@dartmouth.edu";
    expect(isGeneralCalendarEvent(null)).toBe(false);
    expect(isGeneralCalendarEvent(undefined)).toBe(false);
    expect(isGeneralCalendarEvent("")).toBe(false);
  });

  // An unset env var must never widen anything: with no general calendar
  // configured, nothing is lab-wide.
  it("is false for everything when no general calendar is configured", () => {
    delete process.env.DALI_GENERAL_CALENDAR_ICS;
    expect(isGeneralCalendarEvent("dali@dartmouth.edu")).toBe(false);
  });
});

describe("generalCalendarState", () => {
  const GENERAL = "general@group.calendar.google.com";
  const google = (subCalendars: { id: string }[] | null) => ({
    provider: "Google",
    subCalendars,
  });

  afterEach(() => {
    delete process.env.DALI_GENERAL_CALENDAR_ID;
  });

  it("is not-configured when no calendar is set", () => {
    delete process.env.DALI_GENERAL_CALENDAR_ICS;
    expect(generalCalendarState([google([{ id: GENERAL }])])).toBe("not-configured");
  });

  it("is linked when any account already carries the calendar", () => {
    process.env.DALI_GENERAL_CALENDAR_ID = GENERAL;
    expect(
      generalCalendarState([google([{ id: "primary" }]), google([{ id: GENERAL }])]),
    ).toBe("linked");
  });

  it("is missing when no account carries it", () => {
    process.env.DALI_GENERAL_CALENDAR_ID = GENERAL;
    expect(generalCalendarState([google([{ id: "primary" }])])).toBe("missing");
  });

  it("is missing when there is no linked account at all", () => {
    process.env.DALI_GENERAL_CALENDAR_ID = GENERAL;
    expect(generalCalendarState([])).toBe("missing");
  });

  it("stays quiet when an account's calendar list couldn't be read", () => {
    process.env.DALI_GENERAL_CALENDAR_ID = GENERAL;
    expect(generalCalendarState([google([{ id: "primary" }]), google(null)])).toBe("unknown");
  });

  it("ignores non-Google links", () => {
    process.env.DALI_GENERAL_CALENDAR_ID = GENERAL;
    expect(
      generalCalendarState([
        { provider: "Outlook", subCalendars: null },
        google([{ id: GENERAL }]),
      ]),
    ).toBe("linked");
  });
});

describe("generalCalendarName", () => {
  const NAME_ENV = process.env.DALI_GENERAL_CALENDAR_NAME;
  afterEach(() => {
    if (NAME_ENV === undefined) delete process.env.DALI_GENERAL_CALENDAR_NAME;
    else process.env.DALI_GENERAL_CALENDAR_NAME = NAME_ENV;
  });

  const feed = (header: string) =>
    `BEGIN:VCALENDAR\r\n${header}BEGIN:VEVENT\r\nSUMMARY:Standup\r\nDTSTART:20260526T140000Z\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`;

  it("reads the name from X-WR-CALNAME with an article", async () => {
    delete process.env.DALI_GENERAL_CALENDAR_NAME;
    process.env.DALI_GENERAL_CALENDAR_ICS = "https://example.com/name-from-feed.ics";
    mockFetchIcs(feed("X-WR-CALNAME:DALI General Calendar\r\n"));
    await warmGeneralCalendarFeed();
    expect(generalCalendarName()).toBe("the DALI General Calendar");
  });

  it("does not double an article the name already has", async () => {
    delete process.env.DALI_GENERAL_CALENDAR_NAME;
    process.env.DALI_GENERAL_CALENDAR_ICS = "https://example.com/name-with-article.ics";
    mockFetchIcs(feed("X-WR-CALNAME:The Lab Calendar\r\n"));
    await warmGeneralCalendarFeed();
    expect(generalCalendarName()).toBe("The Lab Calendar");
  });

  it("ignores an X-WR-CALNAME inside an event", async () => {
    delete process.env.DALI_GENERAL_CALENDAR_NAME;
    process.env.DALI_GENERAL_CALENDAR_ICS = "https://example.com/name-in-event.ics";
    mockFetchIcs(feed("").replace("SUMMARY:Standup", "SUMMARY:Standup\r\nX-WR-CALNAME:Wrong"));
    await warmGeneralCalendarFeed();
    expect(generalCalendarName()).toBe("the lab calendar");
  });

  it("prefers the env override over the feed", async () => {
    process.env.DALI_GENERAL_CALENDAR_ICS = "https://example.com/name-override.ics";
    process.env.DALI_GENERAL_CALENDAR_NAME = "  Studio Calendar ";
    mockFetchIcs(feed("X-WR-CALNAME:From feed\r\n"));
    await warmGeneralCalendarFeed();
    expect(generalCalendarName()).toBe("the Studio Calendar");
  });

  it("falls back to a neutral name when the feed has none", async () => {
    delete process.env.DALI_GENERAL_CALENDAR_NAME;
    process.env.DALI_GENERAL_CALENDAR_ICS = "https://example.com/name-missing.ics";
    mockFetchIcs(feed(""));
    await warmGeneralCalendarFeed();
    expect(generalCalendarName()).toBe("the lab calendar");
  });

  it("falls back before the feed has loaded and when nothing is configured", () => {
    delete process.env.DALI_GENERAL_CALENDAR_NAME;
    vi.stubGlobal("fetch", vi.fn().mockReturnValue(new Promise(() => {})));
    process.env.DALI_GENERAL_CALENDAR_ICS = "https://example.com/name-cold.ics";
    expect(generalCalendarName()).toBe("the lab calendar");
    delete process.env.DALI_GENERAL_CALENDAR_ICS;
    expect(generalCalendarName()).toBe("the lab calendar");
  });
});
