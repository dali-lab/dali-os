import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ project: { findFirst: vi.fn(), create: vi.fn() } }));
vi.mock("~/lib/db.server", () => ({ prisma: db }));

import { getAlumniOutreachProject } from "../outreach-board.server";

const BOARD = { id: "a1", name: "Alumni outreach" };

beforeEach(() => vi.resetAllMocks());

describe("getAlumniOutreachProject", () => {
  it("returns the existing board without creating one", async () => {
    db.project.findFirst.mockResolvedValue(BOARD);
    await expect(getAlumniOutreachProject()).resolves.toEqual(BOARD);
    expect(db.project.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { kind: "AlumniOutreach" } }));
    expect(db.project.create).not.toHaveBeenCalled();
  });

  it("creates it without sprints when none exists", async () => {
    db.project.findFirst.mockResolvedValue(null);
    db.project.create.mockResolvedValue(BOARD);
    await getAlumniOutreachProject();
    expect(db.project.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: { name: "Alumni outreach", kind: "AlumniOutreach", sprintAnchor: "None" } }),
    );
  });

  it("re-reads after losing a create race", async () => {
    db.project.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce(BOARD);
    db.project.create.mockRejectedValue({ code: "P2002" });
    await expect(getAlumniOutreachProject()).resolves.toEqual(BOARD);
  });

  it("rethrows other errors and an unresolvable race", async () => {
    db.project.findFirst.mockResolvedValue(null);
    db.project.create.mockRejectedValue(new Error("down"));
    await expect(getAlumniOutreachProject()).rejects.toThrow("down");
    db.project.create.mockRejectedValue({ code: "P2002" });
    await expect(getAlumniOutreachProject()).rejects.toEqual({ code: "P2002" });
  });
});
