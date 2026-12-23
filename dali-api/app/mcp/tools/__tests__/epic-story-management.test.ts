import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/projects/lib/rollup-status.server", () => ({ loadProjectRollups: vi.fn() }));
vi.mock("~/projects/lib/project-team.server", async (orig) => ({
  OffTeamError: (await orig<typeof import("~/projects/lib/project-team.server")>()).OffTeamError,
  assertOwnerOnTeam: vi.fn(),
}));
vi.mock("~/lib/roles", async (orig) => {
  const real = await orig<typeof import("~/lib/roles")>();
  return { ...real, isCore: vi.fn(), isProjectMember: vi.fn() };
});

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { isCore, isProjectMember } from "~/lib/roles";
import { loadProjectRollups } from "~/projects/lib/rollup-status.server";
import { assertOwnerOnTeam, OffTeamError } from "~/projects/lib/project-team.server";
import { runUpdateEpic, UPDATE_EPIC_PROPERTIES } from "~/mcp/tools/update-epic";
import { runUpdateStory, UPDATE_STORY_PROPERTIES } from "~/mcp/tools/update-story";
import { runReorderStories } from "~/mcp/tools/reorder-stories";
import { runCreateStory } from "~/mcp/tools/create-story";
import { requireEditableEpic } from "~/mcp/tools/access";
import { MANAGE_EPIC_TOOL } from "~/mcp/tools/faceted/manage-epic";
import { MANAGE_STORY_TOOL } from "~/mcp/tools/faceted/manage-story";
import { keyAllowsTool, SERVICE_POLICY_TOOLS, toolAnnotations } from "~/mcp/tool-policy";
import type { McpCtx } from "~/mcp/registry";

const db = prisma as any;
const ctx = { user: { id: "u1" } } as unknown as McpCtx;

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(prisma));
  db.userStory.findMany ??= vi.fn();
  vi.mocked(loadProjectRollups).mockResolvedValue({ epics: new Map(), stories: new Map() });
  vi.mocked(assertOwnerOnTeam).mockResolvedValue(undefined);
  vi.mocked(isCore).mockResolvedValue(false);
  vi.mocked(isProjectMember).mockResolvedValue(true);
});

const epicRow = (over: Record<string, unknown> = {}) => ({
  id: "e1",
  projectId: "p1",
  startsAt: null,
  endsAt: null,
  archivedAt: null,
  ...over,
});
const storyRow = (over: Record<string, unknown> = {}) => ({
  id: "s1",
  archivedAt: null,
  epic: { projectId: "p1" },
  ...over,
});

describe("manage_epic update: owner, success metric, archive", () => {
  it("lists the new fields in the schema", () => {
    expect(UPDATE_EPIC_PROPERTIES).toHaveProperty("ownerId");
    expect(UPDATE_EPIC_PROPERTIES).toHaveProperty("successMetric");
    expect(UPDATE_EPIC_PROPERTIES.archived.type).toBe("boolean");
    expect(MANAGE_EPIC_TOOL.def.inputSchema.properties).toHaveProperty("archived");
  });

  it("sets an owner on the team and checks the team", async () => {
    db.epic.findUnique.mockResolvedValue(epicRow());
    await MANAGE_EPIC_TOOL.run(ctx, { action: "update", epicId: "e1", ownerId: "u2" });
    expect(assertOwnerOnTeam).toHaveBeenCalledWith("p1", "u2", { request: undefined, currentOwnerId: undefined });
    expect(db.epic.update).toHaveBeenCalledWith({ where: { id: "e1" }, data: { ownerId: "u2" } });
  });

  it("clears the owner with null or empty string without a team check", async () => {
    db.epic.findUnique.mockResolvedValue(epicRow({ ownerId: "u2" }));
    await runUpdateEpic("u1", { epicId: "e1", ownerId: null });
    expect(db.epic.update).toHaveBeenLastCalledWith({ where: { id: "e1" }, data: { ownerId: null } });
    await runUpdateEpic("u1", { epicId: "e1", ownerId: "" });
    expect(db.epic.update).toHaveBeenLastCalledWith({ where: { id: "e1" }, data: { ownerId: null } });
    expect(assertOwnerOnTeam).not.toHaveBeenCalled();
  });

  it("rejects an owner who is off the project team with a 400 and writes nothing", async () => {
    db.epic.findUnique.mockResolvedValue(epicRow());
    vi.mocked(assertOwnerOnTeam).mockRejectedValue(new OffTeamError("owner"));
    await expect(runUpdateEpic("u1", { epicId: "e1", ownerId: "outsider" })).rejects.toMatchObject({
      status: 400,
      message: "Owner must be on the project team.",
    });
    expect(db.epic.update).not.toHaveBeenCalled();
  });

  it("trims the success metric and clears it when blank or null", async () => {
    db.epic.findUnique.mockResolvedValue(epicRow());
    await runUpdateEpic("u1", { epicId: "e1", successMetric: "  80% weekly use  " });
    expect(db.epic.update).toHaveBeenLastCalledWith({ where: { id: "e1" }, data: { successMetric: "80% weekly use" } });
    await runUpdateEpic("u1", { epicId: "e1", successMetric: "  " });
    expect(db.epic.update).toHaveBeenLastCalledWith({ where: { id: "e1" }, data: { successMetric: null } });
    await runUpdateEpic("u1", { epicId: "e1", successMetric: null });
    expect(db.epic.update).toHaveBeenLastCalledWith({ where: { id: "e1" }, data: { successMetric: null } });
  });

  it("archives and restores, and does nothing when the state already matches", async () => {
    db.epic.findUnique.mockResolvedValue(epicRow());
    await runUpdateEpic("u1", { epicId: "e1", archived: true });
    expect(db.epic.update.mock.calls.at(-1)[0].data).toEqual({ archivedAt: expect.any(Date), archivedById: "u1" });
    expect(emit).toHaveBeenLastCalledWith(
      prisma,
      expect.objectContaining({ type: "epic.updated", data: { projectId: "p1", fields: ["archivedAt"] } }),
    );

    db.epic.findUnique.mockResolvedValue(epicRow({ archivedAt: new Date("2026-12-01") }));
    await runUpdateEpic("u1", { epicId: "e1", archived: false });
    expect(db.epic.update).toHaveBeenLastCalledWith({ where: { id: "e1" }, data: { archivedAt: null, archivedById: null } });

    db.epic.update.mockClear();
    const noop = await runUpdateEpic("u1", { epicId: "e1", archived: true });
    expect(noop).toMatchObject({ noop: true });
    expect(db.epic.update).not.toHaveBeenCalled();
  });

  it("refuses a caller without edit access", async () => {
    db.epic.findUnique.mockResolvedValue(epicRow());
    vi.mocked(isProjectMember).mockResolvedValue(false);
    db.project.findUnique.mockResolvedValue({ kind: "Standard" });
    await expect(runUpdateEpic("u1", { epicId: "e1", archived: true })).rejects.toMatchObject({ status: 403 });
    expect(db.epic.update).not.toHaveBeenCalled();
  });
});

describe("manage_story update: move, owner, archive", () => {
  it("lists the new fields in the schema", () => {
    expect(UPDATE_STORY_PROPERTIES).toHaveProperty("ownerId");
    expect(UPDATE_STORY_PROPERTIES.archived.type).toBe("boolean");
    const props = MANAGE_STORY_TOOL.def.inputSchema.properties as Record<string, { description?: string }>;
    expect(props.epicId.description).toMatch(/move the story/);
    expect(props).toHaveProperty("storyIds");
  });

  it("moves a story to another epic in the project and its tasks follow", async () => {
    db.userStory.findUnique.mockResolvedValueOnce(storyRow()).mockResolvedValueOnce({ epicId: "e1" });
    db.epic.findUnique.mockResolvedValue({ projectId: "p1", archivedAt: null });
    db.userStory.findFirst.mockResolvedValue({ position: 2 });
    await MANAGE_STORY_TOOL.run(ctx, { action: "update", storyId: "s1", epicId: "e2" });
    expect(db.userStory.update).toHaveBeenCalledWith({ where: { id: "s1" }, data: { epicId: "e2", position: 3 } });
    expect(db.task.updateMany).toHaveBeenCalledWith({ where: { storyId: "s1" }, data: { epicId: "e2" } });
  });

  it("rejects a move to an archived epic", async () => {
    db.userStory.findUnique.mockResolvedValueOnce(storyRow()).mockResolvedValueOnce({ epicId: "e1" });
    db.epic.findUnique.mockResolvedValue({ projectId: "p1", archivedAt: new Date() });
    await expect(runUpdateStory("u1", { storyId: "s1", epicId: "e2" })).rejects.toMatchObject({
      status: 400,
      message: "Choose an epic in this project that is not archived.",
    });
    expect(db.userStory.update).not.toHaveBeenCalled();
  });

  it("rejects a move to an epic in another project", async () => {
    db.userStory.findUnique.mockResolvedValueOnce(storyRow()).mockResolvedValueOnce({ epicId: "e1" });
    db.epic.findUnique.mockResolvedValue({ projectId: "p2", archivedAt: null });
    await expect(runUpdateStory("u1", { storyId: "s1", epicId: "e9" })).rejects.toMatchObject({ status: 400 });
    expect(db.task.updateMany).not.toHaveBeenCalled();
  });

  it("sets and clears an owner, and rejects one off the team", async () => {
    db.userStory.findUnique.mockResolvedValue(storyRow());
    await runUpdateStory("u1", { storyId: "s1", ownerId: "u2" });
    expect(assertOwnerOnTeam).toHaveBeenCalledWith("p1", "u2", { request: undefined, currentOwnerId: undefined });
    expect(db.userStory.update).toHaveBeenLastCalledWith({ where: { id: "s1" }, data: { ownerId: "u2" } });
    await runUpdateStory("u1", { storyId: "s1", ownerId: null });
    expect(db.userStory.update).toHaveBeenLastCalledWith({ where: { id: "s1" }, data: { ownerId: null } });

    db.userStory.update.mockClear();
    vi.mocked(assertOwnerOnTeam).mockRejectedValue(new OffTeamError("owner"));
    await expect(runUpdateStory("u1", { storyId: "s1", ownerId: "outsider" })).rejects.toMatchObject({
      status: 400,
      message: "Owner must be on the project team.",
    });
    expect(db.userStory.update).not.toHaveBeenCalled();
  });

  it("archives and restores, and does nothing when the state already matches", async () => {
    db.userStory.findUnique.mockResolvedValue(storyRow());
    await runUpdateStory("u1", { storyId: "s1", archived: true });
    expect(db.userStory.update.mock.calls.at(-1)[0].data).toEqual({ archivedAt: expect.any(Date), archivedById: "u1" });

    db.userStory.findUnique.mockResolvedValue(storyRow({ archivedAt: new Date("2026-12-01") }));
    await runUpdateStory("u1", { storyId: "s1", archived: false });
    expect(db.userStory.update).toHaveBeenLastCalledWith({ where: { id: "s1" }, data: { archivedAt: null, archivedById: null } });

    db.userStory.update.mockClear();
    expect(await runUpdateStory("u1", { storyId: "s1", archived: true })).toMatchObject({ noop: true });
    expect(db.userStory.update).not.toHaveBeenCalled();
  });

  it("refuses a caller without edit access", async () => {
    db.userStory.findUnique.mockResolvedValue(storyRow());
    vi.mocked(isProjectMember).mockResolvedValue(false);
    db.project.findUnique.mockResolvedValue({ kind: "Standard" });
    await expect(runUpdateStory("u1", { storyId: "s1", archived: true })).rejects.toMatchObject({ status: 403 });
    await expect(runUpdateStory("u1", { storyId: "s1", epicId: "e2" })).rejects.toMatchObject({ status: 403 });
    expect(db.userStory.update).not.toHaveBeenCalled();
  });
});

describe("manage_story reorder", () => {
  it("requires epicId and storyIds", async () => {
    await expect(MANAGE_STORY_TOOL.run(ctx, { action: "reorder", epicId: "e1" })).rejects.toMatchObject({
      name: "McpInvalidError",
    });
  });

  it("writes positions in the given order and emits story.reordered", async () => {
    db.epic.findUnique.mockResolvedValue({ projectId: "p1" });
    db.userStory.findMany.mockResolvedValue([{ id: "a" }, { id: "b" }]);
    const out = await MANAGE_STORY_TOOL.run(ctx, { action: "reorder", epicId: "e1", storyIds: ["b", "a"] });
    expect(out).toEqual({ ok: true, epicId: "e1", storyIds: ["b", "a"] });
    expect(db.userStory.findMany).toHaveBeenCalledWith({
      where: { epicId: "e1", archivedAt: null },
      select: { id: true },
    });
    expect(db.userStory.update).toHaveBeenNthCalledWith(1, { where: { id: "b" }, data: { position: 0 } });
    expect(db.userStory.update).toHaveBeenNthCalledWith(2, { where: { id: "a" }, data: { position: 1 } });
    expect(emit).toHaveBeenCalledWith(
      prisma,
      expect.objectContaining({ type: "story.reordered", entityId: "e1", data: { projectId: "p1", storyIds: ["b", "a"] } }),
    );
  });

  it.each([
    ["a missing story", ["a"]],
    ["an extra story", ["a", "b", "c"]],
    ["a repeated story", ["a", "a"]],
  ])("rejects ids with %s", async (_label, storyIds) => {
    db.epic.findUnique.mockResolvedValue({ projectId: "p1" });
    db.userStory.findMany.mockResolvedValue([{ id: "a" }, { id: "b" }]);
    await expect(runReorderStories("u1", { epicId: "e1", storyIds })).rejects.toMatchObject({
      name: "McpInvalidError",
      status: 400,
      message: "ids must match the epic's current stories",
    });
    expect(db.userStory.update).not.toHaveBeenCalled();
  });

  it("404s on a missing epic", async () => {
    db.epic.findUnique.mockResolvedValue(null);
    await expect(runReorderStories("u1", { epicId: "nope", storyIds: [] })).rejects.toMatchObject({ status: 404 });
  });

  it("refuses a caller without edit access", async () => {
    db.epic.findUnique.mockResolvedValue({ projectId: "p1" });
    vi.mocked(isProjectMember).mockResolvedValue(false);
    db.project.findUnique.mockResolvedValue({ kind: "Standard" });
    await expect(runReorderStories("u1", { epicId: "e1", storyIds: ["a"] })).rejects.toMatchObject({ status: 403 });
    expect(db.userStory.findMany).not.toHaveBeenCalled();
    expect(db.userStory.update).not.toHaveBeenCalled();
  });
});

describe("manage_story create under an archived epic", () => {
  it("400s and writes nothing", async () => {
    db.epic.findUnique.mockResolvedValue({ id: "e1", projectId: "p1", archivedAt: new Date() });
    db.userStory.findFirst.mockResolvedValue(null);
    await expect(runCreateStory("u1", { epicId: "e1", title: "New" })).rejects.toMatchObject({
      status: 400,
      message: "Epic is archived",
    });
    expect(db.userStory.create).not.toHaveBeenCalled();
  });
});

describe("manage_story update dependencies", () => {
  it("400s a dependency on a story in another epic", async () => {
    db.userStory.findUnique.mockResolvedValueOnce(storyRow()).mockResolvedValueOnce({ epicId: "e1" });
    db.userStory.count.mockResolvedValue(0);
    await expect(runUpdateStory("u1", { storyId: "s1", dependsOn: ["elsewhere"] })).rejects.toMatchObject({
      status: 400,
      message: "Invalid dependency target",
    });
    expect(db.userStory.count).toHaveBeenCalledWith({ where: { id: { in: ["elsewhere"] }, epicId: "e1" } });
  });
});

describe("requireEditableEpic", () => {
  it("returns the epic for an editor", async () => {
    db.epic.findUnique.mockResolvedValue({ id: "e1", projectId: "p1" });
    expect(await requireEditableEpic("u1", "e1")).toEqual({ id: "e1", projectId: "p1" });
  });

  it("404s a missing epic and 403s a caller who cannot edit the project", async () => {
    db.epic.findUnique.mockResolvedValue(null);
    await expect(requireEditableEpic("u1", "nope")).rejects.toMatchObject({ name: "McpNotFoundError" });
    db.epic.findUnique.mockResolvedValue({ id: "e1", projectId: "p1" });
    vi.mocked(isProjectMember).mockResolvedValue(false);
    db.project.findUnique.mockResolvedValue({ kind: "Standard" });
    await expect(requireEditableEpic("u1", "e1")).rejects.toMatchObject({ name: "McpForbiddenError" });
  });
});

describe("policy", () => {
  it("lets project service accounts archive, move and reorder stories through manage_story, not manage_epic", () => {
    expect(SERVICE_POLICY_TOOLS.project.has("manage_story")).toBe(true);
    expect(keyAllowsTool("manage_story", "project")).toBe(true);
    expect(keyAllowsTool("manage_story", "member_read")).toBe(false);
    expect(keyAllowsTool("manage_epic", "project")).toBe(false);
  });

  it("needs mcp:write and stays destructive because both tools can delete", () => {
    for (const tool of [MANAGE_EPIC_TOOL, MANAGE_STORY_TOOL]) {
      expect(tool.def.requiredScope).toBe("mcp:write");
      expect(toolAnnotations(tool.def)).toEqual({ readOnlyHint: false, destructiveHint: true, openWorldHint: false });
    }
  });
});
