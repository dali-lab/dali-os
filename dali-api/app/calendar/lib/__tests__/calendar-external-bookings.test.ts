import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/calendar/lib/general-calendar", () => ({
  isGeneralCalendarEvent: vi.fn(() => false),
}));

import { prisma } from "~/lib/db.server";
import { meetingsForExternalEvents } from "~/calendar/lib/calendar-external.server";
import type { CalendarEvent } from "~/calendar/lib/google-calendar.server";

const mockPrisma = prisma as unknown as {
  scheduledMeeting: { findMany: ReturnType<typeof vi.fn>; update: ReturnType<typeof vi.fn> };
};

const event: CalendarEvent = {
  eventId: "evt-1",
  calendarId: "cal-x",
  linkId: "link-1",
  startIso: "2026-12-03T16:30:00.000Z",
  endIso: "2026-12-03T17:00:00.000Z",
  allDay: false,
  title: "General meeting with Grace Hopper",
  writable: true,
};

const meeting = (bookings: unknown) => ({
  id: "m1",
  organizerId: "host-1",
  externalEventId: "evt-1",
  iCalUID: null,
  isCoreMeeting: false,
  meetingType: null,
  participantUserIds: [] as string[],
  selectedAt: new Date("2026-12-03T16:30:00.000Z"),
  createdAt: new Date("2026-11-01T00:00:00.000Z"),
  durationMinutes: 30,
  recurrenceRule: null,
  exceptions: [],
  notePages: [],
  whiteboardPage: null,
  timeEntries: [],
  bookings,
});

beforeEach(() => {
  vi.clearAllMocks();
  mockPrisma.scheduledMeeting.update.mockResolvedValue({});
});

describe("meetingsForExternalEvents bookings", () => {
  it("asks only for confirmed bookings on links the viewer owns", async () => {
    mockPrisma.scheduledMeeting.findMany.mockResolvedValue([meeting([])]);
    await meetingsForExternalEvents([event], "host-1", false, true);
    const select = mockPrisma.scheduledMeeting.findMany.mock.calls[0][0].select;
    expect(select.bookings.where).toEqual({ status: "Confirmed", link: { ownerId: "host-1" } });
  });

  it("attaches the guest, note and link to the meeting", async () => {
    mockPrisma.scheduledMeeting.findMany.mockResolvedValue([
      meeting([
        {
          id: "b1",
          guestName: "Grace Hopper",
          guestEmail: "grace@example.org",
          note: "Hoping to talk through an app idea.",
          link: { id: "l1", title: "General meeting", artSalt: "x" },
        },
      ]),
    ]);
    const result = await meetingsForExternalEvents([event], "host-1", false, true);
    expect(result.get("evt-1")?.bookings).toEqual([
      {
        id: "b1",
        linkId: "l1",
        linkTitle: "General meeting",
        artSalt: "x",
        guestName: "Grace Hopper",
        guestEmail: "grace@example.org",
        note: "Hoping to talk through an app idea.",
      },
    ]);
  });

  it("leaves bookings off a meeting that did not come from a link", async () => {
    mockPrisma.scheduledMeeting.findMany.mockResolvedValue([meeting([])]);
    const result = await meetingsForExternalEvents([event], "host-1", false, true);
    expect(result.get("evt-1")).not.toHaveProperty("bookings");
  });
});
