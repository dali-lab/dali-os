import { afterEach, expect, it, vi } from "vitest";

vi.mock("~/calendar/components/WeekGrid", () => ({ EventDetailBody: () => null, popoverActionBtn: "" }));

import { bookingWhen } from "../BookingDetailPopover";

afterEach(() => vi.unstubAllEnvs());

it("gives the booking's time in the browser's zone, as its card on the grid does", () => {
  vi.stubEnv("TZ", "America/Los_Angeles");
  const item = { start: "2026-12-25T15:00:00Z", end: "2026-12-25T16:30:00Z", recurring: true };
  expect(bookingWhen(item as never)).toMatch(/Dec 25, 7:00 – 8:30 AM · Repeats$/);
});
