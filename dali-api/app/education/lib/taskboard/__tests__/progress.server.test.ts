import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  educationOffering: { findMany: vi.fn() },
  task: { findMany: vi.fn() },
  user: { findMany: vi.fn() },
}));
vi.mock("~/lib/db.server", () => ({ prisma: db }));
vi.mock("~/lib/photo", () => ({ resolvePhotoUrl: async (v: string | null) => (v ? `signed:${v}` : null) }));
vi.mock("~/lib/roles", () => ({ currentTerm: vi.fn() }));
vi.mock("~/projects/lib/board-task-cards.server", () => ({ loadBoardTaskCards: vi.fn() }));
vi.mock("~/projects/lib/education-board.server", () => ({
  getEducationBoardProject: vi.fn(),
  currentTermInstructorIds: vi.fn(),
}));
vi.mock("~/projects/lib/progress-board.server", () => ({ loadProgressBoardData: vi.fn() }));
vi.mock("~/projects/lib/project-team.server", () => ({ resolveProjectTeam: vi.fn() }));
vi.mock("../year-view.server", () => ({ loadEducationYearView: vi.fn() }));

import { currentTerm } from "~/lib/roles";
import { loadBoardTaskCards } from "~/projects/lib/board-task-cards.server";
import { currentTermInstructorIds, getEducationBoardProject } from "~/projects/lib/education-board.server";
import { loadProgressBoardData } from "~/projects/lib/progress-board.server";
import { resolveProjectTeam } from "~/projects/lib/project-team.server";
import { loadEducationProgress } from "../progress.server";
import { loadEducationYearView } from "../year-view.server";

const request = new Request("http://localhost/education/taskboard");
const offering = (id: string, startsAt: string, endsAt: string) => ({
  id,
  title: id,
  type: "Miniseries",
  status: "Published",
  startsAt: new Date(startsAt),
  endsAt: new Date(endsAt),
  sessions: [{ datetime: new Date(startsAt) }],
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getEducationBoardProject).mockResolvedValue({ id: "edu", name: "Education" });
  vi.mocked(currentTerm).mockResolvedValue({
    id: "t1",
    code: "26F",
    startDate: new Date("2026-09-14T04:00:00Z"),
    endDate: new Date("2026-12-04T05:00:00Z"),
  } as never);
  vi.mocked(resolveProjectTeam).mockResolvedValue({ kind: "EducationBoard", memberIds: new Set(["i1", "c1"]), source: "education" });
  vi.mocked(currentTermInstructorIds).mockResolvedValue(new Set(["i1"]));
  vi.mocked(loadBoardTaskCards).mockResolvedValue([]);
  vi.mocked(loadEducationYearView).mockResolvedValue({
    academicYear: 2026,
    startsOn: "2026-09-14",
    endsOn: "2027-03-12",
    columns: [
      { key: "term:f", kind: "Term", label: "26F", termId: "t1", startsOn: "2026-09-14", endsOn: "2026-12-04" },
      { key: "interim:f:w", kind: "Interim", label: "Interim", termId: null, startsOn: "2026-12-05", endsOn: "2027-01-03" },
    ],
    offerings: [],
  });
  vi.mocked(loadProgressBoardData).mockResolvedValue({ boardKind: "EducationBoard", projectId: "edu" } as never);
  db.educationOffering.findMany.mockImplementation(async (args: { where: { id?: unknown } }) =>
    args.where.id ? [offering("past", "2026-09-20T12:00:00Z", "2026-10-20T12:00:00Z")] : [
      offering("now", "2026-10-05T12:00:00Z", "2026-11-20T12:00:00Z"),
      offering("later", "2027-01-10T12:00:00Z", "2027-02-20T12:00:00Z"),
    ],
  );
  db.task.findMany.mockResolvedValue([{ offeringId: "past" }, { offeringId: "now" }]);
  db.user.findMany.mockResolvedValue([
    { id: "i1", firstName: "Ada", lastName: "Lovelace", photoUrl: "uploads/ada.png" },
    { id: "c1", firstName: "Grace", lastName: "Hopper", photoUrl: null },
  ]);
});

const load = () => loadEducationProgress({ userId: "c1", request, currentUserName: "Grace Hopper" });

describe("loadEducationProgress", () => {
  it("marks this term's offerings and keeps linked past ones for their names", async () => {
    const page = (await load())!;
    expect(page.options.offerings!.map((o) => [o.id, o.thisTerm])).toEqual([
      ["now", true],
      ["later", false],
      ["past", false],
    ]);
  });

  it("returns the team as members and the instructors for the header", async () => {
    const page = (await load())!;
    expect(page.options.members.map((m) => m.name)).toEqual(["Ada Lovelace", "Grace Hopper"]);
    expect(page.options.domains).toEqual([]);
    expect(page.header).toEqual({ termCode: "26F", instructors: [{ id: "i1", name: "Ada Lovelace", photoUrl: "signed:uploads/ada.png" }] });
    expect(page.options.members.map((m) => m.photoUrl)).toEqual(["signed:uploads/ada.png", null]);
  });

  it("supplies Year columns and the term list for the timeline", async () => {
    const page = (await load())!;
    expect(page.timeline.education!.columns.map((c) => c.label)).toEqual(["26F", "Interim"]);
    expect(page.timeline.terms).toEqual([{ code: "26F", startsAt: "2026-09-14T00:00:00.000Z", endsAt: "2026-12-04T00:00:00.000Z" }]);
    expect(page.progress.educationTerm).toMatchObject({ code: "26F" });
  });

  it("returns null when product tracking is off for the viewer", async () => {
    vi.mocked(loadProgressBoardData).mockResolvedValue(null);
    expect(await load()).toBeNull();
  });
});
