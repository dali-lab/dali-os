import { afterEach, describe, it, expect, vi } from "vitest";

// The route module pulls in its own server half (Prisma, Google) at import
// time. Only shouldRevalidate is under test here, so stub that half out.
vi.mock("~/calendar/lib/calendar-loader.server", () => ({ loadCalendarData: vi.fn() }));
vi.mock("~/calendar/lib/calendar-actions.server", () => ({ submitCalendarAction: vi.fn() }));

import { rememberLoadedWindow, shouldRevalidate } from "~/calendar/routes/calendar";
import { fetchWindow, parseAnchor } from "~/calendar/lib/view-window";

const url = (search: string) => new URL(`https://dali.test/calendar${search}`);

function check(args: {
  current: string;
  next: string;
  formMethod?: string;
  defaultShouldRevalidate?: boolean;
}) {
  return shouldRevalidate({
    currentUrl: url(args.current),
    nextUrl: url(args.next),
    formMethod: args.formMethod,
    defaultShouldRevalidate: args.defaultShouldRevalidate ?? true,
  });
}

describe("calendar shouldRevalidate", () => {
  // The optimisation: month/week/day are derived on the client from data
  // already in hand, so switching view shouldn't wait on a Google round-trip.
  it("skips the loader when only the view changed", () => {
    expect(check({ current: "?view=week&anchor=2026-09-06", next: "?view=month&anchor=2026-09-06" })).toBe(false);
  });

  // The counterpart to the mutation case below: a hand-rolled `fetch()` write
  // (the timesheet's add/edit/delete, and this page's several /api writes) is
  // invisible to the router, so the `revalidator.revalidate()` that follows it
  // arrives with no formMethod and an unchanged URL. Skipping that left the
  // entry in Postgres and off the grid. A view switch always changes a param,
  // so an identical URL is never the case this guard exists to skip.
  it("reloads when the URL is unchanged — an explicit revalidate", () => {
    expect(check({ current: "?view=week", next: "?view=week" })).toBe(true);
  });

  it("skips a param-only change even with no form method", () => {
    expect(check({ current: "?view=day", next: "?view=week" })).toBe(false);
  });

  it("keeps the loaded data when a tab or the settings dialog opens", () => {
    expect(check({ current: "?view=week", next: "?view=week&tab=timesheet" })).toBe(false);
    expect(check({ current: "?view=week", next: "?view=week&settings=calendars" })).toBe(false);
  });

  it("reloads when the anchor moves to another week", () => {
    expect(check({ current: "?view=week&anchor=2026-09-06", next: "?view=week&anchor=2026-09-13" })).toBe(true);
  });

  // The regression this guards: every action on this screen posts to the
  // current location, so the URL is identical before and after. Without the
  // form-method check the comparison above reads that as "nothing changed" and
  // skips the loader — leaving a just-created event or time entry off the grid
  // until the next window focus, which looked like the write never happened.
  it("reloads after a mutation even though the URL is unchanged", () => {
    expect(check({ current: "?view=week", next: "?view=week", formMethod: "POST" })).toBe(true);
  });

  it("reloads after a mutation whose method arrives lowercase", () => {
    expect(check({ current: "?view=week", next: "?view=week", formMethod: "post" })).toBe(true);
  });

  it("still skips a GET form submission that only changed the view", () => {
    expect(check({ current: "?view=week", next: "?view=day", formMethod: "GET" })).toBe(false);
  });

  it("defers to the router when it has already decided not to revalidate", () => {
    expect(
      check({ current: "?view=week", next: "?view=week", formMethod: "POST", defaultShouldRevalidate: false }),
    ).toBe(false);
  });

  describe("with a window already loaded", () => {
    const NY = "America/New_York";
    const loadedAt = (anchor: string) => {
      const w = fetchWindow(NY, parseAnchor(anchor));
      rememberLoadedWindow({ timezone: NY, fetchStartIso: w.start.toISOString(), fetchEndIso: w.end.toISOString() });
    };
    afterEach(() => rememberLoadedWindow(null));

    it("pages to the next week from data in hand", () => {
      loadedAt("2026-09-16");
      expect(check({ current: "?view=week&anchor=2026-09-16", next: "?view=week&anchor=2026-09-23" })).toBe(false);
    });

    it("jumps to Today without a reload when today is in the loaded window", () => {
      loadedAt(new Date().toISOString().slice(0, 10));
      expect(check({ current: "?view=day&anchor=2020-01-01", next: "?view=day" })).toBe(false);
    });

    it("reloads when the new range runs past the loaded window", () => {
      loadedAt("2026-09-16");
      expect(check({ current: "?view=month&anchor=2026-09-16", next: "?view=month&anchor=2026-10-16" })).toBe(true);
    });

    it("reloads when another param changed alongside the anchor", () => {
      loadedAt("2026-09-16");
      expect(check({ current: "?anchor=2026-09-16", next: "?anchor=2026-09-23&calendar_linked=1" })).toBe(true);
    });

    it("still reloads after a mutation", () => {
      loadedAt("2026-09-16");
      expect(check({ current: "?anchor=2026-09-16", next: "?anchor=2026-09-23", formMethod: "POST" })).toBe(true);
    });
  });
});
