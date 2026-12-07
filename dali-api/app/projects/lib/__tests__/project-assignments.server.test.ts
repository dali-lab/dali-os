import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import {
  changeProjectAssignmentLevels,
  removeProjectAssignments,
  upsertProjectAssignment,
} from "../project-assignments.server";

const db = prisma as any;
const actor = { kind: "member", userId: "u1" };
const key = { userId: "m1", projectId: "p1", termId: "t1", domainId: "d1" };
const row = { id: "a1", ...key, level: "P1" };

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(db));
  db.projectAssignment = {
    findUnique: vi.fn().mockResolvedValue(null),
    findMany: vi.fn().mockResolvedValue([row]),
    create: vi.fn().mockResolvedValue({ id: "a1" }),
    update: vi.fn().mockResolvedValue({}),
    updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
  };
});

describe("upsertProjectAssignment", () => {
  it("creates a missing row and emits project.assignment.created", async () => {
    expect(await upsertProjectAssignment(db, { ...key, level: "P2", actorId: "u1" })).toBe("created");
    expect(db.projectAssignment.create).toHaveBeenCalledWith({ data: { ...key, level: "P2" }, select: { id: true } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "project.assignment.created",
      entityId: "a1",
      actor,
      data: { ...key, level: "P2" },
      request: undefined,
    });
  });

  it("emits level_changed with the old level when an existing row differs", async () => {
    db.projectAssignment.findUnique.mockResolvedValue({ id: "a1", level: "P1" });
    expect(await upsertProjectAssignment(db, { ...key, level: "P3", actorId: "u1" })).toBe("level_changed");
    expect(db.projectAssignment.update).toHaveBeenCalledWith({ where: { id: "a1" }, data: { level: "P3" } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "project.assignment.level_changed",
      entityId: "a1",
      actor,
      data: { ...key, from: "P1", to: "P3" },
      request: undefined,
    });
  });

  it("writes and emits nothing when the row already has that level", async () => {
    db.projectAssignment.findUnique.mockResolvedValue({ id: "a1", level: "P2" });
    expect(await upsertProjectAssignment(db, { ...key, level: "P2", actorId: "u1" })).toBe("unchanged");
    expect(db.projectAssignment.create).not.toHaveBeenCalled();
    expect(db.projectAssignment.update).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("removeProjectAssignments", () => {
  it("deletes by id and emits one removed event per row", async () => {
    const request = new Request("http://localhost/x");
    expect(await removeProjectAssignments({ projectId: "p1" }, { actorId: "u1", request })).toBe(1);
    expect(db.projectAssignment.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ["a1"] } } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "project.assignment.removed",
      entityId: "a1",
      actor,
      data: { ...key, level: "P1" },
      request,
    });
  });

  it("does nothing when no row matches", async () => {
    db.projectAssignment.findMany.mockResolvedValue([]);
    expect(await removeProjectAssignments({ projectId: "p1" }, { actorId: "u1" })).toBe(0);
    expect(db.$transaction).toHaveBeenCalled();
    expect(db.projectAssignment.deleteMany).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("uses a passed tx and emits nothing when the delete throws", async () => {
    const tx = {
      projectAssignment: {
        findMany: vi.fn().mockResolvedValue([row]),
        deleteMany: vi.fn().mockRejectedValue(new Error("boom")),
      },
    } as any;
    await expect(removeProjectAssignments({ projectId: "p1" }, { actorId: "u1" }, tx)).rejects.toThrow("boom");
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("changeProjectAssignmentLevels", () => {
  it("only touches rows not already at the level and emits level_changed for each", async () => {
    expect(await changeProjectAssignmentLevels({ userId: "m1" }, "P3", { actorId: "u1" })).toBe(1);
    expect(db.projectAssignment.findMany.mock.calls[0][0].where).toEqual({
      AND: [{ userId: "m1" }, { level: { not: "P3" } }],
    });
    expect(db.projectAssignment.updateMany).toHaveBeenCalledWith({ where: { id: { in: ["a1"] } }, data: { level: "P3" } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "project.assignment.level_changed",
      entityId: "a1",
      actor,
      data: { ...key, from: "P1", to: "P3" },
      request: undefined,
    });
  });

  it("emits nothing when every row is already at the level", async () => {
    db.projectAssignment.findMany.mockResolvedValue([]);
    expect(await changeProjectAssignmentLevels({ userId: "m1" }, "P3", { actorId: "u1" })).toBe(0);
    expect(db.projectAssignment.updateMany).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });
});
