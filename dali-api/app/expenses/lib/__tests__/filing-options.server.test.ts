import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  prisma: { user: { findMany: vi.fn() }, project: { findMany: vi.fn() } },
  listMyProjects: vi.fn(),
}));
vi.mock("~/lib/photo", () => ({ resolvePhotoUrl: async (v?: string | null) => (v ? `signed:${v}` : null) }));
vi.mock("~/lib/db.server", () => ({ prisma: m.prisma }));
vi.mock("~/projects/lib/my-projects.server", () => ({ listMyProjects: m.listMyProjects }));

import { listFilingOptions } from "../filing-options.server";

const viewer = (over = {}) => ({ userId: "u1", isCore: false, isStaff: false, ownedCardIds: [] as string[], ...over });

beforeEach(() => {
  vi.clearAllMocks();
  m.prisma.user.findMany.mockResolvedValue([{ id: "a", firstName: "Ada", lastName: "Lovelace", photoUrl: "uploads/ada" }]);
});

describe("listFilingOptions", () => {
  it("offers current lab members with their photos", async () => {
    m.listMyProjects.mockResolvedValue({ projects: [] });
    const r = await listFilingOptions(viewer());
    expect(r.people).toEqual([{ id: "a", name: "Ada Lovelace", photoUrl: "signed:uploads/ada" }]);
    expect(m.prisma.user.findMany.mock.calls[0][0].where).toMatchObject({ daliMember: { isNot: null }, membershipStatus: "Active" });
  });
  it("offers a member only the projects they are on, without archived ones", async () => {
    m.listMyProjects.mockResolvedValue({
      projects: [
        { id: "p1", name: "Atlas", status: "Active" },
        { id: "p2", name: "Old", status: "Archived" },
        { id: "p3", name: "Pause", status: "Paused" },
      ],
    });
    const r = await listFilingOptions(viewer());
    expect(r.projects).toEqual([{ id: "p1", name: "Atlas" }, { id: "p3", name: "Pause" }]);
    expect(m.prisma.project.findMany).not.toHaveBeenCalled();
  });
  it("offers Core every live standard project", async () => {
    m.prisma.project.findMany.mockResolvedValue([{ id: "p9", name: "Zed" }]);
    const r = await listFilingOptions(viewer({ isCore: true }));
    expect(r.projects).toEqual([{ id: "p9", name: "Zed" }]);
    expect(m.prisma.project.findMany.mock.calls[0][0].where).toEqual({ kind: "Standard", status: { not: "Archived" } });
    expect(m.listMyProjects).not.toHaveBeenCalled();
  });
});
