import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/mcp/tools/access", async (orig) => ({ ...(await orig<object>()), canEditProject: vi.fn() }));
vi.mock("~/mcp/tools/_board-sprints", async (orig) => ({ ...(await orig<object>()), loadBoardGrid: vi.fn() }));
vi.mock("~/projects/lib/task-create.server", async (orig) => ({ ...(await orig<object>()), createTask: vi.fn() }));
vi.mock("~/projects/lib/task-update.server", async (orig) => ({ ...(await orig<object>()), updateTask: vi.fn() }));
vi.mock("~/projects/lib/epics.server", async (orig) => ({ ...(await orig<object>()), updateEpic: vi.fn() }));
vi.mock("~/projects/lib/rollup-status.server", () => ({ loadProjectRollups: vi.fn().mockResolvedValue({ epics: new Map(), stories: new Map() }) }));
vi.mock("~/mcp/tools/outreach-guard", () => ({ refuseOutreachBoard: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { canEditProject } from "~/mcp/tools/access";
import { MANAGE_EPIC_TOOL } from "~/mcp/tools/faceted/manage-epic";
import { MANAGE_TASK_TOOL } from "~/mcp/tools/faceted/manage-task";
import { InvalidDependencyTargetError, updateEpic } from "~/projects/lib/epics.server";
import { createTask } from "~/projects/lib/task-create.server";
import { TaskUpdateError, updateTask } from "~/projects/lib/task-update.server";
import type { McpCtx } from "~/mcp/registry";

const db = prisma as unknown as {
  task: { count: ReturnType<typeof vi.fn>; findUnique: ReturnType<typeof vi.fn> };
  epic: { findUnique: ReturnType<typeof vi.fn> };
};
const ctx = { user: { id: "u1" } } as unknown as McpCtx;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(canEditProject).mockResolvedValue(true);
  vi.mocked(createTask).mockResolvedValue({ id: "new1", status: "Todo", position: 0, dueAt: null, dueAtDefault: false, sprintStartsOn: null });
  vi.mocked(updateTask).mockResolvedValue({ noop: false } as never);
  vi.mocked(updateEpic).mockResolvedValue({ changed: true });
  db.task.count.mockResolvedValue(2);
  db.task.findUnique.mockResolvedValue({ id: "t1", projectId: "p1" });
  db.epic.findUnique.mockResolvedValue({ id: "e1", projectId: "p1", startsAt: null, endsAt: null, archivedAt: null });
});

describe("manage_task dependsOn", () => {
  it("is a write tool whose create and update both take dependsOn", () => {
    expect(MANAGE_TASK_TOOL.def.requiredScope).toBe("mcp:write");
    expect(MANAGE_TASK_TOOL.def.inputSchema.properties).toHaveProperty("dependsOn");
    expect(MANAGE_EPIC_TOOL.def.requiredScope).toBe("mcp:write");
    expect(MANAGE_EPIC_TOOL.def.inputSchema.properties).toHaveProperty("dependsOn");
  });

  it("create checks the ids are in the project, creates the task and then links them", async () => {
    await MANAGE_TASK_TOOL.run(ctx, { action: "create", projectId: "p1", title: "T", dependsOn: ["a", "b", "a"] });
    expect(db.task.count).toHaveBeenCalledWith({ where: { id: { in: ["a", "b"] }, projectId: "p1" } });
    expect(updateTask).toHaveBeenCalledWith({ taskId: "new1", actorId: "u1", patch: { dependsOnTaskIds: ["a", "b"] } });
  });

  it("create rejects an id from another project before creating anything", async () => {
    db.task.count.mockResolvedValue(1);
    await expect(MANAGE_TASK_TOOL.run(ctx, { action: "create", projectId: "p1", title: "T", dependsOn: ["a", "other"] })).rejects.toMatchObject({
      status: 400,
      message: "Invalid dependency target",
    });
    expect(createTask).not.toHaveBeenCalled();
  });

  it("create without dependsOn does not touch dependencies", async () => {
    await MANAGE_TASK_TOOL.run(ctx, { action: "create", projectId: "p1", title: "T" });
    expect(db.task.count).not.toHaveBeenCalled();
    expect(updateTask).not.toHaveBeenCalled();
  });

  it("update sends the replacement set, and an empty array clears it", async () => {
    await MANAGE_TASK_TOOL.run(ctx, { action: "update", taskId: "t1", dependsOn: ["a"] });
    expect(updateTask).toHaveBeenLastCalledWith({ taskId: "t1", actorId: "u1", patch: { dependsOnTaskIds: ["a"] } });
    await MANAGE_TASK_TOOL.run(ctx, { action: "update", taskId: "t1", dependsOn: [] });
    expect(updateTask).toHaveBeenLastCalledWith({ taskId: "t1", actorId: "u1", patch: { dependsOnTaskIds: [] } });
  });

  it("update leaves dependencies alone when dependsOn is omitted", async () => {
    await MANAGE_TASK_TOOL.run(ctx, { action: "update", taskId: "t1", title: "New" });
    expect(updateTask).toHaveBeenLastCalledWith({ taskId: "t1", actorId: "u1", patch: { title: "New" } });
  });

  it("update surfaces the invalid-target rejection from the shared writer", async () => {
    vi.mocked(updateTask).mockRejectedValue(new TaskUpdateError("Invalid dependency target", 400));
    await expect(MANAGE_TASK_TOOL.run(ctx, { action: "update", taskId: "t1", dependsOn: ["other"] })).rejects.toMatchObject({
      status: 400,
      message: "Invalid dependency target",
    });
  });

  it("refuses a caller who cannot edit the project", async () => {
    vi.mocked(canEditProject).mockResolvedValue(false);
    await expect(MANAGE_TASK_TOOL.run(ctx, { action: "update", taskId: "t1", dependsOn: ["a"] })).rejects.toMatchObject({ status: 403 });
    await expect(MANAGE_TASK_TOOL.run(ctx, { action: "create", projectId: "p1", title: "T", dependsOn: ["a"] })).rejects.toMatchObject({ status: 403 });
    expect(updateTask).not.toHaveBeenCalled();
    expect(createTask).not.toHaveBeenCalled();
  });
});

describe("manage_epic dependsOn", () => {
  it("passes the replacement set to the shared epic writer", async () => {
    await MANAGE_EPIC_TOOL.run(ctx, { action: "update", epicId: "e1", dependsOn: ["e2"] });
    expect(updateEpic).toHaveBeenCalledWith({ epicId: "e1", projectId: "p1", fields: {}, dependsOn: ["e2"], actorId: "u1" });
  });

  it("clears with an empty array and keeps them when omitted", async () => {
    await MANAGE_EPIC_TOOL.run(ctx, { action: "update", epicId: "e1", dependsOn: [] });
    expect(vi.mocked(updateEpic).mock.calls[0]![0].dependsOn).toEqual([]);
    await MANAGE_EPIC_TOOL.run(ctx, { action: "update", epicId: "e1", title: "New" });
    expect(vi.mocked(updateEpic).mock.calls[1]![0].dependsOn).toBeUndefined();
  });

  it("is a no-op when nothing is set", async () => {
    await expect(MANAGE_EPIC_TOOL.run(ctx, { action: "update", epicId: "e1" })).resolves.toMatchObject({ noop: true });
    expect(updateEpic).not.toHaveBeenCalled();
  });

  it("turns an invalid target into a 400", async () => {
    vi.mocked(updateEpic).mockRejectedValue(new InvalidDependencyTargetError());
    await expect(MANAGE_EPIC_TOOL.run(ctx, { action: "update", epicId: "e1", dependsOn: ["other"] })).rejects.toMatchObject({
      status: 400,
      message: "Invalid dependency target",
    });
  });

  it("refuses a caller who cannot edit the project", async () => {
    vi.mocked(canEditProject).mockResolvedValue(false);
    await expect(MANAGE_EPIC_TOOL.run(ctx, { action: "update", epicId: "e1", dependsOn: ["e2"] })).rejects.toMatchObject({ status: 403 });
    expect(updateEpic).not.toHaveBeenCalled();
  });
});
