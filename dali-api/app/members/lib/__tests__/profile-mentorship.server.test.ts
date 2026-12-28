import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    mentorshipPair: { findMany: vi.fn() },
    domainEligibility: { findMany: vi.fn() },
    mentorNote: { groupBy: vi.fn(), findMany: vi.fn() },
  },
}));
vi.mock("~/lib/photo", () => ({ resolvePhotoUrl: vi.fn(async (raw: string | null) => raw) }));
vi.mock("~/lib/env.server", () => ({ getEnv: () => ({ SLACK_TEAM_ID: "T1" }) }));
vi.mock("~/mentorship/lib/mentor-grid.server", () => ({ buildGrid: vi.fn() }));
vi.mock("~/mentorship/lib/visibility", () => ({
  canViewMentorship: vi.fn(async () => true),
  canViewMentorNote: vi.fn(async () => true),
}));
vi.mock("~/mentorship/lib/note-body.server", () => ({ readMentorNoteBlocks: vi.fn(async () => [{ content: "Shipped a PR" }]) }));
vi.mock("~/mentorship/lib/pair-details.server", async () => ({
  ...(await vi.importActual<object>("~/mentorship/lib/pair-details.server")),
  loadPairDetails: vi.fn(async () => new Map()),
}));

import { prisma } from "~/lib/db.server";
import { buildGrid } from "~/mentorship/lib/mentor-grid.server";
import { loadPairDetails } from "~/mentorship/lib/pair-details.server";
import { canViewMentorNote, canViewMentorship } from "~/mentorship/lib/visibility";
import { hasMentorship, loadProfileMentorship } from "../profile-mentorship.server";

const db = prisma as any;
const S26 = { id: "t26s", code: "26S", startDate: new Date("2026-09-28"), endDate: new Date("2026-12-27") };
const W26 = { id: "t26w", code: "26W", startDate: new Date("2026-01-05"), endDate: new Date("2026-03-15") };
const NAMES: Record<string, string> = { jonah: "Jonah", mira: "Mira", sam: "Sam", riya: "Riya", ava: "Ava" };
const user = (id: string, first: string, slack: string | null = null) => ({ id, firstName: first, lastName: "X", photoUrl: null, slackUserId: slack });
const pair = (id: string, mentor: string, mentee: string, term: typeof S26) => ({
  id,
  mentorUserId: mentor,
  menteeUserId: mentee,
  domainId: "eng",
  termId: term.id,
  term,
  project: { name: "DALI OS" },
  domain: { displayName: "Engineering" },
  mentor: user(mentor, NAMES[mentor], mentor === "jonah" ? "U9" : null),
  mentee: user(mentee, NAMES[mentee]),
});

beforeEach(() => {
  vi.clearAllMocks();
  db.mentorshipPair.findMany.mockResolvedValue([
    pair("p1", "jonah", "mira", S26),
    pair("p0", "jonah", "mira", W26),
    pair("p2", "mira", "sam", S26),
    pair("p3", "mira", "riya", S26),
    pair("p4", "ava", "mira", W26),
  ]);
  db.domainEligibility.findMany.mockResolvedValue([{ userId: "jonah", domainId: "eng", level: "P3" }]);
  db.mentorNote.groupBy.mockResolvedValue([{ mentorId: "jonah", menteeId: "mira", _count: { _all: 6 } }]);
  db.mentorNote.findMany.mockResolvedValue([
    { id: "n1", mentorId: "jonah", menteeId: "mira", weekOf: new Date("2026-11-16"), vibe: "Good", pageId: "pg" },
  ]);
  vi.mocked(buildGrid).mockResolvedValue({
    weeks: [1, 2],
    currentWeek: 2,
    termSelected: true,
    mentors: [{ mentor: {} as never, rows: [{ pairId: "p2", cells: [] } as never] }],
  });
});

const load = (mode: "self" | "admin" | "public") =>
  loadProfileMentorship({ viewerId: "viewer", targetId: "mira", mode, currentTerm: S26 });

describe("loadProfileMentorship", () => {
  it("splits this term's mentor and mentees from past pairings, newest past first", async () => {
    const data = await load("public");
    expect(data.mentors[0].person).toMatchObject({ name: "Jonah X", role: "Engineering · P3" });
    expect(data.mentors[0].sinceTermCode).toBe("26W");
    expect(data.mentees.map((m) => m.person.firstName)).toEqual(["Riya", "Sam"]);
    expect(data.pastMentors.map((p) => `${p.person.firstName} ${p.termCode}`)).toEqual(["Ava 26W"]);
    expect(data.pastMentees).toEqual([]);
  });

  it("leaves a current mentor out of past mentors, since 'since' already covers the earlier terms", async () => {
    const data = await load("public");
    expect(data.mentors[0].person.firstName).toBe("Jonah");
    expect(data.pastMentors.some((p) => p.person.firstName === "Jonah")).toBe(false);
  });

  it("returns every current mentor once, even one paired on two projects", async () => {
    db.mentorshipPair.findMany.mockResolvedValue([
      pair("p1", "jonah", "mira", S26),
      pair("p5", "jonah", "mira", S26),
      pair("p6", "ava", "mira", S26),
    ]);
    expect((await load("self")).mentors.map((m) => m.person.firstName)).toEqual(["Ava", "Jonah"]);
  });

  it("leaves next term's pairings out of the past when nobody is paired this term", async () => {
    const W27 = { id: "t27w", code: "27W", startDate: new Date("2027-01-04"), endDate: new Date("2027-03-14") };
    db.mentorshipPair.findMany.mockResolvedValue([
      pair("p7", "jonah", "mira", W27),
      pair("p8", "mira", "sam", W27),
      pair("p4", "ava", "mira", W26),
    ]);
    const data = await load("self");
    expect(data.mentors).toEqual([]);
    expect(data.pastMentors.map((p) => p.termCode)).toEqual(["26W"]);
    expect(data.pastMentees).toEqual([]);
  });

  it("keeps notes, check-in cells, goals and Slack links out of the public view", async () => {
    const data = await load("public");
    expect(buildGrid).not.toHaveBeenCalled();
    expect(loadPairDetails).not.toHaveBeenCalled();
    expect(data.mentors[0]).toMatchObject({ row: null, notes: [], goals: [], sharedPageId: null });
    expect(data.mentors[0].person.slackUrl).toBeNull();
  });

  it("gives Core the check-in cells and the mentor's notes with their text", async () => {
    const data = await load("admin");
    expect(buildGrid).toHaveBeenCalledWith(expect.objectContaining({ noteScope: {} }));
    expect(data.mentees.find((m) => m.pairId === "p2")?.row).toEqual({ pairId: "p2", cells: [] });
    expect(data.mentors[0].notes).toEqual([{ id: "n1", weekOfIso: "2026-11-16T00:00:00.000Z", vibe: "Good", text: "Shipped a PR" }]);
    expect(data.mentors[0].checkIns).toBe(6);
  });

  it("limits the member's own view to notes they wrote and adds a Slack link to their mentor", async () => {
    const data = await load("self");
    expect(buildGrid).toHaveBeenCalledWith(expect.objectContaining({ noteScope: { mentorId: "mira" } }));
    expect(db.mentorNote.findMany).not.toHaveBeenCalled();
    expect(data.mentors[0].notes).toEqual([]);
    expect(data.mentors[0].person.slackUrl).toBe("https://slack.com/app_redirect?team=T1&channel=U9");
  });

  describe("which check-in cells open", () => {
    const cell = (week: number, noteId: string | null) => ({
      week,
      weekOfIso: "",
      state: noteId ? "submitted" : "missing",
      noteId,
      vibe: null,
      canCreate: !noteId,
    });
    beforeEach(() => {
      vi.mocked(buildGrid).mockResolvedValue({
        weeks: [1, 2, 3],
        currentWeek: 3,
        termSelected: true,
        mentors: [{ mentor: {} as never, rows: [{ pairId: "p2", cells: [cell(1, "n1"), cell(2, "n2"), cell(3, null)] } as never] }],
      });
      db.mentorNote.findMany.mockResolvedValue([
        { id: "n1", mentorId: "mira", pageId: "pg1" },
        { id: "n2", mentorId: "mira", pageId: "pg2" },
      ]);
    });

    it("keeps a mentor who isn't a lab mentor from opening or starting notes, since the note page would refuse", async () => {
      vi.mocked(canViewMentorship).mockResolvedValueOnce(false);
      const cells = (await load("self")).mentees.find((m) => m.pairId === "p2")!.row!.cells;
      expect(cells.map((c) => [c.canOpen, c.canCreate])).toEqual([
        [false, false],
        [false, false],
        [undefined, false],
      ]);
      expect(canViewMentorNote).not.toHaveBeenCalled();
    });

    it("opens only the notes the viewer passes the per-note check for", async () => {
      vi.mocked(canViewMentorNote).mockImplementation(async (_v, n) => n.pageId === "pg1");
      const cells = (await load("self")).mentees.find((m) => m.pairId === "p2")!.row!.cells;
      expect(cells.map((c) => c.canOpen)).toEqual([true, false, undefined]);
      expect(cells[2].canCreate).toBe(true);
    });
  });

  it("reports whether there is anything to show", async () => {
    expect(hasMentorship(await load("public"))).toBe(true);
    db.mentorshipPair.findMany.mockResolvedValue([]);
    expect(hasMentorship(await load("public"))).toBe(false);
  });
});
