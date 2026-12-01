import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/roles", () => ({ isCore: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { isCore } from "~/lib/roles";
import { boardTaskReadFilter, canReadBoardProject, canReadBoardTask } from "../board-access.server";

const db = prisma as unknown as {
  project: { findUnique: ReturnType<typeof vi.fn> };
  task: { findUnique: ReturnType<typeof vi.fn> };
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(isCore).mockResolvedValue(false);
  db.task.findUnique.mockResolvedValue({ projectId: "p1" });
});

describe("canReadBoardProject", () => {
  it("lets any member read a standard project", async () => {
    db.project.findUnique.mockResolvedValue({ kind: "Standard" });
    expect(await canReadBoardProject("u1", "p1")).toBe(true);
    expect(isCore).not.toHaveBeenCalled();
  });

  it("hides the Core board from non-Core members and shows it to Core", async () => {
    db.project.findUnique.mockResolvedValue({ kind: "CoreBoard" });
    expect(await canReadBoardProject("u1", "p1")).toBe(false);
    vi.mocked(isCore).mockResolvedValue(true);
    expect(await canReadBoardProject("u1", "p1")).toBe(true);
  });

  it("treats a missing project as unreadable", async () => {
    db.project.findUnique.mockResolvedValue(null);
    expect(await canReadBoardProject("u1", "p1")).toBe(false);
  });
});

describe("canReadBoardTask", () => {
  it("resolves the task's project and applies the same rule", async () => {
    db.project.findUnique.mockResolvedValue({ kind: "CoreBoard" });
    expect(await canReadBoardTask("u1", "t1")).toBe(false);
    db.project.findUnique.mockResolvedValue({ kind: "Standard" });
    expect(await canReadBoardTask("u1", "t1")).toBe(true);
  });

  it("is false for a missing task", async () => {
    db.task.findUnique.mockResolvedValue(null);
    expect(await canReadBoardTask("u1", "t1")).toBe(false);
  });
});

describe("boardTaskReadFilter", () => {
  it("filters Core board tasks out for non-Core viewers only", () => {
    expect(boardTaskReadFilter(false)).toEqual({ project: { kind: { notIn: ["CoreBoard"] } } });
    expect(boardTaskReadFilter(true)).toEqual({});
  });
});
