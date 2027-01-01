import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  communityEvent: { findMany: vi.fn() },
  user: { findUnique: vi.fn() },
  projectTerm: { count: vi.fn() },
  projectAssignment: { findFirst: vi.fn(), findMany: vi.fn() },
  term: { findFirst: vi.fn() },
}));
vi.mock("~/lib/db.server", () => ({ prisma: db }));
vi.mock("~/lib/photo", () => ({ resolvePhotoUrl: vi.fn(async (key: string | null) => (key ? `signed:${key}` : null)) }));
const meetings = vi.hoisted(() => ({ listUpcomingMeetings: vi.fn() }));
vi.mock("~/calendar/lib/upcoming-meetings-list.server", () => meetings);

import { loadHomeEvents, loadOpenTo, loadProjectPeers, loadTermGap, loadTermProjects } from "../home-timeline.server";

const now = new Date("2026-11-17T12:00:00Z");
const row = (id: string, startsAt: string, rsvps: { userId: string; user: { classYear: number | null; firstName?: string; lastName?: string; photoUrl?: string } }[] = []) => ({
  id,
  title: `Event ${id}`,
  startsAt: new Date(startsAt),
  online: false,
  placeName: "Hanover",
  host: { firstName: "Ada", lastName: "Lovelace" },
  rsvps,
});

beforeEach(() => {
  vi.clearAllMocks();
  db.communityEvent.findMany.mockResolvedValue([]);
  db.user.findUnique.mockResolvedValue({ classYear: 2021 });
  meetings.listUpcomingMeetings.mockResolvedValue([]);
});

describe("loadHomeEvents", () => {
  it("asks only for upcoming, uncancelled events soonest first, capped at three", async () => {
    await loadHomeEvents({ id: "u1", hasAlumniView: true }, now);
    expect(db.communityEvent.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { cancelledAt: null, endsAt: { gte: now } },
        orderBy: { startsAt: "asc" },
        take: 3,
      }),
    );
  });

  it("hides alumni-only events from anyone who is not alumni", async () => {
    await loadHomeEvents({ id: "u1", hasAlumniView: false }, now);
    expect(db.communityEvent.findMany.mock.calls[0][0].where).toMatchObject({ audience: "alumni_and_students" });
  });

  it("flags the viewer's RSVP and counts going and classmates without counting the viewer", async () => {
    db.communityEvent.findMany.mockResolvedValue([
      row("a", "2026-11-20T00:00:00Z", [
        { userId: "u1", user: { classYear: 2021 } },
        { userId: "u2", user: { classYear: 2021 } },
        { userId: "u3", user: { classYear: 2019 } },
      ]),
      row("b", "2026-11-21T00:00:00Z"),
    ]);
    const [a, b] = await loadHomeEvents({ id: "u1", hasAlumniView: true }, now);
    expect(a).toMatchObject({ id: "a", source: "alumni", viewerGoing: true, goingCount: 3, classmates: 1, hostName: "Ada Lovelace" });
    expect(b).toMatchObject({ viewerGoing: false, goingCount: 0, classmates: 0 });
  });

  it("shows up to three faces, first to say yes first, and never the viewer's own", async () => {
    const guest = (id: string) => ({
      userId: id,
      user: { classYear: null, firstName: id, lastName: "Guest", photoUrl: `${id}.jpg` },
    });
    db.communityEvent.findMany.mockResolvedValue([
      row("a", "2026-11-20T00:00:00Z", ["u2", "u1", "u3", "u4", "u5"].map(guest)),
    ]);
    const [a] = await loadHomeEvents({ id: "u1", hasAlumniView: true }, now);
    expect(a.goingCount).toBe(5);
    expect(a.attendees.map((g) => g.id)).toEqual(["u2", "u3", "u4"]);
    expect(a.attendees[0]).toEqual({ id: "u2", name: "u2 Guest", photoUrl: "signed:u2.jpg" });
  });

  it("has no classmates when the viewer has no class year", async () => {
    db.user.findUnique.mockResolvedValue({ classYear: null });
    db.communityEvent.findMany.mockResolvedValue([
      row("a", "2026-11-20T00:00:00Z", [{ userId: "u2", user: { classYear: null } }]),
    ]);
    const [a] = await loadHomeEvents({ id: "u1", hasAlumniView: true }, now);
    expect(a.classmates).toBe(0);
  });

  it("merges DALI meetings in start order, keeps only DALI ones, and caps at three", async () => {
    db.communityEvent.findMany.mockResolvedValue([
      row("a", "2026-11-25T00:00:00Z"),
      row("b", "2026-11-26T00:00:00Z"),
      row("c", "2026-11-27T00:00:00Z"),
    ]);
    meetings.listUpcomingMeetings.mockResolvedValue([
      { id: "m1", title: "Open house", startsAt: "2026-11-22T00:00:00Z", occurrenceStart: "2026-11-22T00:00:00Z", location: "Sudikoff", meetingUrl: null, attendeeCount: 9, source: "dali" },
      { id: "i1", title: "Interview", startsAt: "2026-11-18T00:00:00Z", occurrenceStart: "2026-11-18T00:00:00Z", location: null, meetingUrl: null, attendeeCount: 1, source: "interview" },
    ]);
    const events = await loadHomeEvents({ id: "u1", hasAlumniView: true }, now);
    expect(events.map((e) => e.id.split(":")[0])).toEqual(["dali", "a", "b"]);
    expect(events[0]).toMatchObject({ source: "dali", location: "Sudikoff", goingCount: 9, viewerGoing: false });
    expect(events[0].href).toContain("m1");
  });

  it("is empty when nothing is upcoming", async () => {
    expect(await loadHomeEvents({ id: "u1", hasAlumniView: true }, now)).toEqual([]);
  });
});

describe("loadTermProjects", () => {
  it("returns the term's project count and the viewer's old project still running", async () => {
    db.projectTerm.count.mockResolvedValue(14);
    db.projectAssignment.findFirst.mockResolvedValue({ project: { name: "Habitat Map" } });
    expect(await loadTermProjects("u1", "t1")).toEqual({ count: 14, oldProject: "Habitat Map" });
    expect(db.projectAssignment.findFirst.mock.calls[0][0].where).toMatchObject({
      userId: "u1",
      project: { projectTerms: { some: { termId: "t1" } } },
    });
  });

  it("has no old project when the viewer's projects are not running", async () => {
    db.projectTerm.count.mockResolvedValue(3);
    db.projectAssignment.findFirst.mockResolvedValue(null);
    expect(await loadTermProjects("u1", "t1")).toEqual({ count: 3, oldProject: null });
  });
});

describe("loadTermGap", () => {
  it("names the next term, when it starts, and the term that just ended", async () => {
    db.term.findFirst
      .mockResolvedValueOnce({ code: "27W", startDate: new Date(Date.UTC(2027, 0, 4)) })
      .mockResolvedValueOnce({ code: "26F" });
    expect(await loadTermGap(now)).toEqual({ next: "27W", nextStarts: "2027-01-04T00:00:00.000Z", last: "26F" });
    expect(db.term.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { startDate: { gt: now } } }));
  });

  it("is null when no next term is on the calendar", async () => {
    db.term.findFirst.mockResolvedValue(null);
    expect(await loadTermGap(now)).toBeNull();
  });
});

describe("loadProjectPeers", () => {
  const peer = (id: string, projectId: string, termId: string, termCode: string, city: string | null = null) => ({
    projectId,
    termId,
    project: { name: projectId === "p1" ? "Habitat Map" : "Seabird" },
    term: { code: termCode },
    user: { id, firstName: id, lastName: "Example", classYear: 2022, currentLocationCity: city },
  });

  it("puts people from the same project and term first, one row each, capped at three", async () => {
    db.projectAssignment.findMany
      .mockResolvedValueOnce([{ projectId: "p1", termId: "t22S" }, { projectId: "p2", termId: "t20F" }])
      .mockResolvedValueOnce([
        peer("Ada", "p1", "t23W", "23W", "New York"),
        peer("Grace", "p1", "t22S", "22S"),
        peer("Grace", "p1", "t22X", "22X"),
        peer("Alan", "p2", "t20F", "20F"),
        peer("Kat", "p2", "t21W", "21W"),
      ]);
    const peers = await loadProjectPeers("u1");
    expect(peers.map((p) => [p.id, p.term, p.sameTerm])).toEqual([
      ["Grace", "22S", true],
      ["Alan", "20F", true],
      ["Ada", "23W", false],
    ]);
    expect(peers[2]).toMatchObject({ name: "Ada Example", project: "Habitat Map", city: "New York" });
    expect(db.projectAssignment.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ userId: { not: "u1" }, projectId: { in: ["p1", "p2"] } }) }),
    );
  });

  it("returns nobody for an alum with no projects, without a second query", async () => {
    db.projectAssignment.findMany.mockResolvedValueOnce([]);
    expect(await loadProjectPeers("u1")).toEqual([]);
    expect(db.projectAssignment.findMany).toHaveBeenCalledTimes(1);
  });
});

describe("loadOpenTo", () => {
  it("reads resume reviews as on when either column is on", async () => {
    db.user.findUnique.mockResolvedValueOnce({
      openToCoffeeChats: false,
      openToResumeReviews: false,
      openToPortfolioReviews: true,
      openToMentoring: false,
      openToSpeaking: true,
    });
    expect(await loadOpenTo("u1")).toEqual({ coffeeChats: false, resumeReviews: true, mentoring: false, speaking: true });
  });
});
