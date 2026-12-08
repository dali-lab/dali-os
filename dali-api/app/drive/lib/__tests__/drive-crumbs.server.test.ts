import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: { page: { findUnique: vi.fn() }, groupDefinition: { findUnique: vi.fn() } },
}));

vi.mock("~/lib/pageAccess.server", () => ({
  getPageAccess: vi.fn(),
}));

import { prisma } from "~/lib/db.server";
import { getPageAccess } from "~/lib/pageAccess.server";
import { driveFolderCrumbs } from "../drive-crumbs.server";

const mockPrisma = prisma as any;

// A tiny Drive tree: a doc parented under "sub", itself under the Core-scoped
// folder (scopeKind=Group on the core group).
//   Core (scoped folder) ▸ Subfolder(sub) ▸ <doc>
const TREE: Record<string, any> = {
  sub: { id: "sub", title: "Subfolder", iconEmoji: null, parentPageId: "core-root" },
  "core-root": {
    id: "core-root",
    title: "Core",
    iconEmoji: null,
    parentPageId: null,
    scopeKind: "Group",
    scopeGroupId: "core-grp",
    workspaceType: "Lab",
    archivedAt: null,
  },
  // Hiring is an ordinary folder inside the Core workspace.
  "hiring-root": {
    id: "hiring-root",
    title: "Hiring",
    iconEmoji: null,
    parentPageId: "core-real-root",
    processType: "HiringCycle",
    processId: "hiring",
    workspaceType: "Core",
    archivedAt: null,
  },
  "hiring-forms": {
    id: "hiring-forms",
    title: "Hiring Forms",
    iconEmoji: null,
    parentPageId: "hiring-root",
    workspaceType: "Core",
    archivedAt: null,
  },
  "hiring-deep": { id: "hiring-deep", title: "2026", iconEmoji: null, parentPageId: "hiring-forms", workspaceType: "Core", archivedAt: null },
  "mentor-root": {
    id: "mentor-root",
    title: "Mentorship",
    iconEmoji: null,
    parentPageId: null,
    scopeKind: "Group",
    scopeGroupId: "mentors-grp",
    folderType: "Root",
    processType: "Mentorship",
    processId: "mentorship",
    workspaceType: "Lab",
    archivedAt: null,
  },
  "mentor-notes": { id: "mentor-notes", title: "Notes", iconEmoji: null, parentPageId: "mentor-root", workspaceType: "Lab", archivedAt: null },
  "core-real-root": {
    id: "core-real-root",
    title: "Core",
    iconEmoji: null,
    parentPageId: null,
    scopeKind: "Group",
    scopeGroupId: "core-grp",
    folderType: "Root",
    processType: "Core",
    processId: "core",
    workspaceType: "Core",
    archivedAt: null,
  },
  "core-child": {
    id: "core-child",
    title: "Agreements",
    iconEmoji: null,
    parentPageId: "core-real-root",
    scopeKind: "Group",
    scopeGroupId: "core-grp",
    workspaceType: "Core",
    archivedAt: null,
  },
  // A plain Lab folder (no scope) directly under the Lab drive root.
  labfolder: {
    id: "labfolder",
    title: "Team Notes",
    iconEmoji: null,
    parentPageId: null,
  },
  // Folders in the non-Lab workspaces — the scope comes from workspaceType.
  projfolder: {
    id: "projfolder",
    title: "Sprint Docs",
    iconEmoji: null,
    parentPageId: null,
    workspaceType: "Project",
    archivedAt: null,
  },
  edufolder: {
    id: "edufolder",
    title: "Forms",
    iconEmoji: null,
    parentPageId: null,
    workspaceType: "EducationOffering",
    archivedAt: null,
  },
  memfolder: {
    id: "memfolder",
    title: "Private Notes",
    iconEmoji: null,
    parentPageId: null,
    workspaceType: "Member",
    archivedAt: null,
  },
  // An archived Lab folder — its items are orphaned, so the crumb collapses.
  archived: {
    id: "archived",
    title: "Old Stuff",
    iconEmoji: null,
    parentPageId: null,
    workspaceType: "Lab",
    archivedAt: new Date("2026-01-01"),
  },
};

const grant = { canView: true, canEdit: true, canComment: true };
const deny = { canView: false, canEdit: false, canComment: false };

beforeEach(() => {
  vi.resetAllMocks();
  mockPrisma.page.findUnique.mockImplementation(({ where }: { where: { id: string } }) =>
    Promise.resolve(TREE[where.id] ?? null),
  );
  // Core scope is detected via a folder's scopeKind=Group on the core group.
  mockPrisma.groupDefinition.findUnique.mockResolvedValue({ id: "core-grp" });
});

describe("driveFolderCrumbs access filtering", () => {
  it("collapses a Core-scoped path to the Lab drive and drops folders for a non-member", async () => {
    // Viewer reaches the doc via General access but can't view the Core folder
    // or its subfolder.
    vi.mocked(getPageAccess).mockResolvedValue(deny as any);

    const crumbs = await driveFolderCrumbs("sub", "outsider");

    expect(crumbs.scope).toBe("lab");
    expect(crumbs.folders).toEqual([]);
  });

  it("keeps the Core scope and the full folder path for a member", async () => {
    vi.mocked(getPageAccess).mockResolvedValue(grant as any);

    const crumbs = await driveFolderCrumbs("sub", "core-member");

    expect(crumbs.scope).toBe("core");
    // The Core-scoped folder is now an ordinary crumb (not a hidden system root).
    expect(crumbs.folders).toEqual([
      { id: "core-root", title: "Core", iconEmoji: null },
      { id: "sub", title: "Subfolder", iconEmoji: null },
    ]);
  });

  it("keeps ordinary Lab folder crumbs the viewer can view", async () => {
    vi.mocked(getPageAccess).mockResolvedValue(grant as any);

    const crumbs = await driveFolderCrumbs("labfolder", "lab-member");

    expect(crumbs.scope).toBe("lab");
    expect(crumbs.folders).toEqual([{ id: "labfolder", title: "Team Notes", iconEmoji: null }]);
  });

  it("returns the Lab root with no folders when there is no parent", async () => {
    const crumbs = await driveFolderCrumbs(null, "anyone");

    expect(crumbs).toEqual({ scope: "lab", folders: [] });
    expect(getPageAccess).not.toHaveBeenCalled();
  });
});

describe("driveFolderCrumbs workspace scope", () => {
  beforeEach(() => vi.mocked(getPageAccess).mockResolvedValue(grant as any));

  it("maps a Project-workspace folder to the projects scope", async () => {
    const crumbs = await driveFolderCrumbs("projfolder", "member");
    expect(crumbs.scope).toBe("projects");
    expect(crumbs.folders).toEqual([{ id: "projfolder", title: "Sprint Docs", iconEmoji: null }]);
  });

  it("maps an EducationOffering-workspace folder to the education scope", async () => {
    const crumbs = await driveFolderCrumbs("edufolder", "member");
    expect(crumbs.scope).toBe("education");
    expect(crumbs.folders).toEqual([{ id: "edufolder", title: "Forms", iconEmoji: null }]);
  });

  it("maps a Member-workspace folder to the mine scope", async () => {
    const crumbs = await driveFolderCrumbs("memfolder", "owner");
    expect(crumbs.scope).toBe("mine");
    expect(crumbs.folders).toEqual([{ id: "memfolder", title: "Private Notes", iconEmoji: null }]);
  });

  it("collapses an archived leaf folder to the General root (orphan)", async () => {
    const crumbs = await driveFolderCrumbs("archived", "anyone");
    expect(crumbs).toEqual({ scope: "lab", folders: [] });
    // Orphan collapse happens before any access resolution.
    expect(getPageAccess).not.toHaveBeenCalled();
  });
});

describe("driveFolderCrumbs process roots", () => {
  beforeEach(() => vi.mocked(getPageAccess).mockResolvedValue(grant as any));

  it("keeps Hiring inside the core scope as an ordinary folder crumb under the Core root", async () => {
    const crumbs = await driveFolderCrumbs("hiring-deep", "core-member");
    expect(crumbs.scope).toBe("core");
    expect(crumbs.folders).toEqual([
      { id: "hiring-root", title: "Hiring", iconEmoji: null },
      { id: "hiring-forms", title: "Hiring Forms", iconEmoji: null },
      { id: "hiring-deep", title: "2026", iconEmoji: null },
    ]);
  });

  it("gives a Core-workspace folder the core scope even when the Core root is out of the walk", async () => {
    const crumbs = await driveFolderCrumbs("hiring-forms", "core-member");
    expect(crumbs.scope).toBe("core");
  });

  it("resolves the core scope under the Core root without a Core crumb", async () => {
    const crumbs = await driveFolderCrumbs("core-child", "core-member");
    expect(crumbs.scope).toBe("core");
    expect(crumbs.folders).toEqual([{ id: "core-child", title: "Agreements", iconEmoji: null }]);
  });

  it("resolves the mentorship scope", async () => {
    const crumbs = await driveFolderCrumbs("mentor-notes", "mentor");
    expect(crumbs.scope).toBe("mentorship");
    expect(crumbs.folders).toEqual([{ id: "mentor-notes", title: "Notes", iconEmoji: null }]);
  });

  it("puts an item filed on the Core root itself in that space with no folders", async () => {
    const crumbs = await driveFolderCrumbs("core-real-root", "core-member");
    expect(crumbs).toEqual({ scope: "core", folders: [] });
  });

  it("collapses a Core item to the Lab drive for a viewer who cannot open the Core root", async () => {
    vi.mocked(getPageAccess).mockResolvedValue(deny as any);
    expect(await driveFolderCrumbs("hiring-forms", "outsider")).toEqual({ scope: "lab", folders: [] });
  });

  it("collapses to the Lab drive for a viewer who cannot open the root", async () => {
    vi.mocked(getPageAccess).mockResolvedValue(deny as any);
    const crumbs = await driveFolderCrumbs("mentor-notes", "outsider");
    expect(crumbs).toEqual({ scope: "lab", folders: [] });
  });
});
