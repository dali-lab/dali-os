import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: { user: { findUnique: vi.fn() }, scheduledMeeting: { findMany: vi.fn() } },
}));

import { prisma } from "~/lib/db.server";
import { buildProjectCalendar } from "~/projects/lib/project-calendar.server";

const m = prisma as any;
const now = new Date("2026-10-15T12:00:00.000Z");

const build = () =>
  buildProjectCalendar({
    request: new Request("http://localhost/projects/p1"),
    viewerId: "u1",
    projectId: "p1",
    calendarEmail: null,
    epics: [],
    now,
  });

beforeEach(() => {
  vi.resetAllMocks();
  m.user.findUnique.mockResolvedValue({ timeZone: "America/New_York" });
});

describe("buildProjectCalendar meeting notes", () => {
  it("reads live notes only, so a chip never links to a trashed note", async () => {
    m.scheduledMeeting.findMany.mockResolvedValue([]);

    await build();

    expect(m.scheduledMeeting.findMany.mock.calls[0][0].select.notePages.where).toEqual({ archivedAt: null });
  });

  it("links a chip to the note of its occurrence, and to nothing when it has none", async () => {
    const start = new Date("2026-10-20T15:00:00.000Z");
    m.scheduledMeeting.findMany.mockResolvedValue([
      {
        id: "m1",
        title: "Sync",
        selectedAt: start,
        durationMinutes: 60,
        recurrenceRule: null,
        notePages: [{ id: "note1", meetingOccurrenceStart: start }],
        exceptions: [],
      },
      {
        id: "m2",
        title: "Retro",
        selectedAt: new Date("2026-10-21T15:00:00.000Z"),
        durationMinutes: 60,
        recurrenceRule: null,
        notePages: [],
        exceptions: [],
      },
    ]);

    const { events } = await build();

    expect(events.find((e) => e.label === "Sync")?.href).toBe("/documents/note1");
    expect(events.find((e) => e.label === "Retro")?.href).toBeNull();
  });
});
