import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => {
  const model = (...names: string[]) => Object.fromEntries(names.map((n) => [n, vi.fn()]));
  return {
    prisma: {
      page: model("findUnique"),
      pageShare: model("findMany"),
      user: model("findMany"),
      groupDefinition: model("findMany"),
      project: model("findMany"),
      educationOffering: model("findMany"),
      projectAssignment: model("count"),
      instructorAssignment: model("count"),
    },
  };
});
vi.mock("~/lib/pageAccess.server", () => ({ getPageAccess: vi.fn() }));
vi.mock("~/lib/groups.server", () => ({ resolveGroupMembers: vi.fn().mockResolvedValue([]) }));
vi.mock("~/lib/roles", () => ({ currentTerm: vi.fn().mockResolvedValue({ id: "term" }) }));
vi.mock("~/drive/lib/page-ancestry.server", () => ({ loadAncestorChains: vi.fn() }));
vi.mock("~/drive/lib/drive-items.server", () => ({
  driveOf: (r: { workspaceType: string; workspaceId: string | null }) => ({ workspaceType: r.workspaceType, workspaceId: r.workspaceId }),
  fileDrive: vi.fn(),
}));

import { prisma } from "~/lib/db.server";
import { getPageAccess } from "~/lib/pageAccess.server";
import { loadAncestorChains } from "~/drive/lib/page-ancestry.server";
import { describeAccessSources } from "~/drive/lib/access-sources.server";

const db = prisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;

const layer = (over: Record<string, unknown>) => ({
  id: "x",
  title: "x",
  parentPageId: null,
  scopeKind: null,
  workspaceType: "Project",
  workspaceId: "bs",
  linkAccess: "Inherit",
  linkPermission: "View",
  ...over,
});

function seed(chain: unknown[], { workspaceType = "Project", workspaceId = "bs" as string | null, shares = [] as unknown[], limited = false } = {}) {
  db.page.findUnique.mockResolvedValue({ workspaceType, workspaceId });
  vi.mocked(loadAncestorChains).mockResolvedValue(new Map([["doc", chain]]) as never);
  vi.mocked(getPageAccess).mockResolvedValue({ canView: true, canEdit: true, canComment: true, limited } as never);
  db.pageShare.findMany.mockResolvedValue(shares);
  db.user.findMany.mockResolvedValue([{ id: "mary", firstName: "Mary", lastName: "Reed" }]);
  db.groupDefinition.findMany.mockResolvedValue([]);
  db.project.findMany.mockResolvedValue([{ id: "bs", name: "Bike Share" }]);
  db.educationOffering.findMany.mockResolvedValue([]);
  db.projectAssignment.count.mockResolvedValue(7);
}

const run = () => describeAccessSources({ pageId: "doc", viewerId: "me" });

beforeEach(() => vi.clearAllMocks());

describe("describeAccessSources", () => {
  it("names the space base for a project doc, with the team size", async () => {
    seed([layer({ id: "doc" })]);
    const { rows, spaceName } = await run();
    expect(spaceName).toBe("the Bike Share space");
    expect(rows).toEqual([
      { key: "project:bs", label: "Bike Share project team", count: 7, permission: "Edit", origin: "space", originText: "From the Bike Share space" },
      { key: "lab", label: "Everyone in the lab", permission: "View", origin: "space", originText: "From the Bike Share space" },
    ]);
  });

  it("says a lab doc is open to the lab because of the lab", async () => {
    seed([layer({ id: "doc", workspaceType: "Lab", workspaceId: null })], { workspaceType: "Lab", workspaceId: null });
    const { rows, spaceName } = await run();
    expect(spaceName).toBe("the lab");
    expect(rows).toEqual([
      expect.objectContaining({ label: "Everyone in the lab", permission: "Edit", origin: "space", originText: "From the lab" }),
    ]);
  });

  it("lists people named on a folder above, with the folder and their permission", async () => {
    seed([layer({ id: "doc", parentPageId: "fold" }), layer({ id: "fold", title: "Research" })], {
      shares: [{ pageId: "fold", principalType: "User", principalId: "mary", permission: "Comment" }],
    });
    const { rows } = await run();
    expect(rows).toContainEqual({
      key: "user:mary",
      label: "Mary Reed",
      permission: "Comment",
      origin: "folder",
      originText: "From folder Research",
      folderId: "fold",
    });
  });

  it("leaves out direct shares and the space once a limited folder governs", async () => {
    seed([layer({ id: "doc", parentPageId: "fold" }), layer({ id: "fold", title: "Research", scopeKind: "Private" })], {
      limited: true,
      shares: [
        { pageId: "doc", principalType: "User", principalId: "mary", permission: "Edit" },
        { pageId: "fold", principalType: "User", principalId: "mary", permission: "View" },
      ],
    });
    const { rows, spaceName } = await run();
    expect(rows.map((r) => r.origin)).toEqual(["folder"]);
    expect(rows[0].originText).toBe("From folder Research");
    expect(spaceName).toBeNull();
  });

  it("says where a folder's general access comes from", async () => {
    seed([layer({ id: "doc", parentPageId: "fold" }), layer({ id: "fold", title: "Research", linkAccess: "LabMembers", linkPermission: "Comment" })]);
    const { rows } = await run();
    expect(rows).toContainEqual(expect.objectContaining({ key: "general:lab", permission: "Comment", origin: "folder", originText: "From folder Research" }));
  });

  it("returns nothing for My Drive or a missing page", async () => {
    seed([layer({ id: "doc", workspaceType: "Member" })], { workspaceType: "Member", workspaceId: "me" });
    expect(await run()).toEqual({ rows: [], spaceName: null });
    db.page.findUnique.mockResolvedValue(null);
    expect(await run()).toEqual({ rows: [], spaceName: null });
  });
});
