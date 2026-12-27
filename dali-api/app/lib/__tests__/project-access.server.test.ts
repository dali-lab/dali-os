import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/roles", () => ({ isCore: vi.fn(), isProjectMember: vi.fn() }));
vi.mock("~/projects/lib/education-board.server", () => ({ isCurrentTermInstructor: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { isCore, isProjectMember } from "~/lib/roles";
import { isCurrentTermInstructor } from "~/projects/lib/education-board.server";
import { canEditProject } from "../project-access.server";

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(isCore).mockResolvedValue(false);
  vi.mocked(isProjectMember).mockResolvedValue(false);
  vi.mocked(isCurrentTermInstructor).mockResolvedValue(false);
  vi.mocked(prisma.project.findUnique).mockResolvedValue({ kind: "Standard" } as never);
});

describe("canEditProject", () => {
  it("allows Core", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    expect(await canEditProject("u1", "p1")).toBe(true);
  });

  it("allows a member staffed on the project", async () => {
    vi.mocked(isProjectMember).mockResolvedValue(true);
    expect(await canEditProject("u1", "p1")).toBe(true);
  });

  it("refuses anyone else", async () => {
    expect(await canEditProject("u1", "p1")).toBe(false);
  });

  it("lets a current-term instructor edit the Education board only", async () => {
    vi.mocked(isCurrentTermInstructor).mockResolvedValue(true);
    expect(await canEditProject("u1", "p1")).toBe(false);
    vi.mocked(prisma.project.findUnique).mockResolvedValue({ kind: "CoreBoard" } as never);
    expect(await canEditProject("u1", "core")).toBe(false);
    vi.mocked(prisma.project.findUnique).mockResolvedValue({ kind: "EducationBoard" } as never);
    expect(await canEditProject("u1", "edu")).toBe(true);
  });

  it("refuses a past-term instructor on the Education board", async () => {
    vi.mocked(prisma.project.findUnique).mockResolvedValue({ kind: "EducationBoard" } as never);
    expect(await canEditProject("u1", "edu")).toBe(false);
  });

  it("passes the request through so the role checks memoize", async () => {
    const request = new Request("http://localhost/x");
    await canEditProject("u1", "p1", request);
    expect(isCore).toHaveBeenCalledWith("u1", request);
    expect(isProjectMember).toHaveBeenCalledWith("u1", "p1", request);
  });

  it("calls the role checks without a request argument when none is given", async () => {
    await canEditProject("u1", "p1");
    expect(isCore).toHaveBeenCalledWith("u1");
    expect(isProjectMember).toHaveBeenCalledWith("u1", "p1");
  });
});
