import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  project: { findFirst: vi.fn(), create: vi.fn() },
  task: { findMany: vi.fn() },
  taskView: { findMany: vi.fn() },
}));
vi.mock("~/lib/db.server", () => ({ prisma: db }));
vi.mock("~/lib/photo", () => ({ resolvePhotoUrl: async (v: string | null) => (v ? `signed:${v}` : null) }));
const team = vi.hoisted(() => ({ resolve: vi.fn(), people: vi.fn() }));
vi.mock("~/projects/lib/project-team.server", () => ({ resolveProjectTeam: team.resolve, teamPeople: team.people }));

import { loadCoreTaskboard } from "~/core/lib/taskboard.server";

const CORE = { id: "core1", name: "Core" };

beforeEach(() => {
  vi.resetAllMocks();
  team.resolve.mockResolvedValue({ kind: "CoreBoard", memberIds: new Set(["u1", "admin1"]), source: "core" });
  team.people.mockImplementation(async (ids: Iterable<string>) =>
    [
      { id: "u1", name: "Ada Lovelace", image: "signed:ada" },
      { id: "admin1", name: "Grace Hopper", image: null },
    ].filter((p) => [...ids].includes(p.id)),
  );
});

describe("loadCoreTaskboard", () => {
  const row = (over: Record<string, unknown> = {}) => ({
    id: "t1",
    title: "Plan retreat",
    description: null,
    status: "Todo",
    priority: "Normal",
    position: 0,
    dueAt: null,
    startsAt: null,
    epicId: null,
    storyId: null,
    checklist: null,
    githubIssueNumber: null,
    githubIssueUrl: null,
    createdAt: new Date("2026-11-01T00:00:00Z"),
    activityAt: new Date("2026-11-03T00:00:00Z"),
    createdBy: { id: "u1", firstName: "Ada", lastName: "Lovelace" },
    domain: null,
    assignees: [{ user: { id: "u1", firstName: "Ada", lastName: "Lovelace" } }],
    files: [],
    _count: { comments: 2 },
    dependencies: [],
    ...over,
  });

  it("loads only the Core project's live tasks and maps them to cards", async () => {
    db.project.findFirst.mockResolvedValue(CORE);
    db.task.findMany.mockResolvedValue([row()]);
    db.taskView.findMany.mockResolvedValue([{ taskId: "t1", viewedAt: new Date("2026-11-02T00:00:00Z") }]);

    const out = await loadCoreTaskboard("u2", new Request("http://x/core"));

    expect(db.task.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { projectId: "core1", archivedAt: null } }),
    );
    expect(out.projectId).toBe("core1");
    expect(out.tasks[0]).toMatchObject({
      id: "t1",
      commentCount: 2,
      assignees: [{ id: "u1", name: "Ada Lovelace" }],
      hasUnread: true,
    });
    expect(out.options.epics).toEqual([]);
  });

  it("lists everyone the board accepts as an assignee, admins outside Core included", async () => {
    db.project.findFirst.mockResolvedValue(CORE);
    db.task.findMany.mockResolvedValue([]);
    const out = await loadCoreTaskboard("admin1", new Request("http://x/core"));
    expect(team.resolve).toHaveBeenCalledWith("core1", { request: expect.any(Request) });
    expect(out.options.members).toEqual([
      { id: "u1", name: "Ada Lovelace", photoUrl: "signed:ada", domainId: null },
      { id: "admin1", name: "Grace Hopper", photoUrl: null, domainId: null },
    ]);
    expect(out.options.owners.map((o) => o.id)).toEqual(["u1", "admin1"]);
    expect(out.options.domains).toEqual([]);
  });

  it("skips the views lookup on an empty board", async () => {
    db.project.findFirst.mockResolvedValue(CORE);
    db.task.findMany.mockResolvedValue([]);
    const out = await loadCoreTaskboard("u2", new Request("http://x/core"));
    expect(out.tasks).toEqual([]);
    expect(db.taskView.findMany).not.toHaveBeenCalled();
  });
});
