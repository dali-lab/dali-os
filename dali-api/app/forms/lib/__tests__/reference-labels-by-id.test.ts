import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server");

import { prisma } from "~/lib/db.server";
import { referenceIdsByLabel, resolveReferenceLabelsById } from "~/forms/lib/reference-sources";

const projects = prisma.project.findMany as ReturnType<typeof vi.fn>;
const domains = prisma.domain.findMany as ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.clearAllMocks();
  projects.mockResolvedValue([{ id: "p1", name: "Archived private project" }]);
  domains.mockResolvedValue([{ id: "d1", displayName: "Design" }]);
});

describe("resolveReferenceLabelsById", () => {
  it("looks projects up by id with no status or privacy filter", async () => {
    const labels = await resolveReferenceLabelsById("projects:open-this-term", ["p1"]);
    expect(projects).toHaveBeenCalledWith({ where: { id: { in: ["p1"] } }, select: { id: true, name: true } });
    expect(labels.get("p1")).toBe("Archived private project");
  });

  it("resolves a member-scoped domain source without a user", async () => {
    const labels = await resolveReferenceLabelsById("domains:my-eligibility", ["d1"]);
    expect(domains).toHaveBeenCalledWith({ where: { id: { in: ["d1"] } }, select: { id: true, displayName: true } });
    expect(labels.get("d1")).toBe("Design");
  });

  it("skips the database for no ids or an unknown source", async () => {
    expect((await resolveReferenceLabelsById("projects:active", [])).size).toBe(0);
    expect((await resolveReferenceLabelsById("nope", ["x"])).size).toBe(0);
    expect(projects).not.toHaveBeenCalled();
    expect(domains).not.toHaveBeenCalled();
  });
});

describe("referenceIdsByLabel", () => {
  it("finds project and domain ids whose label contains each word, archived and private included", async () => {
    projects.mockResolvedValue([{ id: "p1" }]);
    domains.mockResolvedValue([{ id: "d1" }]);
    const ids = await referenceIdsByLabel(["projects:active", "domains:active"], ["rip"]);
    expect(ids).toEqual([["p1", "d1"]]);
    expect(projects.mock.calls[0][0].where).toEqual({ name: { contains: "rip", mode: "insensitive" } });
  });

  it("queries only the tables the sources point at", async () => {
    await referenceIdsByLabel(["domains:my-eligibility"], ["x"]);
    expect(projects).not.toHaveBeenCalled();
    expect(domains).toHaveBeenCalled();
  });
});
