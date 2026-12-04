import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeCalendarList, fakeEventPages, fakeGcalEnabled, setFakeCalendarColor } from "~/calendar/lib/fake-gcal.server";

const WEEK = new URLSearchParams({
  timeMin: "2026-12-07T00:00:00.000Z",
  timeMax: "2026-12-14T00:00:00.000Z",
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("fakeGcalEnabled", () => {
  it("is off without the flag", () => {
    vi.stubEnv("FAKE_GCAL", "");
    expect(fakeGcalEnabled()).toBe(false);
  });

  it("is on with FAKE_GCAL=1 outside production", () => {
    vi.stubEnv("FAKE_GCAL", "1");
    expect(fakeGcalEnabled()).toBe(true);
  });

  it("stays off in production even with the flag", () => {
    vi.stubEnv("FAKE_GCAL", "1");
    vi.stubEnv("NODE_ENV", "production");
    expect(fakeGcalEnabled()).toBe(false);
  });
});

describe("fakeCalendarList", () => {
  it("returns a primary calendar keyed by the account email plus a sub-calendar", () => {
    const list = fakeCalendarList("ada.fake@example.com");
    expect(list[0]).toMatchObject({
      id: "ada.fake@example.com",
      primary: true,
      accessRole: "owner",
    });
    expect(list[1].id).toBe("projects.ada.fake@example.com");
    for (const c of list) expect(c.backgroundColor).toMatch(/^#/);
  });

  it("applies a color override set through setFakeCalendarColor", () => {
    const before = fakeCalendarList("recolor.fake@example.com");
    expect(before[0].backgroundColor).not.toBe("#d50000");
    setFakeCalendarColor("recolor.fake@example.com", "#d50000");
    const after = fakeCalendarList("recolor.fake@example.com");
    expect(after[0].backgroundColor).toBe("#d50000");
    expect(after[1].backgroundColor).toBe(before[1].backgroundColor);
  });
});

describe("fakeEventPages", () => {
  it("returns deterministic events inside the window, sorted by start", () => {
    const a = fakeEventPages("ada.fake@example.com", WEEK);
    const b = fakeEventPages("ada.fake@example.com", WEEK);
    expect(a.length).toBeGreaterThan(5);
    expect(a).toEqual(b);
    const min = Date.parse(WEEK.get("timeMin")!);
    const max = Date.parse(WEEK.get("timeMax")!);
    let prev = -Infinity;
    for (const e of a) {
      const start = Date.parse(e.start.dateTime ?? `${e.start.date}T00:00:00.000Z`);
      const end = Date.parse(e.end.dateTime ?? `${e.end.date}T00:00:00.000Z`);
      expect(end).toBeGreaterThan(min);
      expect(start).toBeLessThan(max);
      expect(start).toBeGreaterThanOrEqual(prev);
      prev = start;
    }
  });

  it("gives different calendars different events", () => {
    const a = fakeEventPages("ada.fake@example.com", WEEK);
    const b = fakeEventPages("grace.fake@example.com", WEEK);
    expect(a.map((e) => e.start.dateTime)).not.toEqual(b.map((e) => e.start.dateTime));
  });

  it("marks the account owner as the self attendee on primary-calendar events", () => {
    const events = fakeEventPages("ada.fake@example.com", WEEK);
    const withPeople = events.filter((e) => e.attendees?.length);
    expect(withPeople.length).toBeGreaterThan(0);
    for (const e of withPeople) {
      const self = e.attendees!.find((a) => a.self);
      expect(self?.email).toBe("ada.fake@example.com");
    }
  });

  it("filters by the q param like Google's free-text search", () => {
    const all = fakeEventPages("ada.fake@example.com", WEEK);
    const params = new URLSearchParams(WEEK);
    params.set("q", "standup");
    const filtered = fakeEventPages("ada.fake@example.com", params);
    expect(filtered.length).toBeGreaterThan(0);
    expect(filtered.length).toBeLessThan(all.length);
    for (const e of filtered) expect(e.summary.toLowerCase()).toContain("standup");
  });

  it("returns nothing without a time window", () => {
    expect(fakeEventPages("ada.fake@example.com", new URLSearchParams())).toEqual([]);
  });
});

describe("fakeEventById", () => {
  it("resolves any listed event by its id, and misses unknown ids", async () => {
    const { fakeEventById } = await import("~/calendar/lib/fake-gcal.server");
    const all = fakeEventPages("ada.fake@example.com", WEEK);
    expect(all.length).toBeGreaterThan(0);
    for (const e of all.slice(0, 5)) {
      expect(fakeEventById("ada.fake@example.com", e.id)).toEqual(e);
    }
    expect(fakeEventById("ada.fake@example.com", "fake-123-2026-12-08-99")).toBeNull();
    expect(fakeEventById("ada.fake@example.com", "not-a-fake-id")).toBeNull();
    // Another calendar's hash never matches this calendar's ids.
    expect(fakeEventById("projects.ada.fake@example.com", all[0].id)).toBeNull();
  });
});
