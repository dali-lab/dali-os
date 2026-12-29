import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    user: { findMany: vi.fn(), findUnique: vi.fn() },
    communityEvent: { findMany: vi.fn() },
  },
}));
vi.mock("~/lib/roles", () => ({ getUserRoles: vi.fn(), currentTerm: vi.fn() }));
vi.mock("~/calendar/lib/upcoming-meetings-list.server", () => ({ listUpcomingMeetings: vi.fn() }));
vi.mock("~/lib/photo", () => ({ resolvePhotoUrl: vi.fn(async (v: string | null) => (v ? `https://img/${v}` : null)) }));

import { prisma } from "~/lib/db.server";
import { currentTerm, getUserRoles } from "~/lib/roles";
import { listUpcomingMeetings } from "~/calendar/lib/upcoming-meetings-list.server";
import { NO_MATCH, type Match } from "../community-match";
import { loadCommunity, loadCommunityEvents, loadCommunityPeople, type CommunityViewerData } from "../community.server";

const db = prisma as unknown as {
  user: Record<"findMany" | "findUnique", ReturnType<typeof vi.fn>>;
  communityEvent: { findMany: ReturnType<typeof vi.fn> };
};
const roles = getUserRoles as unknown as ReturnType<typeof vi.fn>;
const meetings = listUpcomingMeetings as unknown as ReturnType<typeof vi.fn>;

const NOW = new Date("2026-11-09T12:00:00Z");
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000);

const row = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  firstName: id,
  lastName: "Test",
  photoUrl: null,
  classYear: 2020,
  membershipStatus: "Alumni",
  currentLocation: "Austin, TX",
  currentLocationLat: 30.27,
  currentLocationLng: -97.74,
  openToCoffeeChats: true,
  openToResumeReviews: false,
  lastActiveAt: null,
  hideActivity: false,
  workExperiences: [],
  majors: [],
  hometown: null,
  projectAssignments: [],
  coreAssignments: [],
  ...over,
});

const assignment = (projectId: string, name: string, code: string, sortKey: number, domain: string) => ({
  project: { id: projectId, name },
  term: { code, sortKey },
  domainId: domain === "Legacy" ? "domain_legacy" : `d-${domain}`,
  domain: { displayName: domain },
});

beforeEach(() => {
  vi.resetAllMocks();
  roles.mockResolvedValue({ hasAlumniView: true, isAdmin: false });
  vi.mocked(currentTerm).mockResolvedValue({ code: "26F", sortKey: 20264 } as never);
  db.user.findUnique.mockResolvedValue({
    firstName: "Vi",
    lastName: "Viewer",
    classYear: 2020,
    membershipStatus: "Alumni",
    currentLocationLat: 30.27,
    currentLocationLng: -97.74,
    majors: [],
    hometown: null,
    projectAssignments: [assignment("p1", "Atlas", "21S", 212, "Design")],
    coreAssignments: [],
  });
  db.communityEvent.findMany.mockResolvedValue([]);
  meetings.mockResolvedValue([]);
});

describe("loadCommunityPeople", () => {
  it("returns alumni and students as plain data without the raw last-active time", async () => {
    db.user.findMany.mockResolvedValue([
      row("ada", {
        photoUrl: "a.jpg",
        lastActiveAt: hoursAgo(2),
        workExperiences: [{ position: "Designer", company: "Acme" }],
        projectAssignments: [
          assignment("p1", "Atlas", "20F", 200, "Design"),
          assignment("p1", "Atlas", "21S", 212, "Design"),
          assignment("p2", "Beacon", "19F", 190, "Development"),
        ],
        coreAssignments: [{ term: { code: "19W", sortKey: 191 } }],
        hometown: "Private Town",
      }),
    ]);
    const { people } = await loadCommunityPeople("viewer", NOW);
    expect(people).toEqual([
      {
        id: "ada",
        name: "ada Test",
        photoUrl: "https://img/a.jpg",
        classYear: 2020,
        isStudent: false,
        location: "Austin, TX",
        lat: 30.27,
        lng: -97.74,
        currentJob: "Designer at Acme",
        openToCoffeeChats: true,
        openToResumeReviews: false,
        activity: "today",
        roles: ["Design", "Development", "Core team"],
        projects: [
          { id: "p1", name: "Atlas", term: "21S" },
          { id: "p2", name: "Beacon", term: "19F" },
        ],
        rank: 0,
        reason: "You worked on Atlas together, 21S",
      },
    ]);
    expect(JSON.stringify(people)).not.toContain("lastActiveAt");
    expect(JSON.stringify(people)).not.toContain("Private Town");
  });

  it("leaves the viewer out of the people query", async () => {
    db.user.findMany.mockResolvedValue([]);
    await loadCommunityPeople("viewer", NOW);
    expect(db.user.findMany.mock.calls[0][0].where).toMatchObject({ id: { not: "viewer" } });
  });

  it("hides activity for someone who turned it off", async () => {
    db.user.findMany.mockResolvedValue([row("ada", { lastActiveAt: hoursAgo(1), hideActivity: true })]);
    expect((await loadCommunityPeople("viewer", NOW)).people[0].activity).toBeNull();
  });

  it("places students without a location in Hanover and leaves unplaced alumni off the map", async () => {
    db.user.findMany.mockResolvedValue([
      row("stu", { membershipStatus: "Active", currentLocation: null, currentLocationLat: null, currentLocationLng: null }),
      row("lost", { currentLocation: null, currentLocationLat: null, currentLocationLng: null }),
      row("far", { membershipStatus: "Active" }),
    ]);
    const { people, unplaced } = await loadCommunityPeople("viewer", NOW);
    expect(people.map((p) => [p.id, p.isStudent, p.location])).toEqual([
      ["stu", true, "Hanover, NH"],
      ["far", true, "Austin, TX"],
    ]);
    expect(unplaced).toBe(1);
  });

  it("reads everyone in one query, not one per person", async () => {
    db.user.findMany.mockResolvedValue([row("a"), row("b"), row("c")]);
    await loadCommunityPeople("viewer", NOW);
    expect(db.user.findMany).toHaveBeenCalledTimes(1);
    expect(db.user.findUnique).toHaveBeenCalledTimes(1);
  });

  it("counts filter options across everyone", async () => {
    db.user.findMany.mockResolvedValue([
      row("a", { classYear: 2020, projectAssignments: [assignment("p1", "Atlas", "20F", 200, "Design")] }),
      row("b", { classYear: 2020, projectAssignments: [assignment("p1", "Atlas", "20F", 200, "Design")] }),
      row("c", { classYear: 2024, coreAssignments: [{ term: { code: "24W", sortKey: 241 } }] }),
    ]);
    const { filterOptions } = await loadCommunityPeople("viewer", NOW);
    expect(filterOptions.classYears).toEqual([
      { value: 2024, count: 1 },
      { value: 2020, count: 2 },
    ]);
    expect(filterOptions.roles).toEqual([
      { value: "Design", count: 2 },
      { value: "Core team", count: 1 },
    ]);
    expect(filterOptions.projects).toEqual([{ id: "p1", name: "Atlas", term: "20F", count: 2 }]);
  });

  it("leaves the Legacy history bucket out of roles but keeps its projects", async () => {
    db.user.findMany.mockResolvedValue([
      row("a", {
        projectAssignments: [
          assignment("p1", "Atlas", "15F", 100, "Legacy"),
          assignment("p2", "Beacon", "20F", 200, "Design"),
        ],
      }),
      row("b", { projectAssignments: [assignment("p1", "Atlas", "15F", 100, "Legacy")] }),
    ]);
    const { people, filterOptions } = await loadCommunityPeople("viewer", NOW);
    expect(people.map((p) => p.roles)).toEqual([["Design"], []]);
    expect(filterOptions.roles).toEqual([{ value: "Design", count: 1 }]);
    expect(people[1].projects).toEqual([{ id: "p1", name: "Atlas", term: "15F" }]);
  });

  it("describes the viewer for matching", async () => {
    db.user.findMany.mockResolvedValue([]);
    const { viewer } = await loadCommunityPeople("viewer", NOW);
    expect(viewer).toEqual({
      id: "viewer",
      name: "Vi Viewer",
      isAlum: true,
      canHost: true,
      hasLocation: true,
      classYear: 2020,
      lat: 30.27,
      lng: -97.74,
    });
  });

  it("ranks people by what they share with the viewer, keeping the query order in the list", async () => {
    db.user.findMany.mockResolvedValue([
      row("stranger", { classYear: 1999, currentLocationLat: 0, currentLocationLng: 0 }),
      row("classmate", { currentLocationLat: 0, currentLocationLng: 0 }),
      row("teammate", { projectAssignments: [assignment("p1", "Atlas", "21S", 212, "Design")] }),
    ]);
    const { people } = await loadCommunityPeople("viewer", NOW);
    expect(people.map((p) => [p.id, p.rank, p.reason])).toEqual([
      ["stranger", 2, null],
      ["classmate", 1, "Your class"],
      ["teammate", 0, "You worked on Atlas together, 21S"],
    ]);
  });

  it("doesn't call a student near because both default to Hanover", async () => {
    const nowhere = { currentLocation: null, currentLocationLat: null, currentLocationLng: null, membershipStatus: "Active" };
    db.user.findUnique.mockResolvedValue({ ...row("viewer", nowhere), classYear: 2027 });
    db.user.findMany.mockResolvedValue([row("stu", nowhere)]);
    expect((await loadCommunityPeople("viewer", NOW)).people[0].reason).toBeNull();
  });

  it("doesn't match on the Legacy history bucket as a domain", async () => {
    db.user.findUnique.mockResolvedValue(row("viewer", { classYear: null, currentLocationLat: null, projectAssignments: [assignment("p8", "Old", "15F", 154, "Legacy")] }));
    db.user.findMany.mockResolvedValue([row("a", { projectAssignments: [assignment("p9", "Older", "12F", 124, "Legacy")] })]);
    expect((await loadCommunityPeople("viewer", NOW)).people[0].reason).toBeNull();
  });

  it("does not let a current student host", async () => {
    roles.mockResolvedValue({ hasAlumniView: false, isAdmin: false });
    db.user.findUnique.mockResolvedValue({ membershipStatus: "Active", majors: [], hometown: null, projectAssignments: [], coreAssignments: [], currentLocationLat: null, currentLocationLng: null });
    db.user.findMany.mockResolvedValue([]);
    const { viewer } = await loadCommunityPeople("viewer", NOW);
    expect(viewer).toMatchObject({ isAlum: false, canHost: false, lat: 43.7044, lng: -72.2887 });
  });
});

const viewerData = (over: Partial<CommunityViewerData> = {}): CommunityViewerData => ({
  id: "viewer",
  name: "Vi",
  isAlum: true,
  canHost: true,
  hasLocation: true,
  classYear: 2020,
  lat: 30,
  lng: -97,
  ...over,
});

const match = (over: Partial<Match> = {}): Match => ({ ...NO_MATCH, ...over });
const matches = new Map([
  ["classmate", match({ reason: "Your class", group: "class", strength: 3 })],
  ["labmate", match({ reason: "In the lab with you, 21S", group: "overlap", overlapped: true, strength: 2 })],
  ["teammate", match({ reason: "On Atlas with you now", group: "project:p1", overlapped: true, workedTogether: true, strength: 12, score: 1 })],
]);

const eventRow = (over: Record<string, unknown> = {}) => ({
  id: "ev1",
  hostId: "host",
  title: "Mixer",
  description: null,
  startsAt: new Date("2026-11-20T23:00:00Z"),
  endsAt: new Date("2026-11-21T01:00:00Z"),
  online: false,
  meetingUrl: null,
  placeName: "Cafe",
  address: "1 Main",
  lat: 30,
  lng: -97,
  audience: "alumni_and_students",
  notifyNearby: false,
  host: { firstName: "Hal", lastName: "Host", photoUrl: null, workExperiences: [{ position: "CTO", company: "Co" }] },
  rsvps: [],
  ...over,
});

const rsvp = (userId: string, over: Record<string, unknown> = {}) => ({
  userId,
  user: { firstName: userId, lastName: "X", photoUrl: null, ...over },
});

describe("loadCommunityEvents", () => {
  it("asks for upcoming, not-cancelled events and every audience for alumni", async () => {
    await loadCommunityEvents(viewerData(), matches, false, NOW);
    expect(db.communityEvent.findMany.mock.calls[0][0].where).toEqual({ cancelledAt: null, endsAt: { gte: NOW } });
  });

  it("shows students only the events open to students", async () => {
    await loadCommunityEvents(viewerData({ isAlum: false }), matches, false, NOW);
    expect(db.communityEvent.findMany.mock.calls[0][0].where).toEqual({
      cancelledAt: null,
      endsAt: { gte: NOW },
      audience: "alumni_and_students",
    });
  });

  it("counts only lab overlap as people you know, and lists the strongest connections first", async () => {
    db.communityEvent.findMany.mockResolvedValue([
      eventRow({ rsvps: ["stranger", "viewer", "labmate", "classmate", "teammate"].map((id) => rsvp(id)) }),
    ]);
    const [e] = await loadCommunityEvents(viewerData(), matches, false, NOW);
    expect(e.goingCount).toBe(5);
    expect(e.viewerGoing).toBe(true);
    expect(e.knownGoingCount).toBe(2);
    expect(e.attendees.map((a) => [a.id, a.reason])).toEqual([
      ["teammate", "On Atlas with you now"],
      ["classmate", "Your class"],
      ["labmate", "In the lab with you, 21S"],
      ["stranger", null],
    ]);
    expect(e.reason).toBe("1 person you worked with is going");
  });

  it("gives a reason from the host or the place, but none on your own event", async () => {
    const reason = async (row: Record<string, unknown>, viewer: Partial<CommunityViewerData> = {}) => {
      db.communityEvent.findMany.mockResolvedValue([eventRow(row)]);
      return (await loadCommunityEvents(viewerData(viewer), matches, false, NOW))[0].reason;
    };
    expect(await reason({ hostId: "teammate", rsvps: [rsvp("teammate")] })).toBe("Hal is hosting · On Atlas with you now");
    expect(await reason({})).toBe("Near you");
    expect(await reason({}, { hasLocation: false })).toBeNull();
    expect(await reason({ online: true })).toBeNull();
    expect(await reason({ hostId: "viewer", rsvps: [rsvp("teammate")] })).toBeNull();
  });

  it("shows at most five attendees", async () => {
    db.communityEvent.findMany.mockResolvedValue([eventRow({ rsvps: Array.from({ length: 9 }, (_, i) => rsvp(`u${i}`)) })]);
    const [e] = await loadCommunityEvents(viewerData(), matches, false, NOW);
    expect(e.goingCount).toBe(9);
    expect(e.attendees).toHaveLength(5);
  });

  it("lets the host and admins manage an event, but not other members", async () => {
    db.communityEvent.findMany.mockResolvedValue([eventRow()]);
    expect((await loadCommunityEvents(viewerData({ id: "host" }), matches, false, NOW))[0].canManage).toBe(true);
    expect((await loadCommunityEvents(viewerData(), matches, true, NOW))[0].canManage).toBe(true);
    expect((await loadCommunityEvents(viewerData(), matches, false, NOW))[0].canManage).toBe(false);
  });

  it("pins in-person DALI events at Hanover and files link-only ones under online", async () => {
    const meeting = (id: string, over: Record<string, unknown>) => ({
      id,
      title: id,
      startsAt: "2026-11-12T15:00:00.000Z",
      endsAt: "2026-11-12T16:00:00.000Z",
      location: null,
      meetingUrl: null,
      attendeeCount: 4,
      description: null,
      source: "dali",
      occurrenceStart: "2026-11-12T15:00:00.000Z",
      ...over,
    });
    meetings.mockResolvedValue([
      meeting("room", { location: "Studio" }),
      meeting("zoom", { meetingUrl: "https://zoom.example.edu/1" }),
      meeting("iv", { source: "interview" }),
    ]);
    const events = await loadCommunityEvents(viewerData(), matches, false, NOW);
    expect(events.map((e) => [e.title, e.source, e.online, e.location, e.lat])).toEqual([
      ["room", "dali", false, "Studio", 43.7044],
      ["zoom", "dali", true, "Online", null],
    ]);
    expect(events[0].href).toContain("/calendar/meeting/room");
    expect(events[0].goingCount).toBe(4);
  });

  it("merges alumni and DALI events in start order", async () => {
    db.communityEvent.findMany.mockResolvedValue([eventRow()]);
    meetings.mockResolvedValue([
      { id: "m", title: "Early", startsAt: "2026-11-10T15:00:00.000Z", endsAt: "2026-11-10T16:00:00.000Z", location: "Studio", meetingUrl: null, attendeeCount: 2, description: null, source: "dali", occurrenceStart: "2026-11-10T15:00:00.000Z" },
    ]);
    expect((await loadCommunityEvents(viewerData(), matches, false, NOW)).map((e) => e.title)).toEqual(["Early", "Mixer"]);
  });
});

describe("loadCommunity", () => {
  it("matches guests who have no pin on the map", async () => {
    db.user.findMany.mockResolvedValue([
      row("lost", { currentLocationLat: null, currentLocationLng: null, projectAssignments: [assignment("p1", "Atlas", "21S", 212, "Design")] }),
    ]);
    db.communityEvent.findMany.mockResolvedValue([eventRow({ rsvps: [rsvp("lost")] })]);
    const data = await loadCommunity("viewer", NOW);
    expect(data.people).toEqual([]);
    expect(data.events[0].attendees[0].reason).toBe("You worked on Atlas together, 21S");
    expect(data).not.toHaveProperty("matches");
  });

  it("passes admin status through so admins can manage events", async () => {
    roles.mockResolvedValue({ hasAlumniView: false, isAdmin: true });
    db.user.findMany.mockResolvedValue([]);
    db.communityEvent.findMany.mockResolvedValue([eventRow()]);
    const data = await loadCommunity("viewer", NOW);
    expect(data.events[0].canManage).toBe(true);
  });
});
