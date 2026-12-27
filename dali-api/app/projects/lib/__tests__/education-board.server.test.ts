import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/roles", () => ({ currentTerm: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { currentTerm } from "~/lib/roles";
import {
  currentTermInstructorIds,
  getEducationBoardProject,
  isCurrentTermInstructor,
  isLinkableOffering,
} from "../education-board.server";

type Fn = ReturnType<typeof vi.fn>;
const db = prisma as unknown as {
  project: { findFirst: Fn; create: Fn };
  instructorAssignment: { findMany: Fn; findFirst: Fn };
  educationOffering: { findFirst: Fn };
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(currentTerm).mockResolvedValue({ id: "t1" } as never);
});

describe("getEducationBoardProject", () => {
  it("returns the existing board", async () => {
    db.project.findFirst.mockResolvedValue({ id: "edu", name: "Education" });
    expect(await getEducationBoardProject()).toEqual({ id: "edu", name: "Education" });
    expect(db.project.create).not.toHaveBeenCalled();
  });

  it("creates it with no sprints when missing", async () => {
    db.project.findFirst.mockResolvedValue(null);
    db.project.create.mockResolvedValue({ id: "edu", name: "Education" });
    await getEducationBoardProject();
    expect(db.project.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: { name: "Education", kind: "EducationBoard", sprintAnchor: "None" } }),
    );
  });

  it("returns the winner when two requests race to create it", async () => {
    db.project.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "edu", name: "Education" });
    db.project.create.mockRejectedValue({ code: "P2002" });
    expect(await getEducationBoardProject()).toEqual({ id: "edu", name: "Education" });
  });

  it("rethrows other create errors", async () => {
    db.project.findFirst.mockResolvedValue(null);
    db.project.create.mockRejectedValue(new Error("boom"));
    await expect(getEducationBoardProject()).rejects.toThrow("boom");
  });
});

describe("current-term instructors", () => {
  it("lists only the current term's instructors", async () => {
    db.instructorAssignment.findMany.mockResolvedValue([{ userId: "i1" }, { userId: "i2" }]);
    expect(await currentTermInstructorIds()).toEqual(new Set(["i1", "i2"]));
    expect(db.instructorAssignment.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { termId: "t1" } }));
  });

  it("is empty with no current term", async () => {
    vi.mocked(currentTerm).mockResolvedValue(null as never);
    expect(await currentTermInstructorIds()).toEqual(new Set());
    expect(await isCurrentTermInstructor("i1")).toBe(false);
    expect(db.instructorAssignment.findMany).not.toHaveBeenCalled();
  });

  it("checks one user against the current term", async () => {
    db.instructorAssignment.findFirst.mockResolvedValueOnce({ id: "a" }).mockResolvedValueOnce(null);
    expect(await isCurrentTermInstructor("i1")).toBe(true);
    expect(await isCurrentTermInstructor("u2")).toBe(false);
    expect(db.instructorAssignment.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: "i1", termId: "t1" } }),
    );
  });
});

describe("isLinkableOffering", () => {
  const now = new Date("2026-10-07T00:00:00Z");

  it("accepts offerings that are not archived and have not ended", async () => {
    db.educationOffering.findFirst.mockResolvedValue({ id: "o1" });
    expect(await isLinkableOffering("o1", now)).toBe(true);
    expect(db.educationOffering.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "o1", status: { not: "Archived" }, OR: [{ endsAt: null }, { endsAt: { gte: now } }] },
      }),
    );
  });

  it("rejects archived, ended or unknown offerings", async () => {
    db.educationOffering.findFirst.mockResolvedValue(null);
    expect(await isLinkableOffering("old", now)).toBe(false);
  });
});
