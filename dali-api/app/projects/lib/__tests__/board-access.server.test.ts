import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/roles", () => ({ isCore: vi.fn() }));
vi.mock("~/projects/lib/education-board.server", () => ({ isCurrentTermInstructor: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { isCore } from "~/lib/roles";
import { isCurrentTermInstructor } from "~/projects/lib/education-board.server";
import { boardTaskReadFilter, canReadBoardKind, canReadBoardProject, canReadBoardTask } from "../board-access.server";

const db = prisma as unknown as {
  project: { findUnique: ReturnType<typeof vi.fn> };
  task: { findUnique: ReturnType<typeof vi.fn> };
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(isCore).mockResolvedValue(false);
  vi.mocked(isCurrentTermInstructor).mockResolvedValue(false);
  db.task.findUnique.mockResolvedValue({ projectId: "p1" });
});

describe("canReadBoardKind", () => {
  it("opens unknown and missing kinds, gates CoreBoard on Core", async () => {
    expect(await canReadBoardKind("u1", "Standard")).toBe(true);
    expect(await canReadBoardKind("u1", null)).toBe(true);
    expect(await canReadBoardKind("u1", "CoreBoard")).toBe(false);
    vi.mocked(isCore).mockResolvedValue(true);
    expect(await canReadBoardKind("u1", "CoreBoard")).toBe(true);
  });
});

describe("canReadBoardKind EducationBoard", () => {
  it("rejects a member who is neither Core nor a current-term instructor", async () => {
    expect(await canReadBoardKind("u1", "EducationBoard")).toBe(false);
  });

  it("opens to a current-term instructor", async () => {
    vi.mocked(isCurrentTermInstructor).mockResolvedValue(true);
    expect(await canReadBoardKind("u1", "EducationBoard")).toBe(true);
  });

  it("opens to Core without asking about instructors", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    expect(await canReadBoardKind("u1", "EducationBoard")).toBe(true);
    expect(isCurrentTermInstructor).not.toHaveBeenCalled();
  });

  it("does not let an instructor read the Core board", async () => {
    vi.mocked(isCurrentTermInstructor).mockResolvedValue(true);
    expect(await canReadBoardKind("u1", "CoreBoard")).toBe(false);
  });
});

describe("canReadBoardKind for the alumni outreach board", () => {
  it("is Core only", async () => {
    expect(await canReadBoardKind("u1", "AlumniOutreach")).toBe(false);
    vi.mocked(isCore).mockResolvedValue(true);
    expect(await canReadBoardKind("u1", "AlumniOutreach")).toBe(true);
  });

  it("hides a card by id from non-Core members", async () => {
    db.project.findUnique.mockResolvedValue({ kind: "AlumniOutreach" });
    expect(await canReadBoardTask("u1", "t1")).toBe(false);
    vi.mocked(isCore).mockResolvedValue(true);
    expect(await canReadBoardTask("u1", "t1")).toBe(true);
  });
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
    expect(boardTaskReadFilter(false)).toEqual({ project: { kind: { notIn: ["CoreBoard", "EducationBoard", "AlumniOutreach"] } } });
    expect(boardTaskReadFilter(true)).toEqual({});
  });

  it("keeps the Education board visible to instructors but not the Core board", () => {
    expect(boardTaskReadFilter(false, true)).toEqual({ project: { kind: { notIn: ["CoreBoard", "AlumniOutreach"] } } });
  });
});
