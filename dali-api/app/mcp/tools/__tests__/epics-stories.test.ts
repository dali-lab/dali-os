import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../_board-sprints", () => ({ loadBoardGrid: vi.fn(async () => null), gridSprints: vi.fn(() => []) }));
vi.mock("~/projects/lib/rollup-status.server", () => ({ loadProjectRollups: vi.fn() }));
vi.mock("~/lib/roles", async (orig) => {
  const real = await orig<typeof import("~/lib/roles")>();
  return { ...real, isCore: vi.fn(), isProjectMember: vi.fn() };
});

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { isCore, isProjectMember } from "~/lib/roles";
import { loadProjectRollups } from "~/projects/lib/rollup-status.server";
import type { Rollup } from "~/projects/lib/rollup-status";
import type { TaskStatus } from "~/projects/lib/task-board";
import { runListEpics, LIST_EPICS_TOOL } from "~/mcp/tools/list-epics";
import {
  runCreateEpic,
  CreateEpicError,
  CREATE_EPIC_PROPERTIES,
} from "~/mcp/tools/create-epic";
import { runUpdateEpic, UPDATE_EPIC_PROPERTIES } from "~/mcp/tools/update-epic";
import { runDeleteEpic } from "~/mcp/tools/delete-epic";
import { runCreateStory, CREATE_STORY_PROPERTIES } from "~/mcp/tools/create-story";
import { runUpdateStory, UPDATE_STORY_PROPERTIES } from "~/mcp/tools/update-story";
import { runDeleteStory } from "~/mcp/tools/delete-story";
import { MANAGE_EPIC_TOOL } from "~/mcp/tools/faceted/manage-epic";

const mockPrisma = prisma as unknown as {
  epic: {
    findMany: ReturnType<typeof vi.fn>;
    count: ReturnType<typeof vi.fn>;
    findFirst: ReturnType<typeof vi.fn>;
    findUnique: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    delete: ReturnType<typeof vi.fn>;
  };
  userStory: {
    findUnique: ReturnType<typeof vi.fn>;
    findFirst: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    delete: ReturnType<typeof vi.fn>;
  };
  project: { findUnique: ReturnType<typeof vi.fn> };
  term: { findMany: ReturnType<typeof vi.fn> };
  $transaction: ReturnType<typeof vi.fn>;
};

beforeEach(() => {
  vi.clearAllMocks();
  mockPrisma.$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(prisma));
  vi.mocked(loadProjectRollups).mockResolvedValue({ epics: new Map(), stories: new Map() });
  (prisma as unknown as { task: { findMany: ReturnType<typeof vi.fn> } }).task.findMany.mockResolvedValue([]);
});

describe("epic + story tools", () => {
  it("scopes are right", () => {
    expect(LIST_EPICS_TOOL.requiredScope).toBe("mcp:read");
  });

  const rollup = (computed: TaskStatus, override: TaskStatus | null = null): Rollup => ({
    computed,
    override,
    effective: override ?? computed,
  });
  const epicRow = (id: string) => ({
    id,
    title: id,
    description: null,
    startsAt: null,
    endsAt: null,
    dependencies: [],
    stories: [
      { id: `${id}-s`, title: "S", notes: "n", checklist: [{ text: "a", done: true }], startsAt: null, endsAt: null, dependencies: [], _count: { comments: 2 } },
    ],
  });

  it("list_epics 404s on a missing project", async () => {
    mockPrisma.project.findUnique.mockResolvedValue(null);
    await expect(runListEpics("u1", { projectId: "nope" })).rejects.toMatchObject({ name: "McpNotFoundError" });
    expect(mockPrisma.epic.findMany).not.toHaveBeenCalled();
  });

  it("list_epics refuses a Core board to a non-Core caller", async () => {
    mockPrisma.project.findUnique.mockResolvedValue({ kind: "CoreBoard" });
    vi.mocked(isCore).mockResolvedValue(false);
    await expect(runListEpics("u1", { projectId: "p1" })).rejects.toMatchObject({ name: "McpForbiddenError" });
    expect(mockPrisma.epic.findMany).not.toHaveBeenCalled();
  });

  it("list_epics reads a Core board for a Core caller", async () => {
    mockPrisma.project.findUnique.mockResolvedValue({ kind: "CoreBoard" });
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.epic.findMany.mockResolvedValue([epicRow("e1")]);
    const out = await runListEpics("u1", { projectId: "p1" });
    expect(out.epics.map((e) => e.id)).toEqual(["e1"]);
  });

  it("list_epics returns effective, computed and override status with checklist and comment count", async () => {
    mockPrisma.project.findUnique.mockResolvedValue({ kind: "Standard" });
    mockPrisma.epic.findMany.mockResolvedValue([epicRow("e1")]);
    vi.mocked(loadProjectRollups).mockResolvedValue({
      epics: new Map([["e1", rollup("InProgress", "Done")]]),
      stories: new Map([["e1-s", rollup("Todo")]]),
    });
    const out = await runListEpics("u1", { projectId: "p1" });
    expect(out.epics[0]).toMatchObject({
      id: "e1",
      status: "Done",
      computedStatus: "InProgress",
      statusOverride: "Done",
    });
    expect(out.epics[0].stories[0]).toMatchObject({
      status: "Todo",
      computedStatus: "Todo",
      statusOverride: null,
      checklist: [{ text: "a", done: true }],
      commentCount: 2,
    });
  });

  it("list_epics filters on the effective status and pages in memory", async () => {
    mockPrisma.project.findUnique.mockResolvedValue({ kind: "Standard" });
    mockPrisma.epic.findMany.mockResolvedValue([epicRow("e1"), epicRow("e2"), epicRow("e3")]);
    vi.mocked(loadProjectRollups).mockResolvedValue({
      epics: new Map([
        ["e1", rollup("Todo")],
        ["e2", rollup("Todo", "Done")],
        ["e3", rollup("Done")],
      ]),
      stories: new Map(),
    });
    const done = await runListEpics("u1", { projectId: "p1", status: ["Done"], limit: 1 });
    expect(done.epics.map((e) => e.id)).toEqual(["e2"]);
    expect(done.page).toMatchObject({ hasMore: true, total: 2 });
    const next = await runListEpics("u1", { projectId: "p1", status: ["Done"], limit: 1, cursor: done.page.nextCursor! });
    expect(next.epics.map((e) => e.id)).toEqual(["e3"]);
    expect(mockPrisma.epic.findMany.mock.calls.at(-1)![0].orderBy).toEqual([{ position: "asc" }, { id: "asc" }]);
  });

  it("list_epics rejects a bad cursor", async () => {
    mockPrisma.project.findUnique.mockResolvedValue({ kind: "Standard" });
    await expect(runListEpics("u1", { projectId: "p1", cursor: "nope" })).rejects.toThrow(/Invalid cursor/);
  });

  it("create_epic enforces title and date order", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    await expect(
      runCreateEpic("u1", { projectId: "p1", title: "x", startsAt: "2026-06-14", endsAt: "2026-06-01" }),
    ).rejects.toBeInstanceOf(CreateEpicError);
  });

  it("create_epic creates with defaults", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.project.findUnique.mockResolvedValue({ id: "p1" });
    mockPrisma.epic.findFirst.mockResolvedValue({ position: 2 });
    mockPrisma.epic.create.mockResolvedValue({ id: "e-new" });
    const out = await runCreateEpic("u1", { projectId: "p1", title: "Build" });
    expect(out).toEqual({ id: "e-new" });
    expect(mockPrisma.epic.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ position: 3, description: null }),
      }),
    );
    expect(mockPrisma.epic.create.mock.calls[0]![0].data).not.toHaveProperty("status");
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "epic.created",
      entityId: "e-new",
      actor: { kind: "member", userId: "u1" },
      data: { projectId: "p1" },
      request: undefined,
    });
  });

  it("no longer takes a legacy status input on epics or stories", () => {
    for (const props of [CREATE_EPIC_PROPERTIES, UPDATE_EPIC_PROPERTIES, CREATE_STORY_PROPERTIES, UPDATE_STORY_PROPERTIES]) {
      expect(props).not.toHaveProperty("status");
      expect(props).toHaveProperty("statusOverride");
    }
  });

  it("update_epic clears description with empty string", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.epic.findUnique.mockResolvedValue({ id: "e1", projectId: "p1", startsAt: null, endsAt: null });
    mockPrisma.epic.update.mockResolvedValue({});
    await runUpdateEpic("u1", { epicId: "e1", description: "  " });
    expect(mockPrisma.epic.update).toHaveBeenCalledWith({
      where: { id: "e1" },
      data: { description: null },
    });
  });

  it("update_epic sets and clears statusOverride and returns the rollup", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.epic.findUnique.mockResolvedValue({ id: "e1", projectId: "p1", startsAt: null, endsAt: null });
    mockPrisma.epic.update.mockResolvedValue({});
    vi.mocked(loadProjectRollups).mockResolvedValue({
      epics: new Map([["e1", rollup("Todo", "Cancelled")]]),
      stories: new Map(),
    });
    const set = await runUpdateEpic("u1", { epicId: "e1", statusOverride: "Cancelled" });
    expect(mockPrisma.epic.update).toHaveBeenLastCalledWith({
      where: { id: "e1" },
      data: { statusOverride: "Cancelled" },
    });
    expect(set).toMatchObject({ ok: true, status: "Cancelled", computedStatus: "Todo", statusOverride: "Cancelled" });

    await runUpdateEpic("u1", { epicId: "e1", statusOverride: null });
    expect(mockPrisma.epic.update).toHaveBeenLastCalledWith({ where: { id: "e1" }, data: { statusOverride: null } });
  });

  it("update_epic rejects an unknown statusOverride and a caller without edit access", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.epic.findUnique.mockResolvedValue({ id: "e1", projectId: "p1", startsAt: null, endsAt: null });
    await expect(runUpdateEpic("u1", { epicId: "e1", statusOverride: "Open" })).rejects.toMatchObject({ status: 400 });
    vi.mocked(isCore).mockResolvedValue(false);
    vi.mocked(isProjectMember).mockResolvedValue(false);
    await expect(runUpdateEpic("u1", { epicId: "e1", statusOverride: "Done" })).rejects.toMatchObject({ status: 403 });
  });

  it("create_epic stores a statusOverride only when given", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.project.findUnique.mockResolvedValue({ id: "p1" });
    mockPrisma.epic.findFirst.mockResolvedValue(null);
    mockPrisma.epic.create.mockResolvedValue({ id: "e2" });
    await runCreateEpic("u1", { projectId: "p1", title: "A", statusOverride: "InReview" });
    expect(mockPrisma.epic.create.mock.calls.at(-1)![0].data).toMatchObject({ statusOverride: "InReview" });
    await runCreateEpic("u1", { projectId: "p1", title: "B" });
    expect(mockPrisma.epic.create.mock.calls.at(-1)![0].data).not.toHaveProperty("statusOverride");
  });

  it("delete_epic removes the stories and unlinks every task from the epic and story", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.epic.findUnique.mockResolvedValue({ id: "e1", projectId: "p1", title: "Build" });
    (prisma as any).task.updateMany.mockResolvedValue({ count: 4 });
    (prisma as any).userStory.deleteMany.mockResolvedValue({ count: 2 });
    const out = await runDeleteEpic("u1", { epicId: "e1" });
    expect(out).toEqual({ ok: true, epicId: "e1" });
    expect(mockPrisma.$transaction).toHaveBeenCalled();
    expect((prisma as any).task.updateMany).toHaveBeenCalledWith({
      where: { epicId: "e1" },
      data: { epicId: null, storyId: null },
    });
    expect((prisma as any).userStory.deleteMany).toHaveBeenCalledWith({ where: { epicId: "e1" } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "epic.deleted",
      entityId: "e1",
      actor: { kind: "member", userId: "u1" },
      data: { projectId: "p1", tasksUnlinked: 4, storiesDeleted: 2 },
      auditMetadata: { title: "Build" },
      request: undefined,
    });
  });

  it("the epic delete and manage_epic descriptions say stories are deleted", () => {
    expect(MANAGE_EPIC_TOOL.def.description).toMatch(/delete an epic and all of its stories/);
  });

  it("create_story appends position 0 when first", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.epic.findUnique.mockResolvedValue({ id: "e1", projectId: "p1" });
    mockPrisma.userStory.findFirst.mockResolvedValue(null);
    mockPrisma.userStory.create.mockResolvedValue({ id: "us1" });
    const out = await runCreateStory("u1", { epicId: "e1", title: "Story" });
    expect(out).toEqual({ id: "us1" });
    expect(mockPrisma.userStory.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ position: 0, notes: null }),
      }),
    );
    expect(mockPrisma.userStory.create.mock.calls[0]![0].data).not.toHaveProperty("status");
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "story.created",
      entityId: "us1",
      actor: { kind: "member", userId: "u1" },
      data: { projectId: "p1", epicId: "e1" },
      request: undefined,
    });
  });

  it("update_story rejects empty title", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.userStory.findUnique.mockResolvedValue({
      id: "us1",
      epic: { projectId: "p1" },
    });
    await expect(
      runUpdateStory("u1", { storyId: "us1", title: "  " }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it("delete_story rejects callers without project edit access", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    vi.mocked(isProjectMember).mockResolvedValue(false);
    mockPrisma.userStory.findUnique.mockResolvedValue({
      id: "us1",
      epic: { projectId: "p1" },
    });
    await expect(runDeleteStory("u1", { storyId: "us1" })).rejects.toMatchObject({
      status: 403,
    });
  });

  it("delete_story allows a non-Core project member (web parity)", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    vi.mocked(isProjectMember).mockResolvedValue(true);
    mockPrisma.userStory.findUnique.mockResolvedValue({
      id: "us1",
      epic: { projectId: "p1" },
    });
    mockPrisma.userStory.delete.mockResolvedValue({});
    const out = await runDeleteStory("u1", { storyId: "us1" });
    expect(emit).toHaveBeenCalledExactlyOnceWith(prisma, {
      type: "story.deleted",
      entityId: "us1",
      actor: { kind: "member", userId: "u1" },
      data: { projectId: "p1" },
      request: undefined,
    });
    expect(out).toEqual({ ok: true, storyId: "us1" });
    expect((prisma as any).task.updateMany).toHaveBeenCalledWith({ where: { storyId: "us1" }, data: { storyId: null } });
    expect(isProjectMember).toHaveBeenCalledWith("u1", "p1");
  });

  it("create_story and update_story set and clear statusOverride", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    mockPrisma.epic.findUnique.mockResolvedValue({ id: "e1", projectId: "p1" });
    mockPrisma.userStory.findFirst.mockResolvedValue(null);
    mockPrisma.userStory.create.mockResolvedValue({ id: "us1" });
    await runCreateStory("u1", { epicId: "e1", title: "S", statusOverride: "Done" });
    expect(mockPrisma.userStory.create.mock.calls.at(-1)![0].data).toMatchObject({ statusOverride: "Done" });

    mockPrisma.userStory.findUnique.mockResolvedValue({ id: "us1", epic: { projectId: "p1" } });
    mockPrisma.userStory.update.mockResolvedValue({});
    vi.mocked(loadProjectRollups).mockResolvedValue({
      epics: new Map(),
      stories: new Map([["us1", rollup("InProgress")]]),
    });
    const cleared = await runUpdateStory("u1", { storyId: "us1", statusOverride: null });
    expect(mockPrisma.userStory.update).toHaveBeenLastCalledWith({
      where: { id: "us1" },
      data: { statusOverride: null },
    });
    expect(cleared).toMatchObject({ status: "InProgress", computedStatus: "InProgress", statusOverride: null });
    await expect(runUpdateStory("u1", { storyId: "us1", statusOverride: "Open" })).rejects.toMatchObject({ status: 400 });
  });
});
