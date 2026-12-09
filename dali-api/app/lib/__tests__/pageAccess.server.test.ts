import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("~/lib/space-access.server", () => ({ projectSpaceState: vi.fn(), offeringSpaceState: vi.fn() }));
vi.mock("~/lib/db.server", () => ({
  prisma: {
    page: { findUnique: vi.fn(), findFirst: vi.fn(), findMany: vi.fn() },
    instructorAssignment: { findFirst: vi.fn() },
    // sharePermissionFor / isSharedWith resolve group membership and named
    // shares against these; default to "no groups, no shares".
    groupDefinition: { findMany: vi.fn() },
    pageShare: { findMany: vi.fn(), findFirst: vi.fn() },
  },
}));

vi.mock("~/lib/roles", () => ({
  isCore: vi.fn().mockResolvedValue(false),
  isProjectMember: vi.fn().mockResolvedValue(false),
  isLabMemberOrAlum: vi.fn().mockResolvedValue(false),
}));

vi.mock("~/partners/lib/partner-access", () => ({
  partnerHasProjectAccess: vi.fn().mockResolvedValue(false),
  partnerOrgIdsForUser: vi.fn().mockResolvedValue([]),
}));

vi.mock("~/lib/groups.server", () => ({
  resolveGroupMembers: vi.fn().mockResolvedValue([]),
  listVisibleGroupIdsForUser: vi.fn().mockResolvedValue([]),
}));

import { prisma } from "~/lib/db.server";
import { isCore, isProjectMember, isLabMemberOrAlum } from "~/lib/roles";
import { partnerHasProjectAccess, partnerOrgIdsForUser } from "~/partners/lib/partner-access";
import { offeringSpaceState, projectSpaceState } from "~/lib/space-access.server";
import { OPEN_OFFERING, OPEN_PROJECT } from "~/lib/__tests__/space-access.mock";
import { resolveGroupMembers, listVisibleGroupIdsForUser } from "~/lib/groups.server";
import {
  admittedByOwnSharing,
  getPageAccess,
  getPageAccessBulk,
  governingScopeMap,
  layerRowsById,
  resolvePageGeneralAccess,
  PAGE_ACCESS_SELECT,
} from "../pageAccess.server";

const mockPrisma = prisma as any;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(isCore).mockResolvedValue(false);
  vi.mocked(isProjectMember).mockResolvedValue(false);
  vi.mocked(isLabMemberOrAlum).mockResolvedValue(false);
  vi.mocked(projectSpaceState).mockResolvedValue(OPEN_PROJECT);
  vi.mocked(offeringSpaceState).mockResolvedValue(OPEN_OFFERING);
  vi.mocked(partnerHasProjectAccess).mockResolvedValue(false);
  vi.mocked(partnerOrgIdsForUser).mockResolvedValue([]);
  vi.mocked(resolveGroupMembers).mockResolvedValue([]);
  vi.mocked(listVisibleGroupIdsForUser).mockResolvedValue([]);
  mockPrisma.groupDefinition.findMany.mockResolvedValue([]);
  mockPrisma.pageShare.findMany.mockResolvedValue([]);
  mockPrisma.pageShare.findFirst.mockResolvedValue(null);
  mockPrisma.page.findFirst.mockResolvedValue(null);
  mockPrisma.page.findMany.mockResolvedValue([]);
  mockPrisma.instructorAssignment.findFirst.mockResolvedValue(null);
});

/** Set the viewer's named-share tier on the page (null = no share). */
function withShare(permission: string | null, principalId = "viewer") {
  mockPrisma.pageShare.findMany.mockResolvedValue(
    permission ? [{ pageId: "page-1", principalType: "User", principalId, permission }] : [],
  );
}

function page(overrides: Record<string, unknown> = {}) {
  return {
    id: "page-1",
    workspaceType: "Lab",
    workspaceId: null,
    archivedAt: null,
    partnerVisible: false,
    createdById: null,
    profileVisible: false,
    labListing: "None",
    linkAccess: "Restricted",
    linkPermission: "View",
    ...overrides,
  };
}

function denied() {
  return { canView: false, canEdit: false, canComment: false };
}
const full = { canView: true, canEdit: true, canComment: true };

// ── Archived pages ──────────────────────────────────────────────────────────
describe("archived pages", () => {
  it("denies all access to archived pages regardless of role", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    const result = await getPageAccess("core-user", page({ archivedAt: new Date() }));
    expect(result).toEqual(denied());
  });

  // The Drive trash and the meeting-note carve-out act on trashed pages, so a
  // blanket deny leaves the trash unable to list or restore a single document.
  it("applies the page's normal rules when includeArchived is set", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    const result = await getPageAccess(
      "core-user",
      page({ archivedAt: new Date() }),
      undefined,
      { includeArchived: true },
    );
    expect(result).toEqual(full);
  });

  it("still denies someone with no claim on the page when includeArchived is set", async () => {
    const result = await getPageAccess(
      "stranger",
      page({ archivedAt: new Date() }),
      undefined,
      { includeArchived: true },
    );
    expect(result).toEqual(denied());
  });
});

// ── Member-workspace (personal notes) ───────────────────────────────────────
describe("Member workspace", () => {
  const note = (over: Record<string, unknown> = {}) =>
    page({ workspaceType: "Member", workspaceId: "owner-1", ...over });

  it("denies when workspaceId is null", async () => {
    const result = await getPageAccess("u1", page({ workspaceType: "Member", workspaceId: null }));
    expect(result).toEqual(denied());
  });

  it("grants full access to the owner", async () => {
    const result = await getPageAccess("owner-1", note());
    expect(result).toEqual(full);
  });

  it("grants view+comment to a profile-visible viewer (no edit)", async () => {
    const result = await getPageAccess("viewer", note({ profileVisible: true }));
    expect(result).toEqual({ canView: true, canEdit: false, canComment: true });
  });

  it("denies a stranger on a private, unshared note", async () => {
    const result = await getPageAccess("stranger", note());
    expect(result).toEqual(denied());
  });

  it("a View share grants view only — not comment", async () => {
    withShare("View");
    const result = await getPageAccess("viewer", note());
    expect(result).toEqual({ canView: true, canEdit: false, canComment: false });
  });

  it("a Comment share grants view+comment, not edit", async () => {
    withShare("Comment");
    const result = await getPageAccess("viewer", note());
    expect(result).toEqual({ canView: true, canEdit: false, canComment: true });
  });

  it("an Edit share grants edit", async () => {
    withShare("Edit", "editor");
    const result = await getPageAccess("editor", note());
    expect(result).toEqual(full);
  });

  it("Core gets no bypass on a private note", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    const result = await getPageAccess("core-user", note());
    expect(result).toEqual(denied());
  });
});

describe("Partners general access", () => {
  const forPartners = (over: Record<string, unknown> = {}) =>
    page({ linkAccess: "Partners", linkPermission: "View", ...over });

  it("lets a partner with a current org in at the link's tier", async () => {
    vi.mocked(partnerOrgIdsForUser).mockResolvedValue(["org1"]);
    expect(await getPageAccess("partner", forPartners())).toEqual({
      canView: true,
      canEdit: false,
      canComment: false,
    });
    expect(partnerOrgIdsForUser).toHaveBeenCalledWith("partner");
  });

  it("keeps out a partner contact with no current org", async () => {
    vi.mocked(partnerOrgIdsForUser).mockResolvedValue([]);
    expect(await getPageAccess("applicant", forPartners())).toEqual(denied());
  });

  it("keeps out a lab member with no partner account", async () => {
    vi.mocked(isLabMemberOrAlum).mockResolvedValue(true);
    expect(await getPageAccess("lab-member", forPartners())).toEqual(denied());
  });

  it("keeps out any other signed-in account", async () => {
    expect(await getPageAccess("stranger", forPartners())).toEqual(denied());
  });
});

// ── Lab workspace ────────────────────────────────────────────────────────────
// Lab audience is General access now: "Everyone in the lab" = linkAccess
// LabMembers at the doc's linkPermission tier; "Only people you add" = linkAccess
// Restricted (creator + Core + named shares). No labRestricted boolean.
describe("Lab workspace", () => {
  const everyone = (over: Record<string, unknown> = {}) =>
    page({ linkAccess: "LabMembers", linkPermission: "Edit", ...over });

  it("gives every lab member edit on an 'Everyone in the lab · Edit' doc", async () => {
    vi.mocked(isLabMemberOrAlum).mockResolvedValue(true);
    expect(await getPageAccess("lab-member", everyone())).toEqual(full);
  });

  it("'Everyone in the lab · View' grants a lab member view only — not edit", async () => {
    vi.mocked(isLabMemberOrAlum).mockResolvedValue(true);
    const result = await getPageAccess("lab-member", everyone({ linkPermission: "View" }));
    expect(result).toEqual({ canView: true, canEdit: false, canComment: false });
  });

  it("denies non-members even on a doc open to the lab", async () => {
    expect(await getPageAccess("stranger", everyone())).toEqual(denied());
  });

  it("a View share never downgrades a lab member on an open · Edit doc", async () => {
    vi.mocked(isLabMemberOrAlum).mockResolvedValue(true);
    withShare("View", "lab-member");
    expect(await getPageAccess("lab-member", everyone())).toEqual(full);
  });

  it("the creator keeps full access on an 'Only people you add' doc", async () => {
    const result = await getPageAccess("creator", page({ createdById: "creator" }));
    expect(result).toEqual(full);
  });

  it("Core keeps full access on an 'Only people you add' doc", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    const result = await getPageAccess("core-user", page({ createdById: "someone-else" }));
    expect(result).toEqual(full);
  });

  it("an Edit share grants edit to a non-creator on an 'Only people you add' doc", async () => {
    vi.mocked(isLabMemberOrAlum).mockResolvedValue(true);
    withShare("Edit", "outsider");
    const result = await getPageAccess("outsider", page({ createdById: "someone-else" }));
    expect(result.canView).toBe(true);
    expect(result.canEdit).toBe(true);
  });

  it("'Only people you add' denies an unshared non-creator lab member", async () => {
    vi.mocked(isLabMemberOrAlum).mockResolvedValue(true);
    const result = await getPageAccess("outsider", page({ createdById: "someone-else" }));
    expect(result).toEqual(denied());
  });
});

// ── Project workspace ────────────────────────────────────────────────────────
describe("Project workspace", () => {
  const projectPage = (over: Record<string, unknown> = {}) =>
    page({ workspaceType: "Project", workspaceId: "proj-1", ...over });

  it("allows project member full access", async () => {
    vi.mocked(isProjectMember).mockResolvedValue(true);
    const result = await getPageAccess("member", projectPage());
    expect(result).toEqual(full);
    expect(isProjectMember).toHaveBeenCalledWith("member", "proj-1", undefined);
  });

  it("grants view+comment to a non-member lab member", async () => {
    vi.mocked(isLabMemberOrAlum).mockResolvedValue(true);
    const result = await getPageAccess("lab-member", projectPage());
    expect(result).toEqual({ canView: true, canEdit: false, canComment: true });
  });

  it("denies a stranger", async () => {
    const result = await getPageAccess("stranger", projectPage());
    expect(result).toEqual(denied());
  });

  it("an Edit share grants edit to an outsider (not a member)", async () => {
    withShare("Edit", "outsider");
    const result = await getPageAccess("outsider", projectPage());
    expect(result.canView).toBe(true);
    expect(result.canEdit).toBe(true);
  });

  it("General access LabMembers·Edit grants edit to a lab member", async () => {
    vi.mocked(isLabMemberOrAlum).mockResolvedValue(true);
    const result = await getPageAccess(
      "lab-user",
      projectPage({ linkAccess: "LabMembers", linkPermission: "Edit" }),
    );
    expect(result.canEdit).toBe(true);
  });

  it("General access LabMembers does NOT grant to a non-lab-member", async () => {
    vi.mocked(isLabMemberOrAlum).mockResolvedValue(false);
    const result = await getPageAccess(
      "outsider",
      projectPage({ linkAccess: "LabMembers", linkPermission: "Edit" }),
    );
    expect(result).toEqual(denied());
  });

  it("General access Public grants view only", async () => {
    const result = await getPageAccess("any-user", projectPage({ linkAccess: "Public" }));
    expect(result).toEqual({ canView: true, canEdit: false, canComment: false });
  });

  it("General access never downgrades a project member", async () => {
    vi.mocked(isProjectMember).mockResolvedValue(true);
    const result = await getPageAccess(
      "member",
      projectPage({ linkAccess: "Public" }),
    );
    expect(result).toEqual(full);
  });
});

// ── EducationOffering workspace ──────────────────────────────────────────────
describe("EducationOffering workspace", () => {
  const eduPage = (over: Record<string, unknown> = {}) =>
    page({ workspaceType: "EducationOffering", workspaceId: "offering-1", ...over });

  it("allows instructor full access", async () => {
    vi.mocked(offeringSpaceState).mockResolvedValue({ ...OPEN_OFFERING, instructor: true, pastReader: true });
    const result = await getPageAccess("instructor", eduPage());
    expect(result).toEqual(full);
  });

  it("grants view+comment to a non-instructor lab member", async () => {
    vi.mocked(isLabMemberOrAlum).mockResolvedValue(true);
    const result = await getPageAccess("lab-member", eduPage());
    expect(result).toEqual({ canView: true, canEdit: false, canComment: true });
  });

  it("denies a complete stranger", async () => {
    const result = await getPageAccess("stranger", eduPage());
    expect(result).toEqual(denied());
  });

  it("an Edit share grants edit to an outsider", async () => {
    withShare("Edit", "outsider");
    const result = await getPageAccess("outsider", eduPage());
    expect(result.canEdit).toBe(true);
  });
});

// ── pageId overload (fetches page) ──────────────────────────────────────────
describe("pageId string overload", () => {
  it("returns denied if page not found", async () => {
    mockPrisma.page.findUnique.mockResolvedValue(null);
    const result = await getPageAccess("u1", "missing-page");
    expect(result).toEqual(denied());
    expect(mockPrisma.page.findUnique).toHaveBeenCalledWith({
      where: { id: "missing-page" },
      select: expect.objectContaining({ id: true, workspaceType: true, linkAccess: true }),
    });
  });

  it("fetches the page and computes access", async () => {
    vi.mocked(isLabMemberOrAlum).mockResolvedValue(true);
    mockPrisma.page.findUnique.mockResolvedValue(
      page({ workspaceType: "Lab", linkAccess: "LabMembers", linkPermission: "Edit" }),
    );
    const result = await getPageAccess("lab-member", "p1");
    expect(result).toEqual(full);
  });
});

describe("PAGE_ACCESS_SELECT", () => {
  it("selects exactly the columns the access computation reads", () => {
    expect(Object.keys(PAGE_ACCESS_SELECT).sort()).toEqual(
      [
        "id",
        "workspaceType",
        "workspaceId",
        "parentPageId",
        "archivedAt",
        "createdById",
        "partnerVisible",
        "profileVisible",
        "labListing",
        "linkAccess",
        "linkPermission",
        "scopeKind",
        "scopeGroupId",
        "scopePermission",
      ].sort(),
    );
  });

  it("selects every column with true", () => {
    expect(Object.values(PAGE_ACCESS_SELECT).every((v) => v === true)).toBe(true);
  });

  it("is what the by-id path selects", async () => {
    mockPrisma.page.findUnique.mockResolvedValue(null);
    await getPageAccess("u1", "page-1");
    expect(mockPrisma.page.findUnique).toHaveBeenCalledWith({
      where: { id: "page-1" },
      select: PAGE_ACCESS_SELECT,
    });
  });
});

describe("ignoreShares option", () => {
  const memberNote = (overrides: Record<string, unknown> = {}) =>
    page({ workspaceType: "Member", workspaceId: "someone-else", ...overrides });

  it("denies a note reached only by a named share", async () => {
    withShare("View");
    expect(await getPageAccess("viewer", memberNote())).toEqual({
      canView: true,
      canEdit: false,
      canComment: false,
    });
    expect(await getPageAccess("viewer", memberNote(), undefined, { ignoreShares: true })).toEqual(
      denied(),
    );
  });

  it("does not query shares on the single-page path", async () => {
    await getPageAccess("viewer", memberNote(), undefined, { ignoreShares: true });
    expect(mockPrisma.pageShare.findMany).not.toHaveBeenCalled();
  });

  it("does not query shares on the bulk path", async () => {
    const result = await getPageAccessBulk("viewer", [memberNote()], undefined, {
      ignoreShares: true,
    });
    expect(result.get("page-1")).toEqual(denied());
    expect(mockPrisma.pageShare.findMany).not.toHaveBeenCalled();
  });

  it("keeps access the workspace already gives", async () => {
    withShare("View");
    const result = await getPageAccessBulk(
      "viewer",
      [memberNote({ labListing: "Listed" })],
      undefined,
      { ignoreShares: true },
    );
    expect(result.get("page-1")?.canView).toBe(true);
  });

  it("keeps General access: a public link still grants view", async () => {
    withShare("Edit");
    const result = await getPageAccessBulk(
      "viewer",
      [memberNote({ linkAccess: "Public" })],
      undefined,
      { ignoreShares: true },
    );
    expect(result.get("page-1")).toEqual({ canView: true, canEdit: false, canComment: false });
  });

  it("keeps General access: lab-members link grants a lab member", async () => {
    vi.mocked(isLabMemberOrAlum).mockResolvedValue(true);
    const result = await getPageAccessBulk(
      "viewer",
      [page({ linkAccess: "LabMembers", linkPermission: "Edit" })],
      undefined,
      { ignoreShares: true },
    );
    expect(result.get("page-1")?.canEdit).toBe(true);
  });

  it("keeps Core's full base on a lab page", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    const result = await getPageAccessBulk("viewer", [page()], undefined, { ignoreShares: true });
    expect(result.get("page-1")).toEqual(full);
  });
});

describe("governingScopeMap", () => {
  const node = (id: string, parentPageId: string | null, scope: Record<string, unknown> = {}) => ({
    id,
    parentPageId,
    scopeKind: null,
    scopeGroupId: null,
    scopePermission: null,
    createdById: "author",
    ...scope,
  });
  const group = { scopeKind: "Group", scopeGroupId: "g1", scopePermission: "Edit" };
  const priv = { scopeKind: "Private" };

  // root
  // ├─ a (Group g1)
  // │   └─ b ── c
  // ├─ d
  // │   └─ f (Private) ── g
  // └─ (orphan e, parent not in the set)
  const tree = [
    node("root", null),
    node("a", "root", group),
    node("b", "a"),
    node("c", "b"),
    node("d", "root"),
    node("f", "d", priv),
    node("g", "f"),
    node("e", "missing-parent"),
  ];
  const expected: Record<string, string | null> = {
    root: null,
    a: "a",
    b: "a",
    c: "a",
    d: null,
    f: "f",
    g: "f",
    e: null,
  };

  it("resolves the nearest scoped ancestor, the page itself when scoped, else null", () => {
    const map = governingScopeMap(tree);
    for (const [id, governingId] of Object.entries(expected)) {
      expect(map.get(id)?.id ?? null, id).toBe(governingId);
    }
    expect(map.size).toBe(tree.length);
  });

  it("nearest scope shadows a further ancestor", () => {
    const rows = [node("top", null, group), node("mid", "top", priv), node("leaf", "mid")];
    expect(governingScopeMap(rows).get("leaf")?.id).toBe("mid");
  });

  it("returns null when a parent is missing from the rows", () => {
    expect(governingScopeMap([node("lonely", "gone")]).get("lonely")).toBeNull();
  });

  it("stops after eight ancestors, like the DB walk", () => {
    const chain = [node("n0", null, group)];
    for (let i = 1; i <= 10; i++) chain.push(node(`n${i}`, `n${i - 1}`));
    const map = governingScopeMap(chain);
    expect(map.get("n8")?.id).toBe("n0");
    expect(map.get("n9")).toBeNull();
    expect(map.get("n10")).toBeNull();
  });
});

type Share = { pageId: string; principalType: string; principalId: string; permission: string };

/** An in-memory page tree: ancestors load through page.findMany, shares through pageShare.findMany. */
function tree(rows: Array<Record<string, unknown>>, shares: Share[] = []) {
  const byId = new Map(rows.map((r) => [r.id as string, r]));
  mockPrisma.page.findMany.mockImplementation(async ({ where }: any) =>
    where.id.in.map((id: string) => byId.get(id)).filter(Boolean),
  );
  mockPrisma.pageShare.findMany.mockImplementation(async ({ where }: any) =>
    shares.filter((s) => where.pageId.in.includes(s.pageId)),
  );
  return (id: string) => byId.get(id)! as any;
}
const node = (id: string, parentPageId: string | null, over: Record<string, unknown> = {}) =>
  page({ id, parentPageId, scopeKind: null, ...over });
const share = (pageId: string, permission: string, principalType = "User", principalId = "viewer"): Share => ({
  pageId,
  principalType,
  principalId,
  permission,
});

describe("folder shares and general access reach everything inside", () => {
  beforeEach(() => {
    vi.mocked(isLabMemberOrAlum).mockResolvedValue(true);
  });
  const rows = [
    node("folder", null),
    node("sub", "folder"),
    node("doc", "sub", { createdById: "author" }),
  ];

  it("a named share on a folder reaches a child and a grandchild at the same tier", async () => {
    const get = tree(rows, [share("folder", "Edit")]);
    expect(await getPageAccess("viewer", get("sub"))).toEqual(full);
    expect(await getPageAccess("viewer", get("doc"))).toEqual(full);
  });

  it("a View share on a folder stays view-only below it", async () => {
    const get = tree(rows, [share("folder", "View")]);
    expect(await getPageAccess("viewer", get("doc"))).toEqual({ canView: true, canEdit: false, canComment: false });
  });

  it("a group share on a folder reaches the group's members", async () => {
    vi.mocked(listVisibleGroupIdsForUser).mockResolvedValue([{ id: "g1", archivedAt: null }] as any);
    const get = tree(rows, [share("folder", "Edit", "Group", "g1")]);
    expect(await getPageAccess("viewer", get("doc"))).toEqual(full);
    vi.mocked(listVisibleGroupIdsForUser).mockResolvedValue([]);
    expect(await getPageAccess("viewer", get("doc"))).toEqual(denied());
  });

  describe("general access passes down only into items set to Inherit", () => {
    const inheriting = (folder: Record<string, unknown>) => [
      node("folder", null, folder),
      node("sub", "folder", { linkAccess: "Inherit" }),
      node("doc", "sub", { linkAccess: "Inherit", createdById: "author" }),
    ];

    it("reaches a child and a grandchild at the folder's tier, for lab members only", async () => {
      const get = tree(inheriting({ linkAccess: "LabMembers", linkPermission: "Comment" }));
      expect(await getPageAccess("viewer", get("sub"))).toEqual({ canView: true, canEdit: false, canComment: true });
      expect(await getPageAccess("viewer", get("doc"))).toEqual({ canView: true, canEdit: false, canComment: true });
      vi.mocked(isLabMemberOrAlum).mockResolvedValue(false);
      expect(await getPageAccess("outsider", get("doc"))).toEqual(denied());
    });

    it("takes the nearest explicit ancestor, skipping Inherit ones", async () => {
      const get = tree([
        node("top", null, { linkAccess: "LabMembers", linkPermission: "Edit" }),
        node("mid", "top", { linkAccess: "Restricted" }),
        node("low", "mid", { linkAccess: "Inherit" }),
        node("leaf", "low", { linkAccess: "Inherit" }),
      ]);
      expect(await getPageAccess("viewer", get("leaf"))).toEqual(denied());
    });

    it("an Inherit item with no explicit ancestor uses the space default: lab-wide edit in the Lab", async () => {
      const get = tree([node("folder", null, { linkAccess: "Inherit" }), node("doc", "folder", { linkAccess: "Inherit" })]);
      expect(await getPageAccess("viewer", get("doc"))).toEqual(full);
    });

    it("an Inherit item with no explicit ancestor is Restricted outside the Lab", async () => {
      const get = tree([
        node("folder", null, { workspaceType: "Member", workspaceId: "owner", linkAccess: "Inherit" }),
        node("doc", "folder", { workspaceType: "Member", workspaceId: "owner", linkAccess: "Inherit" }),
      ]);
      expect(await getPageAccess("viewer", get("doc"))).toEqual(denied());
    });

    it("an Inherit item at the top of a Lab space uses the space default", async () => {
      const get = tree([node("doc", null, { linkAccess: "Inherit" })]);
      expect(await getPageAccess("viewer", get("doc"))).toEqual(full);
    });

    it("an explicit Restricted item under a lab-wide folder stays restricted", async () => {
      const get = tree([
        node("folder", null, { linkAccess: "LabMembers", linkPermission: "Edit" }),
        node("doc", "folder", { linkAccess: "Restricted" }),
      ]);
      expect(await getPageAccess("viewer", get("doc"))).toEqual(denied());
    });

    it("an explicit setting on the item is never overridden by the folder", async () => {
      const get = tree([
        node("folder", null, { linkAccess: "LabMembers", linkPermission: "Edit" }),
        node("doc", "folder", { linkAccess: "LabMembers", linkPermission: "View" }),
      ]);
      expect(await getPageAccess("viewer", get("doc"))).toEqual({ canView: true, canEdit: false, canComment: false });
    });

    it("follows the new folder when the item moves", async () => {
      const doc = { linkAccess: "Inherit" };
      const open = tree([node("a", null, { linkAccess: "LabMembers", linkPermission: "Edit" }), node("doc", "a", doc)]);
      expect(await getPageAccess("viewer", open("doc"))).toEqual(full);
      const closed = tree([node("b", null, { linkAccess: "Restricted" }), node("doc", "b", doc)]);
      expect(await getPageAccess("viewer", closed("doc"))).toEqual(denied());
    });

    it("an item inside a limited folder ignores Inherit and everything above the limit", async () => {
      const get = tree([
        node("above", null, { linkAccess: "LabMembers", linkPermission: "Edit" }),
        node("core", "above", { scopeKind: "Private", linkAccess: "LabMembers", linkPermission: "Edit" }),
        node("doc", "core", { linkAccess: "Inherit" }),
      ]);
      expect(await getPageAccess("viewer", get("doc"))).toEqual(denied());
    });

    it("reports Public through Inherit as general access, and Restricted inside a limit", async () => {
      const open = tree(inheriting({ linkAccess: "Public" }));
      expect(await resolvePageGeneralAccess(open("doc"))).toEqual({ linkAccess: "Public", linkPermission: "View" });
      const limited = tree([node("core", null, { scopeKind: "Private", linkAccess: "Public" }), node("doc", "core", { linkAccess: "Inherit" })]);
      expect(await resolvePageGeneralAccess(limited("doc"))).toEqual({ linkAccess: "Restricted", linkPermission: "View" });
    });

    it("a Public folder shows Inherit contents read-only to anyone", async () => {
      const get = tree(inheriting({ linkAccess: "Public" }));
      vi.mocked(isLabMemberOrAlum).mockResolvedValue(false);
      expect(await getPageAccess("anyone", get("doc"))).toEqual({ canView: true, canEdit: false, canComment: false });
    });
  });

  it("nothing on a child narrows what a folder share gives", async () => {
    const get = tree(
      [node("folder", null), node("sub", "folder", { linkAccess: "Restricted" }), node("doc", "sub", { linkAccess: "Restricted" })],
      [share("folder", "Edit")],
    );
    expect(await getPageAccess("viewer", get("doc"))).toEqual(full);
    expect(await getPageAccess("viewer", get("sub"))).toEqual(full);
  });

  it("a child's own share adds to the folder's, taking the higher tier", async () => {
    const get = tree(rows, [share("folder", "View"), share("doc", "Edit")]);
    expect(await getPageAccess("viewer", get("doc"))).toEqual(full);
    expect(await getPageAccess("viewer", get("sub"))).toEqual({ canView: true, canEdit: false, canComment: false });
  });

  it("someone with no share and no link stays out", async () => {
    const get = tree(rows);
    expect(await getPageAccess("viewer", get("doc"))).toEqual(denied());
  });

  it("a share on a sibling folder does not reach", async () => {
    const get = tree([...rows, node("other", null)], [share("other", "Edit")]);
    expect(await getPageAccess("viewer", get("doc"))).toEqual(denied());
  });

  it("stops looking after the depth cap", async () => {
    const chain = [node("n0", null)];
    for (let i = 1; i <= 10; i++) chain.push(node(`n${i}`, `n${i - 1}`));
    const reaches = async (sharedOn: string) => {
      const get = tree(chain, [share(sharedOn, "Edit")]);
      return (await getPageAccess("viewer", get("n10"))).canEdit;
    };
    expect(await reaches("n2")).toBe(true);
    expect(await reaches("n1")).toBe(false);
    expect(await reaches("n0")).toBe(false);
  });
});

describe("Core workspace", () => {
  const coreRows = [
    node("root", null, { workspaceType: "Core", scopeKind: "Private", createdById: "system" }),
    node("hiring", "root", { workspaceType: "Core", createdById: "founder" }),
    node("rubric", "hiring", { workspaceType: "Core", createdById: "author" }),
    node("loose", null, { workspaceType: "Core", createdById: "author" }),
  ];

  it("gives Core and Admin full access to everything in the workspace, shared or not", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    const get = tree(coreRows);
    for (const id of ["root", "hiring", "rubric", "loose"]) expect(await getPageAccess("core-user", get(id)), id).toEqual(full);
  });

  it("denies a lab member everywhere in Core, including the folder inside the limited root", async () => {
    vi.mocked(isLabMemberOrAlum).mockResolvedValue(true);
    const get = tree(coreRows);
    for (const id of ["root", "hiring", "rubric", "loose"]) expect(await getPageAccess("lab-member", get(id)), id).toEqual(denied());
  });

  it("denies an alum, and a creator who is no longer Core, without a share", async () => {
    vi.mocked(isLabMemberOrAlum).mockResolvedValue(true);
    const get = tree(coreRows);
    expect(await getPageAccess("alum", get("rubric"))).toEqual(denied());
    expect(await getPageAccess("author", get("rubric"))).toEqual(denied());
    expect(await getPageAccess("author", get("loose"))).toEqual(denied());
  });

  it("is closed by default: a Core doc with no general access set is not open to the lab", async () => {
    vi.mocked(isLabMemberOrAlum).mockResolvedValue(true);
    const get = tree([node("loose", null, { workspaceType: "Core", linkAccess: "Inherit", linkPermission: "View" })]);
    expect(await getPageAccess("lab-member", get("loose"))).toEqual(denied());
  });

  it("lets a person who is not Core in through a named share on a doc, and only that doc", async () => {
    vi.mocked(isLabMemberOrAlum).mockResolvedValue(true);
    const get = tree(coreRows, [share("rubric", "Comment")]);
    expect(await getPageAccess("viewer", get("rubric"))).toEqual({ canView: true, canEdit: false, canComment: true });
    expect(await getPageAccess("viewer", get("hiring"))).toEqual(denied());
    expect(await getPageAccess("viewer", get("loose"))).toEqual(denied());
  });

  it("lets a named Edit share on the Hiring folder reach what is inside it", async () => {
    vi.mocked(isLabMemberOrAlum).mockResolvedValue(true);
    const get = tree(coreRows, [share("hiring", "Edit")]);
    expect(await getPageAccess("viewer", get("rubric"))).toEqual(full);
    expect(await getPageAccess("viewer", get("root"))).toEqual(denied());
  });

  it("lets a non-Core person named on the limited Core root into the whole workspace under it", async () => {
    const get = tree(coreRows, [share("root", "View")]);
    expect(await getPageAccess("viewer", get("rubric"))).toEqual({ canView: true, canEdit: false, canComment: false });
  });

  it("reports the workspace and a Core viewer's sources", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    const get = tree(coreRows);
    const result = await getPageAccess("core-user", get("rubric"), undefined, { withSources: true });
    expect(result).toMatchObject({ canView: true, canEdit: true });
    expect(result.sources?.[0]).toMatchObject({ principal: { type: "space" }, from: "space", permission: "Edit" });
  });

  it("denies a trashed Core page to everyone but the trash view", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    const trashed = { ...tree(coreRows)("rubric"), archivedAt: new Date() };
    expect(await getPageAccess("core-user", trashed)).toEqual(denied());
    expect(await getPageAccess("core-user", trashed, undefined, { includeArchived: true })).toMatchObject(full);
  });
});

describe("limited folders", () => {
  beforeEach(() => {
    vi.mocked(isLabMemberOrAlum).mockResolvedValue(true);
  });
  const rows = [
    node("above", null, { linkAccess: "LabMembers", linkPermission: "Edit" }),
    node("core", "above", { scopeKind: "Private", createdById: "system" }),
    node("child", "core", { linkAccess: "LabMembers", linkPermission: "Edit", createdById: "author" }),
    node("grand", "child", { createdById: "author" }),
  ];

  it("keeps a lab member out of a limited folder and everything in it", async () => {
    const get = tree(rows, [share("above", "Edit")]);
    for (const id of ["core", "child", "grand"]) expect(await getPageAccess("viewer", get(id)), id).toEqual(denied());
  });

  it("ignores a child's own general access inside the limited folder", async () => {
    const get = tree(rows);
    expect(await getPageAccess("viewer", get("child"))).toEqual(denied());
  });

  it("lets someone named on the limited folder into its children and grandchildren", async () => {
    const get = tree(rows, [share("core", "Edit")]);
    for (const id of ["core", "child", "grand"]) expect(await getPageAccess("viewer", get(id)), id).toEqual(full);
  });

  it("lets a group member in through a group named on the limited folder", async () => {
    vi.mocked(listVisibleGroupIdsForUser).mockResolvedValue([{ id: "g-core", archivedAt: null }] as any);
    const get = tree(rows, [share("core", "Edit", "Group", "g-core")]);
    expect(await getPageAccess("viewer", get("grand"))).toEqual(full);
    expect(await getPageAccess("someone-else", get("grand"))).toEqual(full);
    vi.mocked(listVisibleGroupIdsForUser).mockResolvedValue([]);
    expect(await getPageAccess("outsider", get("grand"))).toEqual(denied());
  });

  it("still lets a named share on a descendant add", async () => {
    const get = tree(rows, [share("grand", "Comment")]);
    expect(await getPageAccess("viewer", get("grand"))).toEqual({ canView: true, canEdit: false, canComment: true });
    expect(await getPageAccess("viewer", get("child"))).toEqual(denied());
  });

  it("gives Core and Admin full access to a limited folder and everything inside, with no share", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    const get = tree(rows);
    for (const id of ["core", "child", "grand"]) expect(await getPageAccess("core-user", get(id)), id).toEqual(full);
  });

  it("gives a lab member who is not Core nothing in the folder, however the item is set", async () => {
    const get = tree(rows);
    for (const id of ["core", "child", "grand"]) expect(await getPageAccess("lab-member", get(id)), id).toEqual(denied());
  });

  it("still keeps Core out of someone else's My Drive note", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    const get = tree([node("n", null, { workspaceType: "Member", workspaceId: "owner" })]);
    expect(await getPageAccess("core-user", get("n"))).toEqual(denied());
  });

  it("keeps Core out of a note inside a limited personal folder too", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    const get = tree([
      node("f", null, { workspaceType: "Member", workspaceId: "owner", scopeKind: "Private" }),
      node("n", "f", { workspaceType: "Member", workspaceId: "owner" }),
    ]);
    expect(await getPageAccess("core-user", get("n"))).toEqual(denied());
  });

  it("lets the creator keep their own item", async () => {
    const get = tree(rows);
    expect(await getPageAccess("author", get("grand"))).toEqual(full);
  });

  it("ignores the limited folder's own general access", async () => {
    const get = tree([node("core", null, { scopeKind: "Private", linkAccess: "LabMembers", linkPermission: "Edit" })]);
    expect(await getPageAccess("viewer", get("core"))).toEqual(denied());
  });

  it("gives access back the moment the item leaves: its own general access applies again", async () => {
    const moved = { ...rows[2] };
    const inside = tree(rows);
    expect(await getPageAccess("viewer", inside("child"))).toEqual(denied());
    const outside = tree([node("elsewhere", null), { ...moved, parentPageId: "elsewhere" }]);
    expect(await getPageAccess("viewer", outside("child"))).toEqual(full);
  });

  it("gives access back when the limit is removed", async () => {
    const lifted = tree([rows[0], { ...rows[1], scopeKind: null }, rows[2], rows[3]]);
    expect(await getPageAccess("viewer", lifted("child"))).toEqual(full);
  });

  it("stops at the limit: shares and general access above it never apply", async () => {
    const get = tree(rows, [share("above", "Edit"), share("core", "View")]);
    expect(await getPageAccess("viewer", get("grand"))).toEqual({ canView: true, canEdit: false, canComment: false });
  });
});

describe("access sources", () => {
  beforeEach(() => {
    vi.mocked(isLabMemberOrAlum).mockResolvedValue(true);
  });

  it("are left off unless asked for", async () => {
    const get = tree([node("folder", null), node("doc", "folder")], [share("folder", "Edit")]);
    expect(await getPageAccess("viewer", get("doc"))).not.toHaveProperty("sources");
    expect(await getPageAccess("viewer", get("doc"))).not.toHaveProperty("limited");
  });

  it("names the space, a folder share, a direct share and a link", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    const get = tree(
      [
        node("folder", null, { title: "Research" }),
        node("doc", "folder", { linkAccess: "LabMembers", linkPermission: "Comment" }),
      ],
      [share("folder", "View"), share("doc", "Edit")],
    );
    const result = await getPageAccess("viewer", get("doc"), undefined, { withSources: true });
    expect(result.limited).toBe(false);
    expect(result.sources).toEqual([
      { principal: { type: "space" }, permission: "Edit", from: "space" },
      { principal: { type: "user", id: "viewer" }, permission: "Edit", from: "direct" },
      { principal: { type: "user", id: "viewer" }, permission: "View", from: "folder", folderId: "folder", folderTitle: "Research" },
      { principal: { type: "link", linkAccess: "LabMembers" }, permission: "Comment", from: "direct" },
    ]);
    expect(result.generalAccess).toEqual({ linkAccess: "LabMembers", linkPermission: "Comment" });
  });

  it("names a group principal and the folder it came from", async () => {
    vi.mocked(listVisibleGroupIdsForUser).mockResolvedValue([{ id: "g1", archivedAt: null }] as any);
    const get = tree([node("folder", null, { title: "Bike Share" }), node("doc", "folder")], [share("folder", "Edit", "Group", "g1")]);
    const result = await getPageAccess("viewer", get("doc"), undefined, { withSources: true });
    expect(result.sources).toEqual([
      { principal: { type: "group", id: "g1" }, permission: "Edit", from: "folder", folderId: "folder", folderTitle: "Bike Share" },
    ]);
  });

  it("reports a limited folder and leaves out ignored general access", async () => {
    const get = tree(
      [node("core", null, { scopeKind: "Private", title: "Core" }), node("doc", "core", { linkAccess: "LabMembers" })],
      [share("core", "Edit")],
    );
    const result = await getPageAccess("viewer", get("doc"), undefined, { withSources: true });
    expect(result.limited).toBe(true);
    expect(result.sources).toEqual([
      { principal: { type: "user", id: "viewer" }, permission: "Edit", from: "folder", folderId: "core", folderTitle: "Core" },
    ]);
  });
});

describe("bulk access cost", () => {
  beforeEach(() => {
    vi.mocked(isLabMemberOrAlum).mockResolvedValue(true);
  });

  it("loads ancestors one level per query and shares once, whatever the page count", async () => {
    const rows = [node("a", null), node("b", "a"), node("c", "b")];
    for (let i = 0; i < 40; i++) rows.push(node(`doc${i}`, i % 2 ? "c" : "b"));
    const get = tree(rows, [share("a", "Edit")]);
    const docs = rows.slice(3).map((r) => get(r.id as string));
    const result = await getPageAccessBulk("viewer", docs);
    expect(docs.every((d) => result.get(d.id as string)?.canEdit)).toBe(true);
    expect(mockPrisma.page.findMany).toHaveBeenCalledTimes(2);
    expect(mockPrisma.pageShare.findMany).toHaveBeenCalledTimes(1);
  });

  it("agrees with the single-page answer for every page", async () => {
    const rows = [node("a", null, { scopeKind: "Private" }), node("b", "a"), node("c", "b"), node("d", null), node("e", "d")];
    const get = tree(rows, [share("a", "Comment"), share("e", "Edit")]);
    const pages = rows.map((r) => get(r.id as string));
    const bulk = await getPageAccessBulk("viewer", pages);
    for (const p of pages) expect(bulk.get(p.id as string), p.id as string).toEqual(await getPageAccess("viewer", p));
  });

  it("makes no ancestor query for ancestors the caller already holds", async () => {
    const rows = [node("a", null, { scopeKind: "Private" }), node("b", "a"), node("c", "b")];
    const get = tree(rows, [share("a", "Edit")]);
    const result = await getPageAccessBulk("viewer", [get("c")], undefined, undefined, layerRowsById(rows as any));
    expect(result.get("c")).toEqual(full);
    expect(mockPrisma.page.findMany).not.toHaveBeenCalled();
  });

  it("fetches an ancestor missing from the rows it was handed", async () => {
    const rows = [node("a", null, { scopeKind: "Private" }), node("b", "a"), node("c", "b")];
    const get = tree(rows);
    const result = await getPageAccessBulk("viewer", [get("c")], undefined, undefined, layerRowsById([rows[2]] as any));
    expect(result.get("c")).toEqual(denied());
    expect(mockPrisma.page.findMany).toHaveBeenCalled();
  });

  it("queries nothing for archived pages", async () => {
    const result = await getPageAccessBulk("viewer", [node("a", "b", { archivedAt: new Date() })]);
    expect(result.get("a")).toEqual(denied());
    expect(mockPrisma.pageShare.findMany).not.toHaveBeenCalled();
    expect(mockPrisma.page.findMany).not.toHaveBeenCalled();
  });
});

describe("notebook tabs inherit from the notebook", () => {
  const notebook = node("nb1", null, { kind: "Notebook" });
  const tab = (over: Record<string, unknown> = {}) => node("tab1", "nb1", over);

  it.each([
    ["View", { canView: true, canEdit: false, canComment: false }],
    ["Comment", { canView: true, canEdit: false, canComment: true }],
    ["Edit", full],
  ])("a %s share on the notebook gives the same tier on the tab", async (permission, expected) => {
    const get = tree([notebook, tab()], [share("nb1", permission)]);
    expect(await getPageAccess("viewer", get("tab1"))).toEqual(expected);
  });

  it("a Group share on the notebook reaches the tab for a group member only", async () => {
    const get = tree([notebook, tab()], [share("nb1", "Edit", "Group", "g1")]);
    expect(await getPageAccess("viewer", get("tab1"))).toEqual(denied());
    vi.mocked(listVisibleGroupIdsForUser).mockResolvedValue([{ id: "g1", archivedAt: null }] as any);
    expect(await getPageAccess("viewer", get("tab1"))).toEqual(full);
  });

  it("the tab's own share and the notebook's share combine to the higher tier", async () => {
    let get = tree([notebook, tab()], [share("nb1", "Edit"), share("tab1", "View")]);
    expect(await getPageAccess("viewer", get("tab1"))).toEqual(full);
    get = tree([notebook, tab()], [share("nb1", "View"), share("tab1", "Comment")]);
    expect(await getPageAccess("viewer", get("tab1"))).toEqual({ canView: true, canEdit: false, canComment: true });
  });

  it("a tab does not inherit from a different notebook", async () => {
    const get = tree([notebook, node("nb2", null, { kind: "Notebook" }), tab({ parentPageId: "nb2" })], [share("nb1", "Edit")]);
    expect(await getPageAccess("viewer", get("tab1"))).toEqual(denied());
  });

  it("ignoreShares skips the shares lookup", async () => {
    const get = tree([notebook, tab()], [share("nb1", "Edit")]);
    expect(await getPageAccess("viewer", get("tab1"), undefined, { ignoreShares: true })).toEqual(denied());
    expect(mockPrisma.pageShare.findMany).not.toHaveBeenCalled();
  });
});

// ── Ended spaces and earlier terms ───────────────────────────────────────────
describe("ended project and course spaces", () => {
  const view = { canView: true, canEdit: false, canComment: true };
  const projectPage = (over: Record<string, unknown> = {}) =>
    page({ workspaceType: "Project", workspaceId: "proj-1", ...over });
  const eduPage = (over: Record<string, unknown> = {}) =>
    page({ workspaceType: "EducationOffering", workspaceId: "offering-1", ...over });
  const archivedProject = { archived: true, earlierOnly: false, pastReader: false };

  it("lets a team member from any term view an archived project, not edit it", async () => {
    vi.mocked(projectSpaceState).mockResolvedValue({ ...archivedProject, pastReader: true });
    vi.mocked(isProjectMember).mockResolvedValue(true);
    expect(await getPageAccess("member", projectPage())).toEqual(view);
  });

  it("lets a term's PI view an archived project when they are not otherwise on it", async () => {
    vi.mocked(projectSpaceState).mockResolvedValue({ ...archivedProject, pastReader: true });
    expect(await getPageAccess("pi", projectPage())).toEqual(view);
  });

  it("keeps full access for Core and Admin on an archived project", async () => {
    vi.mocked(projectSpaceState).mockResolvedValue(archivedProject);
    vi.mocked(isCore).mockResolvedValue(true);
    expect(await getPageAccess("core", projectPage())).toEqual(full);
  });

  it("keeps edit shares from editing an archived project", async () => {
    vi.mocked(projectSpaceState).mockResolvedValue(archivedProject);
    withShare("Edit", "outsider");
    const result = await getPageAccess("outsider", projectPage());
    expect(result.canView).toBe(true);
    expect(result.canEdit).toBe(false);
  });

  it("keeps a limited folder in an archived project editable for Core and read-only for its creator", async () => {
    vi.mocked(projectSpaceState).mockResolvedValue(archivedProject);
    expect(await getPageAccess("maker", projectPage({ scopeKind: "Private", createdById: "maker" }))).toEqual(view);
    vi.mocked(isCore).mockResolvedValue(true);
    const result = await getPageAccess("core", projectPage({ scopeKind: "Private" }));
    expect(result).toEqual(full);
  });

  it("keeps lab members' view of an archived project, as before", async () => {
    vi.mocked(projectSpaceState).mockResolvedValue(archivedProject);
    vi.mocked(isLabMemberOrAlum).mockResolvedValue(true);
    expect(await getPageAccess("lab-member", projectPage())).toEqual(view);
  });

  it("denies a stranger on an archived project", async () => {
    vi.mocked(projectSpaceState).mockResolvedValue(archivedProject);
    expect(await getPageAccess("stranger", projectPage())).toEqual(denied());
  });

  it("gives people from an earlier term of an active project view only", async () => {
    vi.mocked(projectSpaceState).mockResolvedValue({ archived: false, earlierOnly: true, pastReader: true });
    vi.mocked(isProjectMember).mockResolvedValue(true);
    expect(await getPageAccess("earlier", projectPage())).toEqual(view);
  });

  it("keeps edit for the current team and for Core on an active project", async () => {
    vi.mocked(isProjectMember).mockResolvedValue(true);
    expect(await getPageAccess("current", projectPage())).toEqual(full);
    vi.mocked(isProjectMember).mockResolvedValue(false);
    vi.mocked(isCore).mockResolvedValue(true);
    expect(await getPageAccess("core", projectPage())).toEqual(full);
  });

  it("lets approved applicants and instructors view an archived course, not edit it", async () => {
    vi.mocked(offeringSpaceState).mockResolvedValue({ archived: true, pastReader: true, instructor: false });
    expect(await getPageAccess("student", eduPage())).toEqual(view);
    vi.mocked(offeringSpaceState).mockResolvedValue({ archived: true, pastReader: true, instructor: true });
    expect(await getPageAccess("instructor", eduPage())).toEqual(view);
  });

  it("keeps full access for Core on an archived course", async () => {
    vi.mocked(offeringSpaceState).mockResolvedValue({ archived: true, pastReader: false, instructor: false });
    vi.mocked(isCore).mockResolvedValue(true);
    expect(await getPageAccess("core", eduPage())).toEqual(full);
  });

  it("keeps lab members' view of an archived course and denies strangers", async () => {
    vi.mocked(offeringSpaceState).mockResolvedValue({ archived: true, pastReader: false, instructor: false });
    vi.mocked(isLabMemberOrAlum).mockResolvedValue(true);
    expect(await getPageAccess("lab-member", eduPage())).toEqual(view);
    vi.mocked(isLabMemberOrAlum).mockResolvedValue(false);
    expect(await getPageAccess("stranger", eduPage())).toEqual(denied());
  });
});

describe("admittedByOwnSharing", () => {
  const form = (over: Record<string, unknown> = {}) =>
    page({ id: "form", parentPageId: "core", scopeKind: null, workspaceType: "Core", linkAccess: "LabMembers", ...over });

  it("admits a lab member through the page's own Members access inside a limited folder", async () => {
    vi.mocked(isLabMemberOrAlum).mockResolvedValue(true);
    const get = tree([node("core", null, { workspaceType: "Core", scopeKind: "Private" }), form()]);
    expect(await getPageAccess("viewer", get("form"))).toEqual(denied());
    expect(await admittedByOwnSharing("viewer", get("form"))).toBe(true);
  });

  it("refuses someone outside the lab on a Members page", async () => {
    expect(await admittedByOwnSharing("viewer", form())).toBe(false);
  });

  it("admits any signed-in account on a SignedIn page", async () => {
    expect(await admittedByOwnSharing("viewer", form({ linkAccess: "SignedIn" }))).toBe(true);
  });

  it("refuses everyone on a Restricted or Inherit page with no share on it", async () => {
    vi.mocked(isLabMemberOrAlum).mockResolvedValue(true);
    expect(await admittedByOwnSharing("viewer", form({ linkAccess: "Restricted" }))).toBe(false);
    expect(await admittedByOwnSharing("viewer", form({ linkAccess: "Inherit" }))).toBe(false);
  });

  it("admits a person or group named on the page itself", async () => {
    vi.mocked(listVisibleGroupIdsForUser).mockResolvedValue([{ id: "g1", archivedAt: null }] as any);
    mockPrisma.pageShare.findFirst.mockResolvedValue({ id: "s1" });
    expect(await admittedByOwnSharing("viewer", form({ linkAccess: "Restricted" }))).toBe(true);
    expect(mockPrisma.pageShare.findFirst).toHaveBeenCalledWith({
      where: {
        pageId: "form",
        OR: [
          { principalType: "User", principalId: "viewer" },
          { principalType: "Group", principalId: { in: ["g1"] } },
        ],
      },
      select: { id: true },
    });
  });
});
