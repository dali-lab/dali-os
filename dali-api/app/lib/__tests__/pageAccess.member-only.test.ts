import { beforeEach, describe, expect, it, vi } from "vitest";

type Query = { where?: Record<string, unknown> } | undefined;
const h = vi.hoisted(() => ({ handlers: new Map<string, (args: Query) => unknown>() }));

vi.mock("~/lib/db.server", () => {
  const fallback = (method: string) => (method === "findMany" ? [] : method === "count" ? 0 : null);
  const models = new Map<string, object>();
  const model = (name: string) => {
    if (!models.has(name)) {
      models.set(
        name,
        new Proxy({}, { get: (_t, method) => async (args: Query) => (h.handlers.get(`${name}.${String(method)}`) ?? (() => fallback(String(method))))(args) }),
      );
    }
    return models.get(name);
  };
  return { prisma: new Proxy({}, { get: (_t, name) => model(String(name)) }) };
});
vi.mock("~/lib/reference-cache.server", () => ({ cachedTerms: async () => [], cachedGroupDefinitions: async () => [] }));
vi.mock("~/partners/lib/partner-access", () => ({
  partnerHasProjectAccess: async () => false,
  partnerOrgIdsForUser: async () => [],
}));

import { runWithoutElevatedRoles } from "~/lib/elevated-roles.server";
import { getPageAccess } from "~/lib/pageAccess.server";

const on = (key: string, fn: (args: Query) => unknown) => h.handlers.set(key, fn);

const FULL = { canView: true, canEdit: true, canComment: true };
const VIEW_COMMENT = { canView: true, canEdit: false, canComment: true };
const DENIED = { canView: false, canEdit: false, canComment: false };

function page(overrides: Record<string, unknown>) {
  return {
    id: "page-1",
    workspaceType: "Lab",
    workspaceId: null,
    parentPageId: null,
    archivedAt: null,
    createdById: null,
    partnerVisible: false,
    profileVisible: false,
    labListing: "None",
    linkAccess: "Restricted",
    linkPermission: "View",
    scopeKind: null,
    scopeGroupId: null,
    scopePermission: null,
    ...overrides,
  } as never;
}

const group = (id: string, dynamicQuery: string) => ({
  id,
  name: id,
  type: "Dynamic",
  dynamicQuery,
  staticMemberIds: [],
  systemKey: null,
  archivedAt: null,
  boundTermIds: [],
});

const both = async (target: ReturnType<typeof page>) => ({
  asOwner: await getPageAccess("u1", target, new Request("http://x/documents/page-1")),
  asKey: await runWithoutElevatedRoles(() => getPageAccess("u1", target, new Request("http://x/api/v1/tools/read_page"))),
});

beforeEach(() => {
  h.handlers.clear();
  on("term.findFirst", () => ({ id: "t1", sortKey: 1 }));
  on("dALIMember.findUnique", () => ({ id: "m1" }));
  on("groupDefinition.findMany", () => [group("g-core", "core"), group("g-hiring", "hiring"), group("g-mentors", "mentors")]);
});

describe("page access for a member-only caller", () => {
  it("drops what a Core member gets from the Core drive's share with the Core group", async () => {
    on("coreAssignment.findFirst", () => ({ id: "c1" }));
    on("coreAssignment.findMany", () => [{ termId: "t1" }]);
    on("pageShare.findMany", () => [{ pageId: "page-1", principalType: "Group", principalId: "g-core", permission: "Edit" }]);
    const { asOwner, asKey } = await both(page({ workspaceType: "Core" }));
    expect(asOwner).toEqual(FULL);
    expect(asKey).toEqual(DENIED);
  });

  it("drops shares with the Hiring and Mentors groups for a reviewer who mentors", async () => {
    on("cycleReviewer.findMany", () => [{ id: "r1" }]);
    on("projectAssignment.findFirst", (args) => (args?.where?.level === "P3" ? { id: "pa1" } : null));
    on("pageShare.findMany", () => [
      { pageId: "page-1", principalType: "Group", principalId: "g-hiring", permission: "View" },
      { pageId: "page-1", principalType: "Group", principalId: "g-mentors", permission: "View" },
    ]);
    const { asOwner, asKey } = await both(page({}));
    expect(asOwner.canView).toBe(true);
    expect(asKey).toEqual(DENIED);
  });

  it("reads a course space as a lab member, not as its instructor", async () => {
    on("educationOffering.findUnique", () => ({ status: "Published", instructors: [{ id: "i1" }], applications: [] }));
    const { asOwner, asKey } = await both(page({ workspaceType: "EducationOffering", workspaceId: "o1" }));
    expect(asOwner).toEqual(FULL);
    expect(asKey).toEqual(VIEW_COMMENT);
  });

  it("keeps the owner's own pages, project spaces and shares made to them by name", async () => {
    expect((await both(page({ createdById: "u1" }))).asKey).toEqual(FULL);
    expect((await both(page({ workspaceType: "Member", workspaceId: "u1" }))).asKey).toEqual(FULL);

    on("projectAssignment.findFirst", () => ({ id: "pa1" }));
    on("project.findUnique", () => ({ status: "Active", assignments: [{ term: { endDate: new Date(Date.now() + 86_400_000) } }], projectTerms: [] }));
    expect((await both(page({ workspaceType: "Project", workspaceId: "p1" }))).asKey).toEqual(FULL);

    on("pageShare.findMany", () => [{ pageId: "page-1", principalType: "User", principalId: "u1", permission: "Comment" }]);
    expect((await both(page({ workspaceType: "Core" }))).asKey).toEqual(VIEW_COMMENT);
  });
});
