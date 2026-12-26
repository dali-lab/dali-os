import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  getUserRoles: vi.fn(),
  attentionSettings: vi.fn(),
  taskFindUnique: vi.fn(),
  taskFindMany: vi.fn(),
  canEditProject: vi.fn(),
  acknowledge: vi.fn(),
}));

vi.mock("~/lib/roles", () => ({ getUserRoles: m.getUserRoles }));
vi.mock("~/projects/lib/attention-settings.server", () => ({ attentionSettings: m.attentionSettings }));
vi.mock("~/lib/db.server", () => ({ prisma: { task: { findUnique: m.taskFindUnique, findMany: m.taskFindMany } } }));
vi.mock("../access", () => ({ canEditProject: m.canEditProject }));
vi.mock("~/projects/lib/task-attention.server", () => {
  class TaskAttentionError extends Error {}
  return { acknowledgeAttention: m.acknowledge, TaskAttentionError };
});

import { attentionWhere, taskReasons } from "../_attention";
import { runAcknowledgeAttention } from "../acknowledge-attention";
import { runListMyTasks } from "../list-my-tasks";
import { TaskAttentionError } from "~/projects/lib/task-attention.server";
import { McpForbiddenError, McpInvalidError, McpNotFoundError } from "../../errors";

const DAY = 86_400_000;
const NOW = new Date("2026-11-23T15:00:00Z");
const SETTINGS = { inProgressQuietDays: 10, inReviewQuietDays: 5, carrySprints: 3 };

beforeEach(() => {
  vi.clearAllMocks();
  m.getUserRoles.mockResolvedValue({});
  m.attentionSettings.mockResolvedValue(SETTINGS);
});

describe("taskReasons", () => {
  const row = {
    status: "InProgress",
    activityAt: new Date(NOW.getTime() - 11 * DAY),
    attentionAckAt: null,
    carryCount: 0,
    sprintStartsOn: null,
    assignees: [{ userId: "u1" }],
  };

  it("lists the reasons with settings", () => {
    expect(taskReasons(row, SETTINGS, NOW, null)).toEqual(["quiet-in-progress"]);
    expect(taskReasons({ ...row, carryCount: null, attentionAckAt: NOW }, SETTINGS, NOW, null)).toEqual([]);
  });
});

describe("attentionWhere", () => {
  it("builds one clause per reason and drops the sprint clause without a current sprint", () => {
    const withSprint = attentionWhere(SETTINGS, NOW, Date.UTC(2026, 10, 23)).OR as unknown[];
    const without = attentionWhere(SETTINGS, NOW, null).OR as unknown[];
    expect(withSprint).toHaveLength(4);
    expect(without).toHaveLength(3);
    expect(without[0]).toMatchObject({
      status: "InProgress",
      activityAt: { lte: new Date(NOW.getTime() - 10 * DAY) },
    });
    expect(without[1]).toMatchObject({ status: "InReview", activityAt: { lte: new Date(NOW.getTime() - 5 * DAY) } });
    expect(without[2]).toMatchObject({ carryCount: { gte: 3 } });
    expect(withSprint[3]).toMatchObject({ assignees: { none: {} } });
  });
});

describe("acknowledge_attention", () => {
  beforeEach(() => {
    m.taskFindUnique.mockResolvedValue({ projectId: "p1", assignees: [{ userId: "u2" }] });
    m.canEditProject.mockResolvedValue(false);
    m.acknowledge.mockResolvedValue(NOW);
  });

  it("404s an unknown task", async () => {
    m.taskFindUnique.mockResolvedValue(null);
    await expect(runAcknowledgeAttention("u2", { taskId: "t1" })).rejects.toBeInstanceOf(McpNotFoundError);
  });

  it("refuses someone who is neither an assignee nor a project editor", async () => {
    await expect(runAcknowledgeAttention("u9", { taskId: "t1" })).rejects.toBeInstanceOf(McpForbiddenError);
    expect(m.acknowledge).not.toHaveBeenCalled();
  });

  it("lets an assignee through", async () => {
    await expect(runAcknowledgeAttention("u2", { taskId: "t1" })).resolves.toEqual({
      ok: true,
      taskId: "t1",
      attentionAckAt: NOW.toISOString(),
    });
  });

  it("lets a project editor through", async () => {
    m.canEditProject.mockResolvedValue(true);
    await expect(runAcknowledgeAttention("u9", { taskId: "t1" })).resolves.toMatchObject({ ok: true });
  });

  it("maps a closed task to an invalid request", async () => {
    m.acknowledge.mockRejectedValue(new TaskAttentionError("Only open tasks can be marked as still on it", 400));
    await expect(runAcknowledgeAttention("u2", { taskId: "t1" })).rejects.toBeInstanceOf(McpInvalidError);
  });
});

describe("list_my_tasks attention", () => {
  const task = (over: Record<string, unknown> = {}) => ({
    id: "t1",
    title: "Stuck",
    status: "InProgress",
    priority: "Normal",
    dueAt: null,
    sprintStartsOn: null,
    carryCount: 0,
    completedAt: null,
    dueAtDefault: false,
    offeringId: null,
    createdAt: NOW,
    projectId: "p1",
    project: { name: "P" },
    epicId: null,
    epic: null,
    domain: null,
    assignees: [{ userId: "u1" }],
    activityAt: new Date(NOW.getTime() - 12 * DAY),
    attentionAckAt: null,
    dependencies: [],
    ...over,
  });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
  });
  afterEach(() => vi.useRealTimers());

  it("adds attention to each task", async () => {
    m.taskFindMany.mockResolvedValue([task(), task({ id: "t2", activityAt: NOW })]);
    const out = await runListMyTasks("u1", {});
    expect(out.tasks.map((t) => (t as { attention?: string[] }).attention)).toEqual([["quiet-in-progress"], []]);
  });

  it("filters in the query with attention true", async () => {
    m.taskFindMany.mockResolvedValue([]);
    await runListMyTasks("u1", { attention: true });
    expect(m.taskFindMany.mock.calls[0]![0].where.OR).toHaveLength(3);
  });
});
