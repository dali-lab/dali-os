import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/auth", () => ({ requireProjectEditAccess: vi.fn() }));
vi.mock("~/lib/db.server");
vi.mock("~/lib/cors", () => ({
  withCors: (_req: Request, res: Response) => res,
  handlePreflight: () => null,
}));
vi.mock("~/projects/lib/task-status.server", async (orig) => ({
  ...(await orig<typeof import("~/projects/lib/task-status.server")>()),
  moveTask: vi.fn(),
}));
vi.mock("~/projects/lib/task-update.server", async (orig) => ({
  ...(await orig<typeof import("~/projects/lib/task-update.server")>()),
  updateTask: vi.fn(),
}));
vi.mock("~/projects/lib/task-sprint.server", async (orig) => ({
  ...(await orig<typeof import("~/projects/lib/task-sprint.server")>()),
  loadBoardSprintContext: vi.fn(),
}));

import { requireProjectEditAccess } from "~/lib/auth";
import { prisma } from "~/lib/db.server";
import { moveTask, TaskMoveError } from "~/projects/lib/task-status.server";
import { updateTask, TaskUpdateError } from "~/projects/lib/task-update.server";
import { loadBoardSprintContext } from "~/projects/lib/task-sprint.server";
import { action } from "~/projects/routes/api.projects.$id.tasks.bulk";

const db = prisma as unknown as {
  task: { findMany: ReturnType<typeof vi.fn> };
  user: { findUnique: ReturnType<typeof vi.fn> };
  userStory: { findUnique: ReturnType<typeof vi.fn> };
};

const SPRINT_A = Date.UTC(2026, 10, 2);
const SPRINT_B = Date.UTC(2026, 10, 9);

function post(body: unknown, method = "POST") {
  const request = new Request("http://localhost/api/projects/p1/tasks/bulk", {
    method,
    body: method === "POST" ? JSON.stringify(body) : undefined,
  });
  return action({ request, params: { id: "p1" } } as never) as Promise<Response>;
}

function setTasks(rows: { id: string; projectId: string; sprintStartsOn: Date | null }[]) {
  db.task.findMany = vi.fn(async ({ where }: { where: { id: { in: string[] } } }) =>
    rows.filter((r) => where.id.in.includes(r.id)),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireProjectEditAccess).mockResolvedValue({ ok: true, auth: { user: { sub: "actor" } } } as never);
  setTasks([
    { id: "t1", projectId: "p1", sprintStartsOn: new Date(SPRINT_A) },
    { id: "t2", projectId: "p1", sprintStartsOn: new Date(SPRINT_B) },
  ]);
  db.user.findUnique = vi.fn().mockResolvedValue({ id: "u1" });
  db.userStory.findUnique = vi.fn().mockResolvedValue({ epic: { projectId: "p1" } });
  vi.mocked(moveTask).mockResolvedValue({} as never);
  vi.mocked(updateTask).mockResolvedValue({ noop: false });
  vi.mocked(loadBoardSprintContext).mockResolvedValue({
    terms: [
      {
        runs: true,
        sprints: [
          { number: 1, startsOn: SPRINT_A, endsOn: SPRINT_A + 6 * 86400000, dueDefault: SPRINT_A + 6 * 86400000 },
          { number: 2, startsOn: SPRINT_B, endsOn: SPRINT_B + 6 * 86400000, dueDefault: SPRINT_B + 5 * 86400000 },
        ],
      },
    ],
  } as never);
});

describe("POST /api/projects/:id/tasks/bulk access and validation", () => {
  it("returns the gate response without touching tasks when access is denied", async () => {
    vi.mocked(requireProjectEditAccess).mockResolvedValue({ ok: false, response: new Response("no", { status: 403 }) });
    expect((await post({ taskIds: ["t1"], op: "backlog" })).status).toBe(403);
    expect(db.task.findMany).not.toHaveBeenCalled();
  });

  it("rejects non-POST methods", async () => {
    expect((await post({}, "GET")).status).toBe(405);
  });

  it.each([
    [{ taskIds: [], op: "backlog" }, "empty list"],
    [{ taskIds: "t1", op: "backlog" }, "non-array"],
    [{ taskIds: [1], op: "backlog" }, "non-string id"],
    [{ taskIds: ["t1"], op: "nope" }, "unknown op"],
    [{ taskIds: ["t1"], op: "status", value: "Doing" }, "bad status"],
    [{ taskIds: ["t1"], op: "sprint", value: "not a date" }, "bad sprint"],
    [{ taskIds: ["t1"], op: "deadline", value: { mode: "x" } }, "bad deadline mode"],
    [{ taskIds: ["t1"], op: "deadline", value: { mode: "date", dueAt: "zzz" } }, "bad deadline date"],
    [{ taskIds: ["t1"], op: "owner", value: 5 }, "bad owner"],
    [{ taskIds: Array.from({ length: 201 }, (_, i) => `t${i}`), op: "backlog" }, "too many"],
  ])("returns 400 for %j (%s) and writes nothing", async (body, _label) => {
    expect((await post(body)).status).toBe(400);
    expect(moveTask).not.toHaveBeenCalled();
    expect(updateTask).not.toHaveBeenCalled();
  });

  it("returns 400 for invalid JSON", async () => {
    const request = new Request("http://localhost/x", { method: "POST", body: "{" });
    const res = (await action({ request, params: { id: "p1" } } as never)) as Response;
    expect(res.status).toBe(400);
  });

  it("returns 404 when any task is missing", async () => {
    expect((await post({ taskIds: ["t1", "ghost"], op: "backlog" })).status).toBe(404);
    expect(moveTask).not.toHaveBeenCalled();
  });

  it("returns 400 when a task belongs to another project", async () => {
    setTasks([
      { id: "t1", projectId: "p1", sprintStartsOn: null },
      { id: "t2", projectId: "other", sprintStartsOn: null },
    ]);
    expect((await post({ taskIds: ["t1", "t2"], op: "backlog" })).status).toBe(400);
    expect(moveTask).not.toHaveBeenCalled();
  });

  it("rejects an unknown owner and a story from another project", async () => {
    db.user.findUnique.mockResolvedValue(null);
    expect((await post({ taskIds: ["t1"], op: "owner", value: "ghost" })).status).toBe(400);
    db.userStory.findUnique.mockResolvedValue({ epic: { projectId: "other" } });
    expect((await post({ taskIds: ["t1"], op: "story", value: "s9" })).status).toBe(400);
    expect(updateTask).not.toHaveBeenCalled();
  });

  it("de-duplicates task ids", async () => {
    setTasks([{ id: "t1", projectId: "p1", sprintStartsOn: null }]);
    await post({ taskIds: ["t1", "t1"], op: "backlog" });
    expect(moveTask).toHaveBeenCalledTimes(1);
  });
});

describe("POST /api/projects/:id/tasks/bulk operations", () => {
  it("status moves each task through moveTask as the actor", async () => {
    const res = await post({ taskIds: ["t1", "t2"], op: "status", value: "InReview" });
    expect(await res.json()).toMatchObject({ updated: 2, failed: 0 });
    expect(vi.mocked(moveTask).mock.calls.map((c) => c[0])).toMatchObject([
      { taskId: "t1", actorId: "actor", status: "InReview" },
      { taskId: "t2", actorId: "actor", status: "InReview" },
    ]);
  });

  it("backlog moves each task to Backlog", async () => {
    await post({ taskIds: ["t1", "t2"], op: "backlog" });
    expect(vi.mocked(moveTask).mock.calls.map((c) => c[0].status)).toEqual(["Backlog", "Backlog"]);
  });

  it("sprint sets and clears sprintStartsOn through updateTask", async () => {
    await post({ taskIds: ["t1"], op: "sprint", value: new Date(SPRINT_B).toISOString() });
    expect(vi.mocked(updateTask).mock.calls[0]![0].patch).toEqual({ sprintStartsOn: new Date(SPRINT_B) });
    await post({ taskIds: ["t1"], op: "sprint", value: null });
    expect(vi.mocked(updateTask).mock.calls[1]![0].patch).toEqual({ sprintStartsOn: null });
  });

  it("deadline date sets and clears dueAt", async () => {
    await post({ taskIds: ["t1"], op: "deadline", value: { mode: "date", dueAt: "2026-11-20T00:00:00.000Z" } });
    expect(vi.mocked(updateTask).mock.calls[0]![0].patch).toEqual({
      dueAt: new Date("2026-11-20T00:00:00.000Z"),
      dueAtDefault: false,
    });
    await post({ taskIds: ["t1"], op: "deadline", value: null });
    expect(vi.mocked(updateTask).mock.calls[1]![0].patch).toEqual({ dueAt: null, dueAtDefault: false });
  });

  it("deadline date flags a date equal to the task's own sprint default", async () => {
    await post({
      taskIds: ["t1", "t2"],
      op: "deadline",
      value: { mode: "date", dueAt: new Date(SPRINT_A + 6 * 86400000).toISOString() },
    });
    const flags = vi.mocked(updateTask).mock.calls.map((c) => c[0].patch.dueAtDefault);
    expect(flags).toEqual([true, false]);
  });

  it("End of their sprint gives each task its own sprint default", async () => {
    await post({ taskIds: ["t1", "t2"], op: "deadline", value: { mode: "sprintEnd" } });
    const patches = vi.mocked(updateTask).mock.calls.map((c) => c[0].patch.dueAt);
    expect(patches).toEqual([new Date(SPRINT_A + 6 * 86400000), new Date(SPRINT_B + 5 * 86400000)]);
    expect(vi.mocked(updateTask).mock.calls.map((c) => c[0].patch.dueAtDefault)).toEqual([true, true]);
  });

  it("End of their sprint fails only the tasks without a sprint", async () => {
    setTasks([
      { id: "t1", projectId: "p1", sprintStartsOn: null },
      { id: "t2", projectId: "p1", sprintStartsOn: new Date(SPRINT_B) },
    ]);
    const body = await (await post({ taskIds: ["t1", "t2"], op: "deadline", value: { mode: "sprintEnd" } })).json();
    expect(body).toMatchObject({ updated: 1, failed: 1 });
    expect(body.results[0]).toMatchObject({ taskId: "t1", ok: false });
    expect(updateTask).toHaveBeenCalledTimes(1);
  });

  it("owner replaces assignees, or clears them", async () => {
    await post({ taskIds: ["t1"], op: "owner", value: "u1" });
    await post({ taskIds: ["t1"], op: "owner", value: null });
    expect(vi.mocked(updateTask).mock.calls.map((c) => c[0].patch)).toEqual([
      { assigneeUserIds: ["u1"] },
      { assigneeUserIds: [] },
    ]);
  });

  it("reports an owner off the project team on each task it could not assign", async () => {
    vi.mocked(updateTask).mockRejectedValue(new TaskUpdateError("Assignees must be on the project team.", 400));
    const body = await (await post({ taskIds: ["t1"], op: "owner", value: "u1" })).json();
    expect(body).toEqual({
      updated: 0,
      failed: 1,
      results: [{ taskId: "t1", ok: false, error: "Assignees must be on the project team." }],
    });
  });

  it("story sets and clears storyId", async () => {
    await post({ taskIds: ["t1"], op: "story", value: "s1" });
    await post({ taskIds: ["t1"], op: "story", value: null });
    expect(vi.mocked(updateTask).mock.calls.map((c) => c[0].patch)).toEqual([{ storyId: "s1" }, { storyId: null }]);
  });

  it("reports per-task failures without undoing the rest", async () => {
    vi.mocked(updateTask)
      .mockRejectedValueOnce(new TaskUpdateError("Story is not part of this project", 400))
      .mockResolvedValueOnce({ noop: false });
    const body = await (await post({ taskIds: ["t1", "t2"], op: "story", value: "s1" })).json();
    expect(body).toEqual({
      updated: 1,
      failed: 1,
      results: [
        { taskId: "t1", ok: false, error: "Story is not part of this project" },
        { taskId: "t2", ok: true },
      ],
    });
  });

  it("maps move errors and unexpected errors to per-task results", async () => {
    vi.mocked(moveTask).mockRejectedValueOnce(new TaskMoveError("Task not found", 404)).mockRejectedValueOnce(new Error("boom"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const body = await (await post({ taskIds: ["t1", "t2"], op: "status", value: "Done" })).json();
    expect(body.results).toEqual([
      { taskId: "t1", ok: false, error: "Task not found" },
      { taskId: "t2", ok: false, error: "Update failed" },
    ]);
  });
});
