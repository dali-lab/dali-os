import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  db: { userCalendarLink: { findUnique: vi.fn() } },
  patch: vi.fn(),
  create: vi.fn(),
}));
vi.mock("~/lib/db.server", () => ({ prisma: h.db }));
vi.mock("~/calendar/lib/google-calendar.server", () => ({ patchGoogleCalendarEvent: h.patch, createGoogleCalendarEvent: h.create }));

import { GOOGLE_SAVE_FAILED, splitSeriesInGoogle } from "~/calendar/lib/series-cut.server";

const cut = {
  cut: new Date("2026-10-20T14:00:00Z"),
  newFirst: new Date("2026-10-20T15:00:00Z"),
  shiftMs: 3_600_000,
  parentRule: "FREQ=WEEKLY;UNTIL=20261020T135959Z",
  continuedRule: "FREQ=WEEKLY",
};
const args = (over: Record<string, unknown> = {}) => ({
  meeting: {
    externalEventId: "evt1",
    organizerCalendarLinkId: "l1",
    organizerCalendarId: null,
    recurrenceRule: "FREQ=WEEKLY",
    videoProvider: "GoogleMeet",
  },
  cut,
  title: "Sync",
  durationMinutes: 60,
  location: "",
  description: undefined,
  attendees: [{ email: "a@example.edu" }],
  timeZone: "America/New_York",
  ...over,
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  h.db.userCalendarLink.findUnique.mockResolvedValue({ id: "l1", enabled: true });
  h.patch.mockResolvedValue(undefined);
  h.create.mockResolvedValue({ eventId: "evt2", iCalUID: "u2", htmlLink: null, meetUrl: "https://meet.example/x" });
});

describe("splitSeriesInGoogle", () => {
  it("truncates the master and inserts the continuation with the continuation markers and a Meet link", async () => {
    const res = await splitSeriesInGoogle(args());
    expect(res).toEqual({ ok: true, split: { eventId: "evt2", iCalUID: "u2", meetUrl: "https://meet.example/x" } });
    expect(h.patch.mock.calls[0]![0]).toMatchObject({ eventId: "evt1", recurrenceRule: cut.parentRule, location: "", sendUpdates: "all" });
    expect(h.patch.mock.calls[0]![0]).not.toHaveProperty("description");
    expect(h.create.mock.calls[0]![0]).toMatchObject({
      startIso: cut.newFirst.toISOString(),
      endIso: "2026-10-20T16:00:00.000Z",
      recurrenceRule: "FREQ=WEEKLY",
      addMeet: true,
      privateProperties: { daliContinuesFrom: "evt1", daliCut: cut.cut.toISOString() },
    });
  });

  it("does nothing in Google when the organizer's link is off", async () => {
    h.db.userCalendarLink.findUnique.mockResolvedValue({ id: "l1", enabled: false });
    expect(await splitSeriesInGoogle(args())).toEqual({ ok: true, split: null });
    expect(h.patch).not.toHaveBeenCalled();
  });

  it("fails without inserting when the master can't be truncated", async () => {
    h.patch.mockRejectedValue(new Error("403"));
    expect(await splitSeriesInGoogle(args())).toEqual({ ok: false, error: GOOGLE_SAVE_FAILED });
    expect(h.create).not.toHaveBeenCalled();
  });

  it("restores the master's rule when the insert fails", async () => {
    h.create.mockRejectedValue(new Error("500"));
    expect(await splitSeriesInGoogle(args())).toEqual({ ok: false, error: GOOGLE_SAVE_FAILED });
    expect(h.patch.mock.calls.at(-1)![0]).toMatchObject({ eventId: "evt1", recurrenceRule: "FREQ=WEEKLY" });
  });
});
