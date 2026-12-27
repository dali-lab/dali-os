import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/roles", () => ({ currentTerm: vi.fn() }));
vi.mock("~/projects/lib/task-sprint.server", () => ({
  loadBoardSprintContext: vi.fn(),
  currentSprintStart: vi.fn(),
  sprintAt: vi.fn(),
  endOfLabWeek: vi.fn(),
}));

import { prisma } from "~/lib/db.server";
import { currentTerm } from "~/lib/roles";
import { currentSprintStart, endOfLabWeek, loadBoardSprintContext, sprintAt } from "~/projects/lib/task-sprint.server";
import { loadComposerBoardOptions } from "~/projects/lib/task-composer-options.server";

const db = prisma as unknown as {
  educationOffering: { findMany: ReturnType<typeof vi.fn> };
  epic: { findMany: ReturnType<typeof vi.fn> };
  userStory: { findMany: ReturnType<typeof vi.fn> };
};

const day = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const TODAY = day("2026-12-02");
const SUNDAY = day("2026-12-06");
const ctx = (kind: string) => ({ kind, todayMs: TODAY }) as never;

beforeEach(() => {
  vi.clearAllMocks();
  db.educationOffering = { findMany: vi.fn().mockResolvedValue([]) };
  db.epic = { findMany: vi.fn().mockResolvedValue([]) };
  db.userStory = { findMany: vi.fn().mockResolvedValue([]) };
  vi.mocked(currentTerm).mockResolvedValue({ startDate: new Date("2026-11-01"), endDate: new Date("2026-12-12") } as never);
  vi.mocked(currentSprintStart).mockReturnValue(day("2026-11-30"));
  vi.mocked(sprintAt).mockReturnValue({ number: 6, startsOn: day("2026-11-30"), endsOn: SUNDAY, dueDefault: SUNDAY } as never);
  vi.mocked(endOfLabWeek).mockReturnValue(SUNDAY);
});

describe("loadComposerBoardOptions", () => {
  it("gives a Standard board its current sprint, that sprint's last day, and its stories", async () => {
    vi.mocked(loadBoardSprintContext).mockResolvedValue(ctx("Standard"));
    db.epic.findMany.mockResolvedValue([{ id: "e1", title: "Onboarding" }]);
    db.userStory.findMany.mockResolvedValue([{ id: "s1", title: "Sign up", epicId: "e1", epic: { title: "Onboarding" } }]);
    expect(await loadComposerBoardOptions("p1", "Standard")).toEqual({
      kind: "Standard",
      sprint: { number: 6, startsOn: "2026-11-30T00:00:00.000Z" },
      defaultDueAt: "2026-12-06T00:00:00.000Z",
      epics: [{ id: "e1", title: "Onboarding" }],
      stories: [{ id: "s1", title: "Sign up", epicId: "e1", epicTitle: "Onboarding" }],
      offerings: [],
    });
    expect(db.epic.findMany.mock.calls[0]![0].where).toEqual({ projectId: "p1", archivedAt: null });
    expect(db.userStory.findMany.mock.calls[0]![0].where).toEqual({ archivedAt: null, epic: { projectId: "p1", archivedAt: null } });
  });

  it("gives the Core board a sprint and deadline but no stories", async () => {
    vi.mocked(loadBoardSprintContext).mockResolvedValue(ctx("CoreBoard"));
    const options = await loadComposerBoardOptions("core", "CoreBoard");
    expect(options).toMatchObject({ sprint: { number: 6 }, defaultDueAt: "2026-12-06T00:00:00.000Z", stories: [], offerings: [] });
    expect(db.userStory.findMany).not.toHaveBeenCalled();
  });

  it("falls back to the end of this week when no sprint is running", async () => {
    vi.mocked(loadBoardSprintContext).mockResolvedValue(ctx("Standard"));
    vi.mocked(sprintAt).mockReturnValue(null);
    expect(await loadComposerBoardOptions("p1", "Standard")).toMatchObject({ sprint: null, defaultDueAt: "2026-12-06T00:00:00.000Z" });
  });

  it("gives the Education board no sprint, this week's end, and each offering's own deadline", async () => {
    vi.mocked(loadBoardSprintContext).mockResolvedValue(ctx("EducationBoard"));
    db.educationOffering.findMany.mockResolvedValue([
      {
        id: "o1",
        title: "Intro to Web",
        type: "Workshop",
        status: "Active",
        startsAt: new Date("2026-12-01T12:00:00Z"),
        endsAt: new Date("2026-12-20T12:00:00Z"),
        sessions: [{ datetime: new Date("2026-12-10T19:00:00Z") }],
      },
      {
        id: "o2",
        title: "Finished series",
        type: "Miniseries",
        status: "Active",
        startsAt: new Date("2026-10-01T12:00:00Z"),
        endsAt: new Date("2026-10-20T12:00:00Z"),
        sessions: [{ datetime: new Date("2026-10-10T19:00:00Z") }],
      },
    ]);
    const options = await loadComposerBoardOptions("edu", "EducationBoard");
    expect(options).toMatchObject({ kind: "EducationBoard", sprint: null, defaultDueAt: "2026-12-06T00:00:00.000Z", stories: [] });
    expect(options.offerings.map((o) => [o.id, o.thisTerm, o.sessions, o.defaultDueAt])).toEqual([
      ["o1", true, ["2026-12-10"], "2026-12-09T00:00:00.000Z"],
      ["o2", false, ["2026-10-10"], "2026-12-06T00:00:00.000Z"],
    ]);
    expect(db.userStory.findMany).not.toHaveBeenCalled();
  });

  it("returns empty defaults for a board it can't load", async () => {
    vi.mocked(loadBoardSprintContext).mockResolvedValue(null);
    expect(await loadComposerBoardOptions("gone", "Standard")).toEqual({
      kind: "Standard",
      sprint: null,
      defaultDueAt: null,
      epics: [],
      stories: [],
      offerings: [],
    });
  });
});
