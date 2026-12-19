import { describe, it, expect, beforeEach, vi } from "vitest";

const prisma = vi.hoisted(() => ({
  educationSession: { findMany: vi.fn() },
  interview: { findMany: vi.fn() },
}));
vi.mock("~/lib/db.server", () => ({ prisma }));
vi.mock("~/hiring/lib/public-hiring-events.server", () => ({ listPublicHiringEvents: vi.fn() }));

import { listPublicHiringEvents } from "~/hiring/lib/public-hiring-events.server";

import { loadDaliScheduleEvents, withoutInvitedCopies } from "~/calendar/lib/dali-schedule-events.server";

const WINDOW = { start: new Date("2026-11-01T00:00:00Z"), end: new Date("2026-11-08T00:00:00Z") };

const session = (over: Record<string, unknown> = {}) => ({
  id: "s1",
  sequence: 2,
  title: "Figma basics",
  datetime: new Date("2026-11-03T22:00:00Z"),
  endsAt: new Date("2026-11-03T23:30:00Z"),
  location: "Sudikoff 045",
  notes: "Bring a laptop",
  inviteEventId: "gev1",
  offering: { id: "off1", title: "Intro to Design" },
  ...over,
});

const interview = (over: Record<string, unknown> = {}) => ({
  id: "iv1",
  startTime: new Date("2026-11-04T15:00:00Z"),
  endTime: new Date("2026-11-04T15:30:00Z"),
  videoUrl: "https://meet.google.com/abc",
  zoomJoinUrl: null,
  room: null,
  domainApplication: { domain: { displayName: "Engineering" } },
  ...over,
});

beforeEach(() => {
  vi.resetAllMocks();
  prisma.educationSession.findMany.mockResolvedValue([]);
  prisma.interview.findMany.mockResolvedValue([]);
  vi.mocked(listPublicHiringEvents).mockResolvedValue([]);
});

describe("loadDaliScheduleEvents", () => {
  it("reads only sessions of offerings the viewer is approved in", async () => {
    await loadDaliScheduleEvents("u1", WINDOW, { portal: true });
    const where = prisma.educationSession.findMany.mock.calls[0][0].where;
    expect(where.offering).toEqual({
      status: { not: "Draft" },
      applications: { some: { applicantUserId: "u1", status: "Approved" } },
    });
    expect(where.datetime.lt).toEqual(WINDOW.end);
  });

  it("draws a session as a read-only event linking to the portal course hub", async () => {
    prisma.educationSession.findMany.mockResolvedValue([session()]);
    const [s] = await loadDaliScheduleEvents("u1", WINDOW, { portal: true });
    expect(s.event).toEqual({
      startIso: "2026-11-03T22:00:00.000Z",
      endIso: "2026-11-03T23:30:00.000Z",
      title: "Intro to Design: 2. Figma basics",
      color: null,
      writable: false,
      description: "Bring a laptop",
      location: "Sudikoff 045",
      links: [{ label: "Open course", href: "/portal/education/off1/hub", kind: "source" }],
    });
    expect(s.event.eventId).toBeUndefined();
    expect(s.event.linkId).toBeUndefined();
  });

  it("links a member to the member course hub", async () => {
    prisma.educationSession.findMany.mockResolvedValue([session()]);
    const [s] = await loadDaliScheduleEvents("u1", WINDOW, { portal: false });
    expect(s.event.links).toEqual([{ label: "Open course", href: "/education/off1/hub", kind: "source" }]);
  });

  it("drops a session that ended before the window", async () => {
    prisma.educationSession.findMany.mockResolvedValue([
      session({ datetime: new Date("2026-10-31T20:00:00Z"), endsAt: new Date("2026-10-31T21:00:00Z") }),
    ]);
    expect(await loadDaliScheduleEvents("u1", WINDOW, { portal: true })).toEqual([]);
  });

  it("reads only the viewer's scheduled interviews in the window", async () => {
    await loadDaliScheduleEvents("u1", WINDOW, { portal: true });
    expect(prisma.interview.findMany.mock.calls[0][0].where).toEqual({
      status: "Scheduled",
      startTime: { lt: WINDOW.end },
      endTime: { gt: WINDOW.start },
      domainApplication: { application: { userId: "u1" } },
    });
  });

  it("draws an online interview with its join link", async () => {
    prisma.interview.findMany.mockResolvedValue([interview()]);
    const [iv] = await loadDaliScheduleEvents("u1", WINDOW, { portal: true });
    expect(iv.event).toMatchObject({
      title: "DALI interview: Engineering",
      location: "Online",
      writable: false,
      links: [
        { label: "Join video call", href: "https://meet.google.com/abc", kind: "video" },
        { label: "Open application", href: "/portal/hiring", kind: "source" },
      ],
    });
  });

  it("draws an in-person interview with its room and no join link", async () => {
    prisma.interview.findMany.mockResolvedValue([interview({ room: { name: "Pod Appa" } })]);
    const [iv] = await loadDaliScheduleEvents("u1", WINDOW, { portal: true });
    expect(iv.event.location).toBe("Pod Appa, DALI Lab");
    expect(iv.event.links).toEqual([{ label: "Open application", href: "/portal/hiring", kind: "source" }]);
  });
});

describe("hiring events", () => {
  const hiringEvent = {
    id: "h1",
    kind: "InfoSession" as const,
    title: "Info session",
    startsAt: new Date("2026-11-05T22:00:00Z"),
    endsAt: new Date("2026-11-05T23:00:00Z"),
    location: "Sudikoff",
    cycleId: "c1",
    cycleName: "Winter",
  };

  it("draws open cycles' hiring events for every portal viewer, read-only", async () => {
    vi.mocked(listPublicHiringEvents).mockResolvedValue([hiringEvent]);
    const [h] = await loadDaliScheduleEvents("u1", WINDOW, { portal: true });
    expect(listPublicHiringEvents).toHaveBeenCalledWith({ from: WINDOW.start, to: WINDOW.end });
    expect(h.event).toEqual({
      startIso: "2026-11-05T22:00:00.000Z",
      endIso: "2026-11-05T23:00:00.000Z",
      title: "Info session",
      color: null,
      writable: false,
      location: "Sudikoff",
    });
    expect(withoutInvitedCopies([h], [{ iCalUID: "hiring-event-h1@dali.dartmouth.edu" }])).toEqual([]);
  });

  it("leaves members' calendars without them", async () => {
    vi.mocked(listPublicHiringEvents).mockResolvedValue([hiringEvent]);
    expect(await loadDaliScheduleEvents("u1", WINDOW, { portal: false })).toEqual([]);
    expect(listPublicHiringEvents).not.toHaveBeenCalled();
  });
});

describe("withoutInvitedCopies", () => {
  it("drops a session whose Google invite is already on a linked calendar", async () => {
    prisma.educationSession.findMany.mockResolvedValue([session()]);
    const schedule = await loadDaliScheduleEvents("u1", WINDOW, { portal: false });
    expect(withoutInvitedCopies(schedule, [{ eventId: "gev1" }])).toEqual([]);
    expect(withoutInvitedCopies(schedule, [{ eventId: "other", iCalUID: "gev1@google.com" }])).toEqual([]);
    expect(withoutInvitedCopies(schedule, [{ eventId: "other" }])).toHaveLength(1);
  });

  it("drops an interview whose emailed invite was added to a linked calendar", async () => {
    prisma.interview.findMany.mockResolvedValue([interview()]);
    const schedule = await loadDaliScheduleEvents("u1", WINDOW, { portal: true });
    expect(withoutInvitedCopies(schedule, [{ eventId: "x", iCalUID: "interview-iv1@dali.dartmouth.edu" }])).toEqual([]);
    expect(withoutInvitedCopies(schedule, [])).toHaveLength(1);
  });
});
