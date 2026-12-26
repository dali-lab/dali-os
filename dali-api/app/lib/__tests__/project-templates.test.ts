import { describe, it, expect, vi, beforeEach } from "vitest";

// ─── Mocks ───────────────────────────────────────────────────────────────────
// A minimal prisma stub. Query/write methods are per-test vi.fns; $transaction
// invokes its callback with a `tx` whose create methods hand back sequential ids
// and record their args so we can assert remapping.

const prismaMock = vi.hoisted(() => ({
  epic: { findMany: vi.fn() },
  task: { findMany: vi.fn() },
  project: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
  term: { findUnique: vi.fn() },
  projectTemplate: { findUnique: vi.fn(), create: vi.fn(), delete: vi.fn() },
  $transaction: vi.fn(),
}));

vi.mock("~/lib/db.server", () => ({ prisma: prismaMock }));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/groups.server", () => ({ ensureProjectGroup: vi.fn() }));
vi.mock("~/drive/lib/page-copy.server", () => ({ duplicatePage: vi.fn() }));
vi.mock("~/projects/lib/task-sprint.server", async () => {
  const { sprintContext } = await import("~/projects/lib/__tests__/helpers/sprint-context");
  const { snapToSprintStart } = await import("~/lib/board-sprints.shared");
  return {
    loadBoardSprintContext: vi.fn(async () => sprintContext()),
    snapToBoardSprint: (ctx: ReturnType<typeof sprintContext>, day: number) =>
      snapToSprintStart(day, ctx.terms.flatMap((t) => t.sprints)),
  };
});

import { emit } from "~/lib/events/emit.server";
import {
  captureProjectBlueprint,
  captureProjectTemplate,
  deleteProjectTemplate,
  instantiateProjectTemplate,
  type ProjectBlueprint,
} from "../project-templates.server";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("captureProjectBlueprint", () => {
  const date = (iso: string) => new Date(`${iso}T00:00:00Z`);

  it("assigns epic and story refs and remaps task links", async () => {
    prismaMock.epic.findMany.mockResolvedValue([
      { id: "epicA", title: "A", description: "da", stories: [{ id: "storyA", title: "S", notes: null, successMetric: null, acceptanceCriteria: null, category: null }] },
    ]);
    prismaMock.task.findMany.mockResolvedValue([
      { id: "t1", title: "Task", description: null, status: "Done", priority: "Normal", checklist: [{ text: "x", done: false }], epicId: "epicA", storyId: "storyA", domainId: "d1", startsAt: null, dueAt: null },
    ]);

    const bp = await captureProjectBlueprint("proj");

    expect(bp.version).toBe(2);
    expect(bp.epics[0].ref).toBe("e0");
    expect(bp.epics[0].stories[0].ref).toBe("s0");
    expect(bp).not.toHaveProperty("sprints");
    expect(bp.epics[0]).not.toHaveProperty("status");
    expect(bp.epics[0].stories[0]).not.toHaveProperty("status");
    expect(bp.tasks[0]).toMatchObject({ epicRef: "e0", storyRef: "s0", domainId: "d1" });
    expect(bp.tasks[0].checklist).toEqual([{ text: "x", done: false }]);
  });

  it("captures the story checklist next to its acceptance criteria", async () => {
    const checklist = [{ text: "Loads", done: true }];
    prismaMock.epic.findMany.mockResolvedValue([
      { id: "e", title: "A", description: null, stories: [{ id: "s", title: "S", notes: null, successMetric: null, acceptanceCriteria: "Old", checklist, category: null, priority: null }] },
      { id: "f", title: "B", description: null, stories: [{ id: "t", title: "T", notes: null, successMetric: null, acceptanceCriteria: null, checklist: null, category: null, priority: null }] },
    ]);
    prismaMock.task.findMany.mockResolvedValue([]);
    const bp = await captureProjectBlueprint("proj");
    expect(bp.epics[0].stories[0]).toMatchObject({ acceptanceCriteria: "Old", checklist });
    expect(bp.epics[1].stories[0].checklist).toBeNull();
  });

  it("leaves archived epics and stories out of the capture", async () => {
    prismaMock.epic.findMany.mockResolvedValue([]);
    prismaMock.task.findMany.mockResolvedValue([]);
    await captureProjectBlueprint("proj");
    expect(prismaMock.epic.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { projectId: "proj", archivedAt: null },
        include: { stories: expect.objectContaining({ where: { archivedAt: null } }) },
      }),
    );
  });

  it("keeps task dates as day offsets from the earliest dated task", async () => {
    prismaMock.epic.findMany.mockResolvedValue([]);
    prismaMock.task.findMany.mockResolvedValue([
      { id: "a", title: "A", description: null, status: "Todo", priority: "Normal", checklist: null, epicId: null, storyId: null, domainId: null, startsAt: date("2026-10-05"), dueAt: date("2026-10-09") },
      { id: "b", title: "B", description: null, status: "Todo", priority: "Normal", checklist: null, epicId: null, storyId: null, domainId: null, startsAt: null, dueAt: date("2026-10-19") },
      { id: "c", title: "C", description: null, status: "Backlog", priority: "Normal", checklist: null, epicId: null, storyId: null, domainId: null, startsAt: null, dueAt: null },
    ]);
    const { tasks } = await captureProjectBlueprint("proj");
    expect(tasks.map((t) => [t.startOffsetDays, t.dueOffsetDays])).toEqual([[0, 4], [null, 14], [null, null]]);
  });
});

describe("instantiateProjectTemplate", () => {
  function setup(blueprint: ProjectBlueprint) {
    prismaMock.projectTemplate.findUnique.mockResolvedValue({ id: "tpl", blueprint, iconEmoji: "🚀", overviewSourcePageId: null });
    prismaMock.term.findUnique.mockResolvedValue({ startDate: new Date("2026-09-14T00:00:00Z") });
    const created: { project: any[]; epic: any[]; story: any[]; task: any[] } = { project: [], epic: [], story: [], task: [] };
    const tx = {
      project: { create: vi.fn(async ({ data }: any) => (created.project.push(data), { id: "newProj", name: "New", kind: "Standard", status: "Active" })) },
      epic: {
        create: vi.fn(async ({ data }: any) => { created.epic.push(data); return { id: `epic_${created.epic.length}` }; }),
        findUnique: vi.fn(async () => ({ archivedAt: null })),
      },
      userStory: { create: vi.fn(async ({ data }: any) => { created.story.push(data); return { id: `story_${created.story.length}` }; }) },
      task: { create: vi.fn(async ({ data }: any) => { created.task.push(data); return { id: `task_${created.task.length}` }; }) },
    };
    prismaMock.$transaction.mockImplementation(async (fn: any) => fn(tx));
    return created;
  }

  const storyBase = { notes: null, successMetric: null, acceptanceCriteria: null, category: null };
  const taskBase = { description: null, priority: "High" as const, checklist: null, domainId: null };

  it("rebuilds epics, stories and tasks, remapping epic and story links", async () => {
    const created = setup({
      version: 2,
      epics: [{ ref: "e0", title: "Epic", description: null, stories: [{ ref: "s0", title: "Story", ...storyBase }] }],
      tasks: [{ ...taskBase, title: "T", status: "Done", checklist: [{ text: "c", done: true }], epicRef: "e0", storyRef: "s0" }],
    });
    const res = await instantiateProjectTemplate({ templateId: "tpl", name: "New", createdBy: "u1" });
    expect(res.id).toBe("newProj");
    expect(created.story[0]).toMatchObject({ epicId: "epic_1" });
    expect(created.task[0]).toMatchObject({ epicId: "epic_1", storyId: "story_1", createdById: "u1" });
    expect(created.task[0].checklist).toEqual([{ text: "c", done: true }]);
  });

  it("uses the description, status and icon typed in the form, and the template's icon and Active without them", async () => {
    const empty: ProjectBlueprint = { version: 2, epics: [], tasks: [] };
    const typed = setup(empty);
    await instantiateProjectTemplate({ templateId: "tpl", name: "New", createdBy: "u1", description: "A map app", status: "Paused", iconEmoji: "🗺" });
    expect(typed.project[0]).toMatchObject({ description: "A map app", status: "Paused", iconEmoji: "🗺" });
    const bare = setup(empty);
    await instantiateProjectTemplate({ templateId: "tpl", name: "New", createdBy: "u1" });
    expect(bare.project[0]).toMatchObject({ description: null, status: "Active", iconEmoji: "🚀" });
  });

  it("does not write a story priority from an older blueprint", async () => {
    const created = setup({
      version: 2,
      epics: [{ ref: "e0", title: "Epic", description: null, stories: [{ ref: "s0", title: "Story", ...storyBase, ...{ priority: "Must" } }] }],
      tasks: [],
    });
    await instantiateProjectTemplate({ templateId: "tpl", name: "New", createdBy: "u1" });
    expect(created.story[0]).not.toHaveProperty("priority");
  });

  it("restores the story checklist and folds acceptance criteria into it", async () => {
    const created = setup({
      version: 2,
      epics: [
        {
          ref: "e0",
          title: "Epic",
          description: null,
          stories: [
            { ref: "s0", title: "Kept", ...storyBase, acceptanceCriteria: "loads\nSaves", checklist: [{ text: "Loads", done: true }] },
            { ref: "s1", title: "Old template", ...storyBase, acceptanceCriteria: "- Works" },
            { ref: "s2", title: "Bare", ...storyBase },
          ],
        },
      ],
      tasks: [],
    });
    await instantiateProjectTemplate({ templateId: "tpl", name: "New", createdBy: "u1" });
    expect(created.story[0].checklist).toEqual([
      { text: "Loads", done: true },
      { text: "Saves", done: false },
    ]);
    expect(created.story[1].checklist).toEqual([{ text: "Works", done: false }]);
    expect(created.story[2]).not.toHaveProperty("checklist");
  });

  it("keeps the story checklist through a capture and restore round trip", async () => {
    const checklist = [
      { text: "Card order survives refresh", done: false },
      { text: "Keyboard reordering works", done: true },
    ];
    prismaMock.epic.findMany.mockResolvedValue([
      { id: "e", title: "Epic", description: null, stories: [{ id: "s", title: "S", notes: null, successMetric: null, acceptanceCriteria: "Card order survives refresh", checklist, category: null, priority: null }] },
    ]);
    prismaMock.task.findMany.mockResolvedValue([]);
    const blueprint = JSON.parse(JSON.stringify(await captureProjectBlueprint("proj")));
    const created = setup(blueprint);
    await instantiateProjectTemplate({ templateId: "tpl", name: "New", createdBy: "u1" });
    expect(created.story[0].checklist).toEqual(checklist);
  });

  it("resets status to Backlog for undated tasks and Todo for dated ones", async () => {
    const created = setup({
      version: 2,
      epics: [],
      tasks: [
        { ...taskBase, title: "Undated", status: "Done", epicRef: null },
        { ...taskBase, title: "Dated", status: "InReview", epicRef: null, dueOffsetDays: 4 },
      ],
    });
    await instantiateProjectTemplate({ templateId: "tpl", name: "New", createdBy: "u1", initialTermId: "t26f" });
    expect(created.task[0]).toMatchObject({ status: "Backlog", dueAt: null, sprintStartsOn: null });
    expect(created.task[1]).toMatchObject({ status: "Todo", dueAtDefault: false });
  });

  it("places dated tasks from the initial term start and snaps their sprint", async () => {
    const created = setup({
      version: 2,
      epics: [],
      tasks: [{ ...taskBase, title: "Dated", status: "Todo", epicRef: null, startOffsetDays: 0, dueOffsetDays: 9 }],
    });
    await instantiateProjectTemplate({ templateId: "tpl", name: "New", createdBy: "u1", initialTermId: "t26f" });
    expect(created.task[0].startsAt).toEqual(new Date("2026-09-14T00:00:00Z"));
    expect(created.task[0].dueAt).toEqual(new Date("2026-09-23T00:00:00Z"));
    expect(created.task[0].sprintStartsOn).toEqual(new Date("2026-09-21T00:00:00Z"));
  });

  it("still applies a version 1 blueprint, landing every task in Backlog", async () => {
    const created = setup({
      version: 1,
      epics: [{ ref: "e0", title: "Epic", description: null, stories: [{ title: "Story", ...storyBase }] }],
      tasks: [{ ...taskBase, title: "Old", status: "Todo", epicRef: "e0" }],
    });
    await instantiateProjectTemplate({ templateId: "tpl", name: "New", createdBy: "u1" });
    expect(created.task[0]).toMatchObject({ status: "Backlog", storyId: null, epicId: "epic_1" });
  });
});

describe("project template events", () => {
  const actor = { kind: "member", userId: "u1" };
  const bp: ProjectBlueprint = {
    version: 2,
    epics: [],
    tasks: [{ title: "T", description: null, priority: "High", checklist: null, domainId: null, status: "Todo", epicRef: null }],
  };

  beforeEach(() => {
    prismaMock.projectTemplate.findUnique.mockResolvedValue({ id: "tpl", blueprint: bp, iconEmoji: null, overviewSourcePageId: null });
    prismaMock.term.findUnique.mockResolvedValue(null);
    prismaMock.$transaction.mockImplementation(async (fn: any) =>
      fn({
        project: { create: vi.fn(async () => ({ id: "newProj", name: "New", kind: "Standard", status: "Active" })) },
        epic: { create: vi.fn() },
        userStory: { create: vi.fn() },
        task: { create: vi.fn(async () => ({ id: "task1" })) },
        projectTemplate: {
          create: vi.fn(async () => ({ id: "tpl2" })),
          delete: vi.fn(),
        },
      }),
    );
  });

  it("emits project.created and one task.created per task when instantiating", async () => {
    await instantiateProjectTemplate({ templateId: "tpl", name: "New", createdBy: "u1" });
    const emitted = vi.mocked(emit).mock.calls.map((c) => c[1]);
    expect(emitted).toEqual([
      { type: "project.created", entityId: "newProj", actor, data: { kind: "Standard", status: "Active" }, request: undefined },
      { type: "task.created", entityId: "task1", actor, data: { projectId: "newProj", status: "Backlog" }, request: undefined },
    ]);
  });

  it("emits nothing for the tasks when the project rows fail to write", async () => {
    prismaMock.$transaction.mockRejectedValueOnce(new Error("db down"));
    await expect(instantiateProjectTemplate({ templateId: "tpl", name: "New", createdBy: "u1" })).rejects.toThrow("db down");
    expect(emit).not.toHaveBeenCalled();
  });

  it("emits project_template.created when a project is captured", async () => {
    prismaMock.project.findUnique.mockResolvedValue({ id: "proj", iconEmoji: null, overviewPageId: null });
    prismaMock.epic.findMany.mockResolvedValue([]);
    prismaMock.task.findMany.mockResolvedValue([]);
    await captureProjectTemplate({ projectId: "proj", name: " Kickoff ", createdBy: "u1" });
    expect(emit).toHaveBeenCalledExactlyOnceWith(expect.anything(), {
      type: "project_template.created",
      entityId: "tpl2",
      actor,
      data: { sourceProjectId: "proj" },
    });
  });

  it("emits project_template.deleted when a template is deleted", async () => {
    await deleteProjectTemplate("tpl2", "u1");
    expect(emit).toHaveBeenCalledExactlyOnceWith(expect.anything(), {
      type: "project_template.deleted",
      entityId: "tpl2",
      actor,
      data: {},
    });
  });
});
