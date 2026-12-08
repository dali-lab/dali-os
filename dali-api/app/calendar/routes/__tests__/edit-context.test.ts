import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
  isNonMember: vi.fn(async () => false),
  forbidden: vi.fn(() => new Response("Forbidden", { status: 403 })),
}));
vi.mock("~/lib/db.server", () => ({
  prisma: {
    scheduledMeeting: { findUnique: vi.fn() },
    meetingException: { findUnique: vi.fn() },
    notification: { findMany: vi.fn(async () => []) },
    user: { findUnique: vi.fn(async () => ({ timeZone: "America/New_York" })) },
    workingHoursDay: { findMany: vi.fn(async () => []) },
  },
}));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn(async () => false) }));
vi.mock("~/lib/cors", () => ({
  withCors: vi.fn((_req: Request, res: Response) => res),
  handlePreflight: vi.fn(() => null),
}));
vi.mock("~/calendar/lib/calendar-participants.server", () => ({
  loadParticipantOptions: vi.fn(async () => ({ users: [], groups: [], mentorPairs: [] })),
}));

import { requireAuth } from "~/lib/auth";
import { prisma } from "~/lib/db.server";
import { loader } from "~/calendar/routes/api.scheduled-meetings.$id.edit-context";

const findMeeting = prisma.scheduledMeeting.findUnique as unknown as ReturnType<typeof vi.fn>;
const findException = prisma.meetingException.findUnique as unknown as ReturnType<typeof vi.fn>;

const SELECTED = new Date("2026-09-10T15:00:00.000Z");
const MOVED = new Date("2026-09-10T19:00:00.000Z");

const meeting = (over: Record<string, unknown> = {}) => ({
  id: "m1",
  title: "Sync",
  organizerId: "org1",
  status: "Confirmed",
  selectedAt: SELECTED,
  durationMinutes: 30,
  recurrenceRule: null,
  scopeType: "None",
  scopeId: null,
  participantUserIds: [],
  guestEmails: [],
  externalEventId: "gcal-1",
  location: null,
  description: null,
  rooms: [],
  ...over,
});

async function load() {
  const res = await loader({ request: new Request("http://localhost/x"), params: { id: "m1" } } as never);
  return (await res.json()) as { meeting: { startTime: string | null; durationMinutes: number } };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "org1", type: "member" } } as never);
  findMeeting.mockResolvedValue(meeting());
  findException.mockResolvedValue(null);
});

describe("edit-context start time", () => {
  it("is the series start for a meeting nobody moved", async () => {
    expect((await load()).meeting.startTime).toBe(SELECTED.toISOString());
  });

  it("is the moved time for a one-off that was dragged, so saving Edit doesn't move Google back", async () => {
    findException.mockResolvedValue({ overrideStart: MOVED, overrideDurationMin: 45, cancelled: false });
    const body = await load();
    expect(body.meeting.startTime).toBe(MOVED.toISOString());
    expect(body.meeting.durationMinutes).toBe(45);
    expect(findException).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { scheduledMeetingId_originalStart: { scheduledMeetingId: "m1", originalStart: SELECTED } },
      }),
    );
  });

  it("keeps the meeting's own duration when the drag only changed the start", async () => {
    findException.mockResolvedValue({ overrideStart: MOVED, overrideDurationMin: null, cancelled: false });
    expect((await load()).meeting.durationMinutes).toBe(30);
  });

  it("ignores the exception of a repeating meeting, whose first occurrence isn't its edit time", async () => {
    findMeeting.mockResolvedValue(meeting({ recurrenceRule: "FREQ=WEEKLY" }));
    findException.mockResolvedValue({ overrideStart: MOVED, overrideDurationMin: null, cancelled: false });
    expect((await load()).meeting.startTime).toBe(SELECTED.toISOString());
    expect(findException).not.toHaveBeenCalled();
  });

  it("ignores a cancelled exception", async () => {
    findException.mockResolvedValue({ overrideStart: null, overrideDurationMin: null, cancelled: true });
    expect((await load()).meeting.startTime).toBe(SELECTED.toISOString());
  });
});
