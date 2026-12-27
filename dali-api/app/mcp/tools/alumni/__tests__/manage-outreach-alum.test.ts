import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({ prisma: { task: { findUnique: vi.fn() }, user: { findUnique: vi.fn() } } }));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn() }));
vi.mock("~/alumni/lib/outreach-initiatives.server", () => ({ addAlumsToRole: vi.fn() }));
vi.mock("~/projects/lib/task-status.server", () => ({ moveTask: vi.fn() }));
vi.mock("~/projects/lib/task-update.server", () => {
  class TaskUpdateError extends Error {
    constructor(
      message: string,
      public status: number,
    ) {
      super(message);
    }
  }
  return { updateTask: vi.fn(), TaskUpdateError };
});
vi.mock("~/projects/lib/task-comments.server", () => ({ addTaskComment: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { isCore } from "~/lib/roles";
import { addAlumsToRole } from "~/alumni/lib/outreach-initiatives.server";
import { moveTask } from "~/projects/lib/task-status.server";
import { TaskUpdateError, updateTask } from "~/projects/lib/task-update.server";
import { addTaskComment } from "~/projects/lib/task-comments.server";
import { McpForbiddenError, McpInvalidError, McpNotFoundError } from "../../../errors";
import { audienceAllows, toolAnnotations } from "../../../tool-policy";
import { REGISTRY_TOOLS } from "../../../registry";
import { ALUMNI_TOOLS } from "..";
import { MANAGE_OUTREACH_ALUM_TOOL, runManageOutreachAlum } from "../manage-outreach-alum";

const taskFind = prisma.task.findUnique as unknown as ReturnType<typeof vi.fn>;
const userFind = prisma.user.findUnique as unknown as ReturnType<typeof vi.fn>;
const request = new Request("http://x");
const ctx = { user: { id: "u1" }, scopes: ["mcp:write"], request } as never;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(isCore).mockResolvedValue(true);
  taskFind.mockResolvedValue({ id: "t1", alumId: "a1", project: { kind: "AlumniOutreach" } });
  userFind.mockResolvedValue({ id: "a1", membershipStatus: "Alumni" });
  vi.mocked(addAlumsToRole).mockResolvedValue({ created: 1, skipped: 0, failed: 0, taskIds: ["t9"] });
  vi.mocked(moveTask).mockResolvedValue({
    taskId: "t1",
    projectId: "p1",
    previousStatus: "Todo",
    newStatus: "InProgress",
    position: 0,
    autoAssignedUserId: "u1",
  });
  vi.mocked(addTaskComment).mockResolvedValue({ id: "c1" } as never);
});

describe("manage_outreach_alum registration", () => {
  it("is a write tool with no flag, Core-only, destructive-by-default and not open world", () => {
    expect(MANAGE_OUTREACH_ALUM_TOOL.requiredScope).toBe("mcp:write");
    const tool = ALUMNI_TOOLS.find((t) => t.def.name === "manage_outreach_alum");
    expect(tool?.featureFlag).toBeUndefined();
    expect(REGISTRY_TOOLS).toContain(tool);
    expect(audienceAllows("manage_outreach_alum", { isCore: false } as never)).toBe(false);
    expect(audienceAllows("manage_outreach_alum", { isCore: true } as never)).toBe(true);
    expect(toolAnnotations(MANAGE_OUTREACH_ALUM_TOOL as never)).toEqual({
      readOnlyHint: false,
      destructiveHint: true,
      openWorldHint: false,
    });
  });

  it("offers only the four actions and the five outreach statuses", () => {
    const props = MANAGE_OUTREACH_ALUM_TOOL.inputSchema.properties;
    expect(props.action.enum).toEqual(["create", "set_status", "set_owner", "add_note"]);
    expect(props.status.enum).toEqual(["not_asked", "asked", "replied", "confirmed", "declined"]);
  });
});

describe("manage_outreach_alum", () => {
  it("refuses a caller who is not Core before touching anything", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    await expect(runManageOutreachAlum(ctx, { action: "add_note", cardId: "t1", body: "x" })).rejects.toBeInstanceOf(McpForbiddenError);
    expect(addTaskComment).not.toHaveBeenCalled();
    expect(taskFind).not.toHaveBeenCalled();
  });

  it("rejects an unknown action and missing fields", async () => {
    await expect(runManageOutreachAlum(ctx, { action: "email" })).rejects.toBeInstanceOf(McpInvalidError);
    await expect(runManageOutreachAlum(ctx, { action: "create", alumId: "a1" })).rejects.toThrow(/roleId/);
    await expect(runManageOutreachAlum(ctx, { action: "set_owner", cardId: "t1" })).rejects.toThrow(/ownerId/);
  });

  describe("create", () => {
    it("adds the alum to the role with the caller as owner by default", async () => {
      const out = await runManageOutreachAlum(ctx, { action: "create", alumId: "a1", roleId: "s1" });
      expect(addAlumsToRole).toHaveBeenCalledWith({ alumIds: ["a1"], storyId: "s1", actorId: "u1", ownerId: undefined, request });
      expect(out).toEqual({ ok: true, cardId: "t9", status: "Not asked" });
    });

    it("passes an explicit owner, or null for none", async () => {
      userFind.mockResolvedValue({ id: "a1", membershipStatus: "Alumni" });
      await runManageOutreachAlum(ctx, { action: "create", alumId: "a1", roleId: "s1", ownerId: "u2" });
      expect(vi.mocked(addAlumsToRole).mock.calls[0]![0].ownerId).toBe("u2");
      await runManageOutreachAlum(ctx, { action: "create", alumId: "a1", roleId: "s1", ownerId: null });
      expect(vi.mocked(addAlumsToRole).mock.calls[1]![0].ownerId).toBeNull();
    });

    it("rejects an unknown user and a member who is not an alum", async () => {
      userFind.mockResolvedValueOnce(null);
      await expect(runManageOutreachAlum(ctx, { action: "create", alumId: "zz", roleId: "s1" })).rejects.toBeInstanceOf(McpNotFoundError);
      userFind.mockResolvedValueOnce({ id: "m1", membershipStatus: "Active" });
      await expect(runManageOutreachAlum(ctx, { action: "create", alumId: "m1", roleId: "s1" })).rejects.toThrow(/not an alum/);
      expect(addAlumsToRole).not.toHaveBeenCalled();
    });

    it("rejects an owner who does not exist", async () => {
      userFind.mockResolvedValueOnce({ id: "a1", membershipStatus: "Alumni" }).mockResolvedValueOnce(null);
      await expect(runManageOutreachAlum(ctx, { action: "create", alumId: "a1", roleId: "s1", ownerId: "nope" })).rejects.toBeInstanceOf(McpNotFoundError);
      expect(addAlumsToRole).not.toHaveBeenCalled();
    });

    it("reports an alum who already has an open card for the role", async () => {
      vi.mocked(addAlumsToRole).mockResolvedValue({ created: 0, skipped: 1, failed: 0, taskIds: [] });
      await expect(runManageOutreachAlum(ctx, { action: "create", alumId: "a1", roleId: "s1" })).rejects.toThrow(/already has an open card/);
    });

    it("reports a failed create", async () => {
      vi.mocked(addAlumsToRole).mockResolvedValue({ created: 0, skipped: 0, failed: 1, taskIds: [] });
      await expect(runManageOutreachAlum(ctx, { action: "create", alumId: "a1", roleId: "s1" })).rejects.toThrow(/could not be created/);
    });
  });

  describe("set_status", () => {
    it.each([
      ["not_asked", "Todo"],
      ["asked", "InProgress"],
      ["replied", "InReview"],
      ["confirmed", "Done"],
      ["declined", "Cancelled"],
    ])("moves to %s as %s", async (status, task) => {
      await runManageOutreachAlum(ctx, { action: "set_status", cardId: "t1", status });
      expect(moveTask).toHaveBeenCalledWith({ taskId: "t1", actorId: "u1", status: task, request });
    });

    it("returns the outreach labels and any auto-assignment", async () => {
      const out = await runManageOutreachAlum(ctx, { action: "set_status", cardId: "t1", status: "asked" });
      expect(out).toEqual({ ok: true, cardId: "t1", status: "Asked", previousStatus: "Not asked", autoAssignedUserId: "u1" });
    });

    it("rejects backlog and other unknown statuses without moving", async () => {
      await expect(runManageOutreachAlum(ctx, { action: "set_status", cardId: "t1", status: "backlog" })).rejects.toBeInstanceOf(McpInvalidError);
      await expect(runManageOutreachAlum(ctx, { action: "set_status", cardId: "t1", status: "Done" })).rejects.toBeInstanceOf(McpInvalidError);
      expect(moveTask).not.toHaveBeenCalled();
    });
  });

  describe("set_owner", () => {
    it("replaces the owner", async () => {
      userFind.mockResolvedValue({ id: "u2" });
      const out = await runManageOutreachAlum(ctx, { action: "set_owner", cardId: "t1", ownerId: "u2" });
      expect(updateTask).toHaveBeenCalledWith({ taskId: "t1", actorId: "u1", patch: { assigneeUserIds: ["u2"] }, request });
      expect(out).toEqual({ ok: true, cardId: "t1", ownerId: "u2" });
    });

    it("clears the owner with null", async () => {
      await runManageOutreachAlum(ctx, { action: "set_owner", cardId: "t1", ownerId: null });
      expect(vi.mocked(updateTask).mock.calls[0]![0].patch).toEqual({ assigneeUserIds: [] });
    });

    it("rejects an owner who is not on the Core team as invalid input", async () => {
      userFind.mockResolvedValue({ id: "u9" });
      vi.mocked(updateTask).mockRejectedValue(new TaskUpdateError("Assignees must be on the project team.", 400));
      const err = await runManageOutreachAlum(ctx, { action: "set_owner", cardId: "t1", ownerId: "u9" }).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(McpInvalidError);
      expect((err as Error).message).toBe("Assignees must be on the project team.");
    });

    it("rejects an owner who does not exist", async () => {
      userFind.mockResolvedValue(null);
      await expect(runManageOutreachAlum(ctx, { action: "set_owner", cardId: "t1", ownerId: "nope" })).rejects.toBeInstanceOf(McpNotFoundError);
      expect(updateTask).not.toHaveBeenCalled();
    });
  });

  describe("add_note", () => {
    it("writes the trimmed note as the caller", async () => {
      const out = await runManageOutreachAlum(ctx, { action: "add_note", cardId: "t1", body: "  Prefers mornings  " });
      expect(addTaskComment).toHaveBeenCalledWith({ taskId: "t1", authorId: "u1", body: "Prefers mornings" });
      expect(out).toEqual({ ok: true, cardId: "t1", noteId: "c1" });
    });

    it("rejects a blank note", async () => {
      await expect(runManageOutreachAlum(ctx, { action: "add_note", cardId: "t1", body: "   " })).rejects.toBeInstanceOf(McpInvalidError);
      expect(addTaskComment).not.toHaveBeenCalled();
    });
  });

  describe("cards that are not on the outreach board", () => {
    it.each([
      ["set_status", { status: "asked" }, moveTask],
      ["set_owner", { ownerId: "u2" }, updateTask],
      ["add_note", { body: "hi" }, addTaskComment],
    ])("%s refuses a card on another board", async (action, extra, fn) => {
      taskFind.mockResolvedValue({ id: "t1", alumId: null, project: { kind: "Standard" } });
      await expect(runManageOutreachAlum(ctx, { action, cardId: "t1", ...extra })).rejects.toThrow(/not an alumni outreach card/);
      expect(fn).not.toHaveBeenCalled();
    });

    it("refuses an outreach-board task with no alum", async () => {
      taskFind.mockResolvedValue({ id: "t1", alumId: null, project: { kind: "AlumniOutreach" } });
      await expect(runManageOutreachAlum(ctx, { action: "add_note", cardId: "t1", body: "hi" })).rejects.toBeInstanceOf(McpInvalidError);
    });

    it("reports a missing card", async () => {
      taskFind.mockResolvedValue(null);
      await expect(runManageOutreachAlum(ctx, { action: "add_note", cardId: "t1", body: "hi" })).rejects.toBeInstanceOf(McpNotFoundError);
    });
  });
});
