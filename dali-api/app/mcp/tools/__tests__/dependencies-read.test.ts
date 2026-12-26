import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/projects/lib/attention-settings.server", () => ({
  attentionSettings: vi.fn(async () => ({ inProgressQuietDays: 10, inReviewQuietDays: 5, carrySprints: 3 })),
}));
vi.mock("../_board-sprints", async (orig) => ({ ...(await orig<object>()), loadBoardGrid: vi.fn(async () => null) }));
vi.mock("~/projects/lib/rollup-status.server", () => ({ loadProjectRollups: vi.fn() }));
vi.mock("~/projects/lib/board-access.server", () => ({ canReadBoardKind: vi.fn().mockResolvedValue(true) }));
vi.mock("~/projects/lib/core-board.server", () => ({ getCoreBoardProject: vi.fn().mockResolvedValue({ id: "core1", name: "Core" }) }));
vi.mock("~/projects/lib/education-board.server", () => ({ getEducationBoardProject: vi.fn().mockResolvedValue({ id: "edu1", name: "Education" }) }));

import { prisma } from "~/lib/db.server";
import { loadProjectRollups } from "~/projects/lib/rollup-status.server";
import { dependenciesWhere, isTaskBlocked } from "~/mcp/tools/_dependencies";
import { runGetTask } from "~/mcp/tools/get-task";
import { runListEpics } from "~/mcp/tools/list-epics";
import { runListMyTasks } from "~/mcp/tools/list-my-tasks";
import { LIST_BOARD_TASKS_TOOL, runListBoardTasks } from "~/mcp/tools/projects-extra/list-board-tasks";
import { LIST_MY_TASKS_TOOL } from "~/mcp/tools/list-my-tasks";
import { matchProjectBacklogUri, readProjectBacklogResource } from "~/mcp/resources/project-backlog";

const db = prisma as unknown as {
  project: { findUnique: ReturnType<typeof vi.fn> };
  epic: { findMany: ReturnType<typeof vi.fn> };
  task: { findUnique: ReturnType<typeof vi.fn>; findMany: ReturnType<typeof vi.fn>; count: ReturnType<typeof vi.fn> };
};

const blocker = (status: string, archivedAt: Date | null = null) => ({ dependsOnTask: { status, archivedAt } });

beforeEach(() => {
  vi.clearAllMocks();
  db.task.count = vi.fn().mockResolvedValue(0);
});

describe("isTaskBlocked", () => {
  it("is false with no dependencies, only closed ones, or only archived ones", () => {
    expect(isTaskBlocked({ dependencies: [] })).toBe(false);
    expect(isTaskBlocked({ dependencies: [blocker("Done"), blocker("Cancelled")] })).toBe(false);
    expect(isTaskBlocked({ dependencies: [blocker("Todo", new Date())] })).toBe(false);
  });

  it("is true with any open dependency", () => {
    expect(isTaskBlocked({ dependencies: [blocker("Done"), blocker("InReview")] })).toBe(true);
  });
});

describe("dependenciesWhere", () => {
  it("adds nothing without a filter", () => {
    expect(dependenciesWhere(undefined)).toEqual({});
  });

  it("blocked keeps tasks with an open, live blocker", () => {
    expect(dependenciesWhere("blocked")).toEqual({
      dependencies: { some: { dependsOnTask: { archivedAt: null, status: { notIn: ["Done", "Cancelled"] } } } },
    });
  });

  it("blocking keeps open tasks that an open task waits on", () => {
    expect(dependenciesWhere("blocking")).toEqual({
      status: { notIn: ["Done", "Cancelled"] },
      blocking: { some: { task: { archivedAt: null, status: { notIn: ["Done", "Cancelled"] } } } },
    });
  });

  it("rejects any other value", () => {
    expect(() => dependenciesWhere("sideways")).toThrow(/blocked or blocking/);
  });
});

describe("get_task blockedBy, blocks and blocked", () => {
  const task = (over: Record<string, unknown> = {}) => ({
    id: "t1",
    title: "T",
    description: null,
    status: "Todo",
    priority: "Normal",
    dueAt: null,
    startsAt: null,
    storyId: null,
    sprintStartsOn: null,
    carryCount: 0,
    completedAt: null,
    dueAtDefault: false,
    offeringId: null,
    archivedAt: null,
    checklist: null,
    githubRepo: null,
    githubIssueNumber: null,
    githubIssueUrl: null,
    createdAt: new Date("2026-12-01"),
    updatedAt: new Date("2026-12-01"),
    project: { id: "p1", name: "P", kind: "Standard" },
    epic: null,
    story: null,
    domain: null,
    createdBy: { id: "u1", firstName: "A", lastName: "B" },
    assignees: [],
    _count: { comments: 0 },
    comments: [],
    files: [],
    dependencies: [],
    blocking: [],
    ...over,
  });
  const ref = (id: string, status: string, archivedAt: Date | null = null) => ({ id, title: `Task ${id}`, status, archivedAt });

  it("lists both sides as id, title and status, and flags blocked", async () => {
    db.task.findUnique.mockResolvedValue(
      task({ dependencies: [{ dependsOnTask: ref("a", "InProgress") }, { dependsOnTask: ref("b", "Done") }], blocking: [{ task: ref("c", "Todo") }] }),
    );
    const out = await runGetTask("u1", { taskId: "t1" });
    expect(out.blockedBy).toEqual([
      { id: "a", title: "Task a", status: "InProgress" },
      { id: "b", title: "Task b", status: "Done" },
    ]);
    expect(out.blocks).toEqual([{ id: "c", title: "Task c", status: "Todo" }]);
    expect(out.blocked).toBe(true);
  });

  it("is not blocked when every blocker is closed, and leaves out archived tasks", async () => {
    db.task.findUnique.mockResolvedValue(
      task({
        dependencies: [{ dependsOnTask: ref("a", "Done") }, { dependsOnTask: ref("old", "Todo", new Date()) }],
        blocking: [{ task: ref("gone", "Todo", new Date()) }],
      }),
    );
    const out = await runGetTask("u1", { taskId: "t1" });
    expect(out.blocked).toBe(false);
    expect(out.blockedBy.map((t) => t.id)).toEqual(["a"]);
    expect(out.blocks).toEqual([]);
  });
});

describe("list_epics dependsOn, blocked and dateConflicts", () => {
  const d = (s: string) => new Date(`${s}T00:00:00Z`);
  const story = (id: string, deps: string[], start: string | null, end: string | null, over: Record<string, unknown> = {}) => ({
    id,
    title: id,
    notes: "n",
    checklist: null,
    archivedAt: null,
    startsAt: start ? d(start) : null,
    endsAt: end ? d(end) : null,
    dependencies: deps.map((dependsOnStoryId) => ({ dependsOnStoryId })),
    _count: { comments: 0 },
    ...over,
  });
  const epic = (id: string, deps: string[], start: string | null, end: string | null, stories: unknown[] = []) => ({
    id,
    title: id,
    description: null,
    startsAt: start ? d(start) : null,
    endsAt: end ? d(end) : null,
    successMetric: null,
    archivedAt: null,
    owner: null,
    dependencies: deps.map((dependsOnEpicId) => ({ dependsOnEpicId })),
    stories,
  });
  const rollup = (effective: string) => ({ computed: effective, override: null, effective });

  beforeEach(() => {
    db.project.findUnique.mockResolvedValue({ kind: "Standard" });
    db.task.findMany.mockResolvedValue([]);
  });

  it("reports dependsOn, blocked and date conflicts on epics and stories", async () => {
    db.epic.findMany.mockResolvedValue([
      epic("e1", [], "2026-10-05", "2026-10-30", [story("s1", [], "2026-10-05", "2026-10-16"), story("s2", ["s1"], "2026-10-12", "2026-10-20")]),
      epic("e2", ["e1"], "2026-10-12", "2026-11-13"),
      epic("e3", ["e1"], "2026-11-02", "2026-11-13"),
    ]);
    vi.mocked(loadProjectRollups).mockResolvedValue({
      epics: new Map([["e1", rollup("InProgress")], ["e2", rollup("Todo")], ["e3", rollup("Todo")]]),
      stories: new Map([["s1", rollup("InProgress")], ["s2", rollup("Todo")]]),
    } as never);
    const { epics } = await runListEpics("u1", { projectId: "p1" });
    const [e1, e2, e3] = epics;
    expect(e1).toMatchObject({ dependsOn: [], blocked: false, dateConflicts: [] });
    expect(e1.stories[1]).toMatchObject({ dependsOn: ["s1"], blocked: true, dateConflicts: [{ blockerId: "s1", startsBeforeBlockerEnds: true }] });
    expect(e2).toMatchObject({ dependsOn: ["e1"], blocked: true, dateConflicts: [{ blockerId: "e1", startsBeforeBlockerEnds: true }] });
    expect(e3).toMatchObject({ dependsOn: ["e1"], blocked: true, dateConflicts: [] });
  });

  it("clears blocked once the blocker is done, and reports no conflict when either side is unscheduled", async () => {
    db.epic.findMany.mockResolvedValue([epic("e1", [], null, null), epic("e2", ["e1"], "2026-10-12", "2026-11-13")]);
    vi.mocked(loadProjectRollups).mockResolvedValue({ epics: new Map([["e1", rollup("Done")]]), stories: new Map() } as never);
    const { epics } = await runListEpics("u1", { projectId: "p1" });
    expect(epics[1]).toMatchObject({ dependsOn: ["e1"], blocked: false, dateConflicts: [] });
  });

  it("returns epics with no weeks", async () => {
    db.epic.findMany.mockResolvedValue([epic("e1", [], null, null)]);
    vi.mocked(loadProjectRollups).mockResolvedValue({ epics: new Map(), stories: new Map() } as never);
    const { epics } = await runListEpics("u1", { projectId: "p1" });
    expect(epics[0]).toMatchObject({ startsAt: null, endsAt: null, blocked: false });
  });

  it("ignores a blocker that is archived and not listed", async () => {
    db.epic.findMany.mockResolvedValue([epic("e2", ["archived-epic"], "2026-10-12", "2026-11-13")]);
    vi.mocked(loadProjectRollups).mockResolvedValue({ epics: new Map(), stories: new Map() } as never);
    const { epics } = await runListEpics("u1", { projectId: "p1" });
    expect(epics[0]).toMatchObject({ dependsOn: ["archived-epic"], blocked: false, dateConflicts: [] });
  });
});

describe("task lists carry blocked and the dependencies filter", () => {
  const myRow = (over: Record<string, unknown> = {}) => ({
    id: "t1",
    title: "T",
    status: "Todo",
    priority: "Normal",
    dueAt: null,
    sprintStartsOn: null,
    carryCount: 0,
    completedAt: null,
    dueAtDefault: false,
    offeringId: null,
    createdAt: new Date("2026-12-01"),
    projectId: "p1",
    project: { name: "P" },
    epicId: null,
    epic: null,
    domain: null,
    assignees: [],
    dependencies: [],
    ...over,
  });

  it("list_my_tasks sets blocked per task and passes the filter to the query", async () => {
    db.task.findMany.mockResolvedValue([myRow({ id: "a", dependencies: [blocker("Todo")] }), myRow({ id: "b", dependencies: [blocker("Done")] })]);
    const out = await runListMyTasks("u1", { dependencies: "blocked" });
    expect(out.tasks.map((t) => [t.id, t.blocked])).toEqual([["a", true], ["b", false]]);
    expect(db.task.findMany.mock.calls[0]![0].where).toMatchObject({ dependencies: { some: expect.anything() } });
    expect(LIST_MY_TASKS_TOOL.inputSchema.properties.dependencies.enum).toEqual(["blocked", "blocking"]);
  });

  it("list_my_tasks rejects an unknown filter value", async () => {
    await expect(runListMyTasks("u1", { dependencies: "nope" })).rejects.toMatchObject({ name: "McpInvalidError" });
  });

  it("list_board_tasks sets blocked and filters to blocking", async () => {
    db.task.findMany.mockResolvedValue([
      { id: "a", title: "A", status: "Todo", priority: "Normal", dueAt: null, dueAtDefault: false, completedAt: null, offeringId: null, createdAt: new Date("2026-12-01"), assignees: [], dependencies: [blocker("InProgress")] },
    ]);
    const out = await runListBoardTasks("u1", { board: "core", dependencies: "blocking" });
    expect(out.tasks[0]).toMatchObject({ id: "a", blocked: true });
    expect(db.task.findMany.mock.calls[0]![0].where).toMatchObject({ blocking: { some: expect.anything() } });
    expect(LIST_BOARD_TASKS_TOOL.inputSchema.properties.dependencies.enum).toEqual(["blocked", "blocking"]);
  });

  it("the backlog resource sets blocked and accepts a dependencies filter on its URI", async () => {
    expect(matchProjectBacklogUri("dali://projects/p1/backlog?dependencies=blocked")).toEqual({ projectId: "p1", dependencies: "blocked" });
    expect(matchProjectBacklogUri("dali://projects/p1/backlog")).toEqual({ projectId: "p1" });
    expect(matchProjectBacklogUri("dali://projects/p1/backlog?dependencies=other")).toBeNull();
    db.project.findUnique.mockResolvedValue({ id: "p1", name: "P", kind: "Standard" });
    db.task.findMany.mockResolvedValue([
      { id: "a", title: "A", status: "Todo", priority: "Normal", epicId: null, epic: null, dueAt: null, dueAtDefault: false, carryCount: 0, assignees: [], dependencies: [blocker("Todo")] },
    ]);
    const data = JSON.parse(await readProjectBacklogResource("p1", undefined, "blocked"));
    expect(data.tasks[0].blocked).toBe(true);
    expect(db.task.findMany.mock.calls[0]![0].where).toMatchObject({ projectId: "p1", dependencies: { some: expect.anything() } });
  });
});
