import { describe, expect, it } from "vitest";
import {
  mergeWindows,
  nextWeekStartIso,
  parseCustomDuration,
  DAILY_CAP_OPTIONS,
  EMPTY_DRAFT,
  changedCount,
  draftFromLink,
  draftToInput,
  effectiveSlug,
  failureMessage,
  groupBookings,
  kindSummary,
  minuteLabel,
  openWeekdaysOf,
  previewMonth,
  summarizeWindows,
  toggleDuration,
  upcomingLabel,
  withCurrent,
} from "~/booking/lib/host-ui";
import type { HostLinkView } from "~/booking/lib/types";

const weekdays = [1, 2, 3, 4, 5].map((dayOfWeek) => ({ dayOfWeek, startMinute: 540, endMinute: 1020, enabled: true }));

const link: HostLinkView = {
  id: "l1",
  slug: "chat",
  previousSlugs: [],
  title: "General meeting",
  description: null,
  kind: "OneOnOne",
  durations: [15, 30],
  seats: 1,
  locationKind: "Meet",
  locationText: null,
  roomId: null,
  useWorkingHours: true,
  windows: [],
  minNoticeMin: 1440,
  maxDaysAhead: 60,
  bufferMin: 15,
  dailyCap: null,
  audience: "AnyoneWithLink",
  listed: false,
  artSalt: null,
  pausedAt: null,
  upcomingCount: 2,
  nextBookingAt: null,
  url: "https://os.example.edu/book/ada/chat",
  createdAt: "2026-11-01T00:00:00.000Z",
};

describe("summarizeWindows", () => {
  it("collapses consecutive days into a range", () => {
    expect(summarizeWindows(weekdays, "ET")).toBe("Mon to Fri, 9 AM to 5 PM ET");
  });
  it("lists short runs and separates different hours", () => {
    const rows = [
      { dayOfWeek: 2, startMinute: 840, endMinute: 960 },
      { dayOfWeek: 4, startMinute: 840, endMinute: 960 },
      { dayOfWeek: 1, startMinute: 570, endMinute: 600 },
    ];
    expect(summarizeWindows(rows)).toBe("Tue, Thu, 2 PM to 4 PM; Mon, 9:30 AM to 10 AM");
  });
  it("ignores disabled days and says when nothing is left", () => {
    expect(summarizeWindows([{ dayOfWeek: 1, startMinute: 0, endMinute: 60, enabled: false }])).toBe("No hours set");
  });
  it("treats Sunday as the end of the week", () => {
    expect(summarizeWindows([6, 0].map((dayOfWeek) => ({ dayOfWeek, startMinute: 540, endMinute: 600 })))).toBe(
      "Sat, Sun, 9 AM to 10 AM",
    );
  });
});

describe("labels", () => {
  it("formats minutes and the end of day", () => {
    expect(minuteLabel(0)).toBe("12 AM");
    expect(minuteLabel(750)).toBe("12:30 PM");
    expect(minuteLabel(1440)).toBe("12 AM");
  });
  it("summarizes a one on one link", () => {
    expect(kindSummary(link)).toBe("One on one · 15 or 30 min · Google Meet");
  });
  it("summarizes office hours with seats and custom windows", () => {
    expect(
      kindSummary({
        ...link,
        kind: "OfficeHours",
        seats: 4,
        durations: [30],
        useWorkingHours: false,
        windows: [
          { dayOfWeek: 2, startMinute: 840, endMinute: 960 },
          { dayOfWeek: 4, startMinute: 840, endMinute: 960 },
        ],
      }),
    ).toBe("Office hours · 4 seats · 30 min · Google Meet · Tue, Thu, 2 PM to 4 PM");
  });
  it("labels the upcoming count", () => {
    expect(upcomingLabel(0)).toBe("No upcoming");
    expect(upcomingLabel(6)).toBe("6 upcoming");
  });
  it("keeps a saved value in a select that does not list it", () => {
    expect(withCurrent(DAILY_CAP_OPTIONS, 25, "25").map((o) => o.value)).toContain(25);
    expect(withCurrent(DAILY_CAP_OPTIONS, 3, "3")).toBe(DAILY_CAP_OPTIONS);
  });
});

describe("draft", () => {
  it("round trips a link through a draft and back to the same input", () => {
    const input = draftToInput(draftFromLink(link));
    expect(input).toMatchObject({
      title: "General meeting",
      slug: "chat",
      kind: "OneOnOne",
      seats: 1,
      durations: [15, 30],
      locationKind: "Meet",
      locationText: null,
      dailyCap: null,
      description: null,
    });
  });
  it("derives the address from the title until the address is edited", () => {
    const draft = { ...EMPTY_DRAFT, title: "Design office hours" };
    expect(effectiveSlug(draft)).toBe("design-office-hours");
    expect(effectiveSlug({ ...draft, slug: "oh", slugTouched: true })).toBe("oh");
  });
  it("omits an address too short to use so the server picks one", () => {
    expect(draftToInput({ ...EMPTY_DRAFT, title: "A" })).not.toHaveProperty("slug");
  });
  it("sends one seat for one on one links and the place only when it is not Meet", () => {
    const base = draftFromLink(link);
    expect(draftToInput({ ...base, seats: 9 }).seats).toBe(1);
    expect(draftToInput({ ...base, kind: "OfficeHours", seats: 9 }).seats).toBe(9);
    expect(draftToInput({ ...base, locationText: "Room 3" }).locationText).toBeNull();
    expect(draftToInput({ ...base, locationKind: "InPerson", locationText: " Room 3 " }).locationText).toBe("Room 3");
  });
  it("maps no limit to a null daily cap", () => {
    const base = draftFromLink(link);
    expect(draftToInput({ ...base, dailyCap: 0 }).dailyCap).toBeNull();
    expect(draftToInput({ ...base, dailyCap: 3 }).dailyCap).toBe(3);
  });
  it("counts each changed field once", () => {
    const base = draftFromLink(link);
    expect(changedCount(base, base)).toBe(0);
    expect(changedCount({ ...base, title: "Chat", bufferMin: 30 }, base)).toBe(2);
    expect(changedCount({ ...base, durations: [15, 30, 60] }, base)).toBe(1);
    expect(changedCount({ ...base, slug: "meet" }, base)).toBe(1);
    expect(changedCount({ ...base, windows: [{ dayOfWeek: 1, startMinute: 0, endMinute: 60 }] }, base)).toBe(1);
  });
  it("does not count an edit that saves as what is already there", () => {
    const base = draftFromLink(link);
    expect(changedCount({ ...base, title: `${base.title} ` }, base)).toBe(0);
    expect(changedCount({ ...base, seats: 9 }, base)).toBe(0);
    expect(changedCount({ ...base, locationText: "Room 3" }, base)).toBe(0);
    expect(changedCount({ ...base, slug: "" }, base)).toBe(1);
  });
  it("toggles lengths and keeps them sorted", () => {
    expect(toggleDuration([30], 15)).toEqual([15, 30]);
    expect(toggleDuration([15, 30], 15)).toEqual([30]);
  });
});

describe("mergeWindows", () => {
  const w = (dayOfWeek: number, start: number, end: number) => ({ dayOfWeek, startMinute: start, endMinute: end });

  it("joins overlapping and touching windows on the same day and sorts by day and time", () => {
    expect(mergeWindows([w(2, 900, 960), w(1, 600, 720), w(2, 780, 900), w(2, 840, 870)])).toEqual([
      w(1, 600, 720),
      w(2, 780, 960),
    ]);
  });

  it("keeps the same hours on different days apart and drops empty windows", () => {
    expect(mergeWindows([w(3, 600, 720), w(4, 600, 720), w(5, 600, 600)])).toEqual([w(3, 600, 720), w(4, 600, 720)]);
  });

  it("does not change the windows it was given", () => {
    const input = [w(2, 780, 900), w(2, 840, 960)];
    mergeWindows(input);
    expect(input).toEqual([w(2, 780, 900), w(2, 840, 960)]);
  });
});

describe("nextWeekStartIso", () => {
  it("is the coming Sunday in the host's zone", () => {
    expect(nextWeekStartIso(new Date("2026-12-01T15:00:00Z"), "America/New_York")).toBe("2026-12-06T00:00:00.000Z");
  });

  it("skips to the following Sunday when today is Sunday", () => {
    expect(nextWeekStartIso(new Date("2026-12-06T15:00:00Z"), "America/New_York")).toBe("2026-12-13T00:00:00.000Z");
  });

  it("uses the host's date, not UTC's, late in the evening", () => {
    expect(nextWeekStartIso(new Date("2026-12-06T03:00:00Z"), "America/New_York")).toBe("2026-12-06T00:00:00.000Z");
  });
});

describe("parseCustomDuration", () => {
  it.each([
    ["20", 20],
    [" 120 ", 120],
    ["5", 5],
    ["480", 480],
    ["7", null],
    ["0", null],
    ["485", null],
    ["1.5", null],
    ["-10", null],
    ["", null],
  ])("reads %j as %j", (text, minutes) => {
    expect(parseCustomDuration(text)).toBe(minutes);
  });
});

describe("failureMessage", () => {
  it("explains each server failure in plain words", () => {
    expect(failureMessage({ field: "slug", error: "slug_taken" })).toMatch(/already have a link/);
    expect(failureMessage({ field: "slug", error: "reserved" })).toMatch(/reserved/);
    expect(failureMessage({ field: "slug", error: "too_short" })).toMatch(/at least 2/);
    expect(failureMessage({ field: "windows", error: "invalid" })).toMatch(/weekly window/);
    expect(failureMessage({ field: "durations", error: "invalid" })).toMatch(/at least one length/);
    expect(failureMessage({ field: "title", error: "invalid" })).toMatch(/title/);
  });
});

describe("previewMonth", () => {
  const args = {
    year: 2026,
    month: 11,
    today: "2026-12-01",
    openWeekdays: new Set([1, 2, 3, 4, 5]),
    minNoticeMin: 1440,
    maxDaysAhead: 14,
  };
  const open = (weeks: ReturnType<typeof previewMonth>) =>
    weeks.flat().filter((c) => c?.open).map((c) => c!.day);

  it("opens working weekdays between the notice and the horizon", () => {
    expect(open(previewMonth(args))).toEqual([2, 3, 4, 7, 8, 9, 10, 11, 14, 15]);
  });
  it("lays December 2026 out from a Tuesday start in whole weeks", () => {
    const weeks = previewMonth(args);
    expect(weeks[0].findIndex((c) => c?.day === 1)).toBe(2);
    expect(weeks.every((w) => w.length === 7)).toBe(true);
  });
  it("opens nothing past the horizon", () => {
    expect(open(previewMonth({ ...args, month: 0, year: 2027 }))).toEqual([]);
  });
  it("reads open weekdays from working hours or the custom windows", () => {
    expect(openWeekdaysOf({ useWorkingHours: true, windows: [] }, [1, 3])).toEqual(new Set([1, 3]));
    expect(
      openWeekdaysOf({ useWorkingHours: false, windows: [{ dayOfWeek: 2, startMinute: 0, endMinute: 60 }] }, [1, 3]),
    ).toEqual(new Set([2]));
  });
});

describe("groupBookings", () => {
  const booking = (id: string, linkId: string, start: string, guestName: string, meeting: string | null = null) => ({
    id,
    linkId,
    linkTitle: linkId === "oh" ? "Design office hours" : "General meeting",
    start,
    end: start,
    guestName,
    guestEmail: `${guestName.toLowerCase()}@example.org`,
    scheduledMeetingId: meeting,
  });
  const links = [
    { id: "l1", kind: "OneOnOne" as const, seats: 1 },
    { id: "oh", kind: "OfficeHours" as const, seats: 4 },
  ];

  it("keeps one on one bookings as their own rows and sorts by time", () => {
    const rows = groupBookings(
      [booking("b2", "l1", "2026-12-07T15:00:00.000Z", "Mary"), booking("b1", "l1", "2026-12-03T16:30:00.000Z", "Grace")],
      links,
    );
    expect(rows.map((r) => r.guests[0].name)).toEqual(["Grace", "Mary"]);
    expect(rows.every((r) => r.seats === null)).toBe(true);
  });
  it("folds office hours bookings at the same time into one row with the seat count", () => {
    const rows = groupBookings(
      [
        booking("b1", "oh", "2026-12-03T19:00:00.000Z", "Ada", "m1"),
        booking("b2", "oh", "2026-12-03T19:00:00.000Z", "Grace", "m1"),
        booking("b3", "oh", "2026-12-03T19:00:00.000Z", "Mary", "m1"),
      ],
      links,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].guests).toHaveLength(3);
    expect(rows[0].seats).toBe(4);
    expect(rows[0].meetingId).toBe("m1");
  });
});
