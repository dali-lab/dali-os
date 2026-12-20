import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../project-team.server", async (orig) => ({
  ...(await orig<typeof import("../project-team.server")>()),
  offTeamUserIds: vi.fn(),
}));

import { prisma } from "~/lib/db.server";
import { emit, SYSTEM } from "~/lib/events/emit.server";
import { applyTaskAssignees, changeTaskAssignees } from "../task-assignees.server";
import { OffTeamAssigneeError, offTeamUserIds } from "../project-team.server";

const db = prisma as unknown as {
  $transaction: ReturnType<typeof vi.fn>;
  taskAssignee: Record<"findMany" | "deleteMany" | "createMany", ReturnType<typeof vi.fn>>;
};
const base = { taskId: "t1", projectId: "p1", actor: SYSTEM };
const tx = () => db as never;

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction = vi.fn((fn: (t: unknown) => unknown) => fn(db));
  db.taskAssignee.findMany.mockResolvedValue([{ userId: "a" }, { userId: "b" }]);
  vi.mocked(offTeamUserIds).mockImplementation(async (_p, ids) => ids.filter((id) => id.startsWith("off")));
});

describe("applyTaskAssignees", () => {
  it("replaces the set, writing and emitting only the difference", async () => {
    const out = await applyTaskAssignees(tx(), { ...base, set: ["b", "c"] });
    expect(out).toEqual({ added: ["c"], removed: ["a"] });
    expect(db.taskAssignee.deleteMany).toHaveBeenCalledWith({ where: { taskId: "t1", userId: { in: ["a"] } } });
    expect(db.taskAssignee.createMany).toHaveBeenCalledWith({
      data: [{ taskId: "t1", userId: "c" }],
      skipDuplicates: true,
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "task.assignees.changed",
      entityId: "t1",
      actor: SYSTEM,
      data: { projectId: "p1", added: ["c"], removed: ["a"] },
      request: undefined,
    });
  });

  it("adds without touching existing assignees and ignores one already there", async () => {
    expect(await applyTaskAssignees(tx(), { ...base, add: ["a", "c"] })).toEqual({ added: ["c"], removed: [] });
    expect(db.taskAssignee.deleteMany).not.toHaveBeenCalled();
  });

  it("removes one assignee", async () => {
    expect(await applyTaskAssignees(tx(), { ...base, remove: ["a"] })).toEqual({ added: [], removed: ["a"] });
    expect(db.taskAssignee.createMany).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledOnce();
  });

  it("writes and emits nothing when the set is unchanged", async () => {
    await applyTaskAssignees(tx(), { ...base, set: ["b", "a"] });
    expect(db.taskAssignee.deleteMany).not.toHaveBeenCalled();
    expect(db.taskAssignee.createMany).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("skips the read when the prior set is given", async () => {
    await applyTaskAssignees(tx(), { ...base, add: ["x"], prior: [] });
    expect(db.taskAssignee.findMany).not.toHaveBeenCalled();
  });
});

describe("applyTaskAssignees team check", () => {
  it("checks only the newly added people against the project team", async () => {
    const request = new Request("http://x");
    await applyTaskAssignees(tx(), { ...base, request, set: ["a", "c"] });
    expect(offTeamUserIds).toHaveBeenCalledExactlyOnceWith("p1", ["c"], { request });
  });

  it("rejects an added off-team person and writes nothing", async () => {
    await expect(applyTaskAssignees(tx(), { ...base, set: ["b", "off1"] })).rejects.toBeInstanceOf(OffTeamAssigneeError);
    await expect(applyTaskAssignees(tx(), { ...base, add: ["off1"] })).rejects.toThrow(
      "Assignees must be on the project team.",
    );
    expect(db.taskAssignee.deleteMany).not.toHaveBeenCalled();
    expect(db.taskAssignee.createMany).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("keeps an assignee who has since left the team and always allows removal", async () => {
    db.taskAssignee.findMany.mockResolvedValue([{ userId: "off-old" }, { userId: "b" }]);
    expect(await applyTaskAssignees(tx(), { ...base, set: ["off-old", "c"] })).toEqual({ added: ["c"], removed: ["b"] });
    expect(await applyTaskAssignees(tx(), { ...base, remove: ["off-old"] })).toEqual({ added: [], removed: ["off-old"] });
  });

  it("drops off-team people and keeps the rest when told to skip", async () => {
    const out = await applyTaskAssignees(tx(), { ...base, add: ["off1", "c"], offTeam: "skip" });
    expect(out).toEqual({ added: ["c"], removed: [] });
    expect(db.taskAssignee.createMany).toHaveBeenCalledWith({ data: [{ taskId: "t1", userId: "c" }], skipDuplicates: true });
    vi.clearAllMocks();
    expect(await applyTaskAssignees(tx(), { ...base, add: ["off1"], offTeam: "skip" })).toEqual({ added: [], removed: [] });
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("changeTaskAssignees", () => {
  it("opens a transaction, or joins the caller's", async () => {
    await changeTaskAssignees({ ...base, add: ["c"] });
    expect(db.$transaction).toHaveBeenCalledOnce();
    db.$transaction.mockClear();
    await changeTaskAssignees({ ...base, add: ["d"] }, tx());
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("emits nothing when the write throws", async () => {
    db.taskAssignee.createMany.mockRejectedValueOnce(new Error("db down"));
    await expect(changeTaskAssignees({ ...base, add: ["c"] })).rejects.toThrow("db down");
    expect(emit).not.toHaveBeenCalled();
  });
});
