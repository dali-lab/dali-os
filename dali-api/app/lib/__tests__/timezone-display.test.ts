import { describe, it, expect } from "vitest";
import { formatZoneShort,
  APPLICATION_TZ,
  resolveUserTimeZone,
  formatInTimeZone,
  formatDateTimeInZone,
  formatDateShortInZone,
  zonedDayLabel,
  formatZoneLabel,
  formatDualTime,
  formatInstantWithZoneLabel,
  zonedDateTimeLocalToUtc,
  zoneName,
  zonesKeepSameTime,
  shouldOfferZoneChange,
} from "~/lib/timezone";

// A winter (standard-time) instant and a summer (DST) instant. Both are safe
// probes because zone offsets differ predictably: Mar 5 2026 is before US DST
// (which begins Mar 8 2026), Jul 1 2026 is inside it.
const WINTER = new Date("2026-03-05T19:30:00Z"); // 2:30 PM EST / 11:30 AM PST
const SUMMER = new Date("2026-07-01T18:00:00Z"); // 2:00 PM EDT / 11:00 AM PDT

describe("resolveUserTimeZone", () => {
  it("falls back to the application zone for null/undefined", () => {
    expect(resolveUserTimeZone(null)).toBe(APPLICATION_TZ);
    expect(resolveUserTimeZone(undefined)).toBe(APPLICATION_TZ);
    expect(resolveUserTimeZone({ timeZone: null })).toBe(APPLICATION_TZ);
  });

  it("falls back to the application zone for an invalid IANA string", () => {
    expect(resolveUserTimeZone({ timeZone: "Not/AZone" })).toBe(APPLICATION_TZ);
    expect(resolveUserTimeZone({ timeZone: "" })).toBe(APPLICATION_TZ);
  });

  it("passes a valid zone through", () => {
    expect(resolveUserTimeZone({ timeZone: "America/Los_Angeles" })).toBe(
      "America/Los_Angeles",
    );
  });
});

describe("formatInTimeZone (hydration determinism)", () => {
  // The output is a pure function of (instant, zone) because the zone is
  // explicit — it never consults the runtime's local zone. This is what keeps
  // the UTC server and the browser client producing identical strings.
  it("renders the same instant differently per explicit zone", () => {
    expect(
      formatInTimeZone(WINTER, "America/New_York", { hour: "numeric", minute: "2-digit" }),
    ).toBe("2:30 PM");
    expect(
      formatInTimeZone(WINTER, "America/Los_Angeles", { hour: "numeric", minute: "2-digit" }),
    ).toBe("11:30 AM");
  });

  it("is DST-correct for summer instants", () => {
    expect(
      formatInTimeZone(SUMMER, "America/New_York", { hour: "numeric", minute: "2-digit" }),
    ).toBe("2:00 PM");
    expect(
      formatInTimeZone(SUMMER, "America/Los_Angeles", { hour: "numeric", minute: "2-digit" }),
    ).toBe("11:00 AM");
  });
});

describe("formatDateTimeInZone / formatDateShortInZone", () => {
  it("formats a full date-time in the given zone", () => {
    expect(formatDateTimeInZone(WINTER, "America/New_York")).toBe("Mar 5, 2026 at 2:30 PM");
    expect(formatDateTimeInZone(WINTER, "America/Los_Angeles")).toBe(
      "Mar 5, 2026 at 11:30 AM",
    );
  });

  it("formats a short date in the given zone", () => {
    expect(formatDateShortInZone(WINTER, "America/New_York")).toBe("Mar 5, 2026");
    // Tokyo is +9, so this UTC instant lands on Mar 6 there.
    expect(formatDateShortInZone(WINTER, "Asia/Tokyo")).toBe("Mar 6, 2026");
  });
});

describe("formatInstantWithZoneLabel", () => {
  // The notification formatter: meeting invites, meeting reminders, task due
  // reminders and interview assignments all read a start through this, so what
  // lands in the desktop banner is a sentence, never a machine timestamp.
  it("reads as a human date with a generic zone name", () => {
    expect(formatInstantWithZoneLabel(SUMMER, "America/New_York")).toBe(
      "Wed, Jul 1, 2:00 PM ET",
    );
    expect(formatInstantWithZoneLabel(WINTER, "America/Los_Angeles")).toBe(
      "Thu, Mar 5, 11:30 AM PT",
    );
  });

  // Generic names carry no daylight/standard distinction, which is the point:
  // the label is the same either side of a DST boundary.
  it("reads the same label in winter and summer", () => {
    expect(formatInstantWithZoneLabel(WINTER, "America/New_York")).toContain("ET");
    expect(formatInstantWithZoneLabel(SUMMER, "America/New_York")).toContain("ET");
  });

  // The regression this covers: the abbreviation style only names US zones, so
  // every international member used to read a raw offset ("GMT+9", "GMT+5:30").
  it("names non-US zones instead of printing an offset", () => {
    expect(formatInstantWithZoneLabel(SUMMER, "Asia/Tokyo")).toBe(
      "Thu, Jul 2, 3:00 AM Japan Time",
    );
    expect(formatInstantWithZoneLabel(SUMMER, "Asia/Kolkata")).toBe(
      "Wed, Jul 1, 11:30 PM India Time",
    );
  });

  // The UTC family is a valid stored User.timeZone but Intl leaves it unnamed,
  // so it falls through to the abbreviation rather than reading "GMT+0".
  it("spells the UTC family as UTC", () => {
    for (const zone of ["UTC", "Etc/UTC", "GMT"]) {
      expect(formatInstantWithZoneLabel(SUMMER, zone)).toBe("Wed, Jul 1, 6:00 PM UTC");
    }
  });

  it("never emits an ISO timestamp or a bare offset for a real zone", () => {
    for (const zone of Intl.supportedValuesOf("timeZone")) {
      const text = formatInstantWithZoneLabel(SUMMER, zone);
      expect(text).not.toMatch(/\d{4}-\d{2}-\d{2}T/);
      expect(text).not.toMatch(/GMT[+-]/);
    }
  });
});

describe("zonedDayLabel", () => {
  const now = new Date("2026-03-06T12:00:00Z");

  it("labels the same zoned day as Today", () => {
    expect(zonedDayLabel(now, now, "America/New_York")).toBe("Today");
  });

  it("computes the day boundary in the target zone, not the host zone", () => {
    // 2026-03-06T02:00Z is Mar 5 21:00 in New York but Mar 6 11:00 in Tokyo.
    const instant = new Date("2026-03-06T02:00:00Z");
    expect(zonedDayLabel(instant, now, "America/New_York")).toBe("Yesterday");
    expect(zonedDayLabel(instant, now, "Asia/Tokyo")).toBe("Today");
  });

  it("falls back to a formatted date beyond yesterday", () => {
    const old = new Date("2026-02-01T12:00:00Z");
    expect(zonedDayLabel(old, now, "America/New_York")).toBe("February 1");
  });
});

describe("formatZoneLabel", () => {
  it("includes the city and a UTC offset", () => {
    const label = formatZoneLabel("America/Los_Angeles");
    expect(label).toContain("Los Angeles");
    expect(label).toMatch(/UTC[+-]\d/);
  });

  it("returns the raw value for an invalid zone", () => {
    expect(formatZoneLabel("garbage")).toBe("garbage");
    expect(formatZoneLabel(null)).toBe("");
  });
});

describe("zonedDateTimeLocalToUtc", () => {
  it("reads a datetime-local string as a wall time in the given zone", () => {
    // 2:00 PM entered for a summer date is 18:00Z in ET (EDT, UTC-4).
    expect(zonedDateTimeLocalToUtc("2026-07-01T14:00", "America/New_York")!.toISOString()).toBe(
      "2026-07-01T18:00:00.000Z",
    );
    // Winter date shifts by an hour (EST, UTC-5).
    expect(zonedDateTimeLocalToUtc("2026-03-05T14:30", "America/New_York")!.toISOString()).toBe(
      "2026-03-05T19:30:00.000Z",
    );
  });

  it("round-trips with formatInTimeZone — the wall clock survives", () => {
    // The bug this guards: input parsed zone-naive shows shifted on display.
    const instant = zonedDateTimeLocalToUtc("2026-07-01T14:00", APPLICATION_TZ)!;
    expect(
      formatInTimeZone(instant, APPLICATION_TZ, { hour: "numeric", minute: "2-digit" }),
    ).toBe("2:00 PM");
  });

  it("treats a date-only string as local midnight", () => {
    expect(zonedDateTimeLocalToUtc("2026-07-01", "America/New_York")!.toISOString()).toBe(
      "2026-07-01T04:00:00.000Z",
    );
  });

  it.each(["2026-07-01T14:00:00Z", "2026-07-01T10:00-04:00", "2026-07-01T14:00:00.000+0000"])(
    "keeps the offset a string names: %s",
    (value) => {
      expect(zonedDateTimeLocalToUtc(value, "America/New_York")!.toISOString()).toBe("2026-07-01T14:00:00.000Z");
    },
  );

  it("reads a space between the day and the time like a T", () => {
    expect(zonedDateTimeLocalToUtc("2026-04-01 23:59", "America/New_York")!.toISOString()).toBe("2026-04-02T03:59:00.000Z");
    expect(zonedDateTimeLocalToUtc("2026-04-01 23:59:00-04:00", "UTC")!.toISOString()).toBe("2026-04-02T03:59:00.000Z");
  });

  it("returns null for empty or malformed input", () => {
    expect(zonedDateTimeLocalToUtc("", APPLICATION_TZ)).toBeNull();
    expect(zonedDateTimeLocalToUtc(null, APPLICATION_TZ)).toBeNull();
    expect(zonedDateTimeLocalToUtc("not-a-date", APPLICATION_TZ)).toBeNull();
  });
});

describe("formatDualTime", () => {
  it("shows the anchor plus the viewer's local time when they differ", () => {
    expect(formatDualTime(SUMMER, "America/Los_Angeles", "America/New_York")).toBe(
      "2:00 PM ET · 11:00 AM your time (PT)",
    );
  });

  // A remote applicant outside the US used to read their own time as a raw
  // offset ("(GMT+5:30)"), which is the least reassuring way to state when an
  // interview is.
  it("names the viewer's zone rather than printing an offset", () => {
    expect(formatDualTime(SUMMER, "Asia/Kolkata", "America/New_York")).toBe(
      "2:00 PM ET · 11:30 PM your time (India Time)",
    );
    expect(formatDualTime(SUMMER, "Asia/Tokyo", "America/New_York")).toBe(
      "2:00 PM ET · 3:00 AM your time (Japan Time)",
    );
  });

  it("collapses to the anchor alone when the viewer zone matches or is unknown", () => {
    expect(formatDualTime(SUMMER, "America/New_York", "America/New_York")).toBe("2:00 PM ET");
    expect(formatDualTime(SUMMER, null, "America/New_York")).toBe("2:00 PM ET");
    expect(formatDualTime(SUMMER, "garbage", "America/New_York")).toBe("2:00 PM ET");
  });

  // Toronto shares New York's wall clock and its zone name, so there is nothing
  // to add — the collapse the generic label has to keep doing.
  it("still collapses a different zone that reads identically", () => {
    expect(formatDualTime(SUMMER, "America/Toronto", "America/New_York")).toBe("2:00 PM ET");
  });
});

describe("zonesKeepSameTime", () => {
  it("treats renamed aliases as the same zone", () => {
    expect(zonesKeepSameTime("Asia/Calcutta", "Asia/Kolkata", WINTER)).toBe(true);
    expect(zonesKeepSameTime("Europe/Kiev", "Europe/Kyiv", WINTER)).toBe(true);
  });

  it("catches zones that only differ across a DST change", () => {
    expect(zonesKeepSameTime("America/Phoenix", "America/Denver", WINTER)).toBe(false);
  });

  it("separates zones with different offsets", () => {
    expect(zonesKeepSameTime("America/New_York", "America/Chicago", WINTER)).toBe(false);
  });

  it("rejects an invalid zone", () => {
    expect(zonesKeepSameTime("Not/AZone", "America/New_York", WINTER)).toBe(false);
  });
});

describe("shouldOfferZoneChange", () => {
  it("stays quiet before a zone is detected", () => {
    expect(shouldOfferZoneChange(null, "America/New_York", null, WINTER)).toBe(false);
  });

  it("stays quiet when the device reports an alias of the saved zone", () => {
    expect(shouldOfferZoneChange("Asia/Calcutta", "Asia/Kolkata", null, WINTER)).toBe(false);
  });

  it("offers a real change", () => {
    expect(shouldOfferZoneChange("America/Chicago", "America/New_York", null, WINTER)).toBe(true);
  });

  it("stays quiet when an alias of the detected zone was dismissed", () => {
    expect(
      shouldOfferZoneChange("Asia/Calcutta", "America/New_York", "Asia/Kolkata", WINTER),
    ).toBe(false);
  });

  it("offers again when a different zone was dismissed", () => {
    expect(
      shouldOfferZoneChange("America/Chicago", "America/New_York", "Europe/London", WINTER),
    ).toBe(true);
  });
});

describe("zoneName", () => {
  it("names the zone for a sentence, whatever the season", () => {
    expect(zoneName("America/New_York")).toBe("Eastern time");
  });

  it("falls back to the zone itself where it has no name", () => {
    expect(zoneName("UTC")).toBe("UTC");
  });
});

describe("formatZoneShort", () => {
  it("uses the region's short name where it has one, else the city", () => {
    expect(formatZoneShort("America/New_York")).toBe("ET");
    expect(formatZoneShort("America/Los_Angeles")).toBe("PT");
    expect(formatZoneShort("Asia/Kolkata")).toBe("Kolkata");
    expect(formatZoneShort("America/Argentina/Buenos_Aires")).toBe("Buenos Aires");
  });

  it("gives back a zone it doesn't know", () => {
    expect(formatZoneShort("Mars/Olympus")).toBe("Mars/Olympus");
  });
});
