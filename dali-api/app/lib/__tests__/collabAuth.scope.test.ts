import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    page: { findUnique: vi.fn(), findFirst: vi.fn(), findMany: vi.fn() },
    pageShare: { findMany: vi.fn() },
    instructorAssignment: { findFirst: vi.fn() },
    educationOffering: { findUnique: vi.fn() },
    educationApplication: { findFirst: vi.fn() },
  },
}));

vi.mock("~/lib/roles", () => ({
  isDomainLead: vi.fn().mockResolvedValue(false),
  isCore: vi.fn().mockResolvedValue(false),
  isProjectMember: vi.fn().mockResolvedValue(false),
  isLabMemberOrAlum: vi.fn().mockResolvedValue(true),
}));

vi.mock("~/partners/lib/partner-access", () => ({
  partnerHasProjectAccess: vi.fn().mockResolvedValue(false),
}));

vi.mock("~/hiring/lib/confidentiality", () => ({
  confidentialityCleared: vi.fn(),
  getCycleConfidentialityState: vi.fn(),
}));

vi.mock("~/lib/groups.server", () => ({
  listVisibleGroupIdsForUser: vi.fn().mockResolvedValue([]),
}));

import { prisma } from "~/lib/db.server";
import { isCore, isLabMemberOrAlum } from "~/lib/roles";
import { listVisibleGroupIdsForUser } from "~/lib/groups.server";
import { authorizeCollabDoc } from "../collabAuth.server";

const mockPrisma = prisma as any;

const GROUP = "g-design";
const FOLDER_ID = "design-root";

type Row = Record<string, unknown>;

/** The Prisma mock answers findUnique from a table keyed by page id and honours `select`. */
function seedPages(rows: Row[], shares: Array<Record<string, unknown>> = []) {
  mockPrisma.page.findMany.mockImplementation(async ({ where }: { where: { id: { in: string[] } } }) =>
    rows.filter((r) => where.id.in.includes(r.id as string)),
  );
  mockPrisma.pageShare.findMany.mockImplementation(async ({ where }: { where: { pageId: { in: string[] } } }) =>
    shares.filter((s) => where.pageId.in.includes(s.pageId as string)),
  );
  mockPrisma.page.findUnique.mockImplementation(
    async ({ where, select }: { where: { id: string }; select: Record<string, true> }) => {
      const row = rows.find((r) => r.id === where.id);
      if (!row) return null;
      return Object.fromEntries(Object.keys(select).map((k) => [k, row[k] ?? null]));
    },
  );
}

function limitedFolder(): Row {
  return {
    id: FOLDER_ID,
    workspaceType: "Lab",
    workspaceId: null,
    parentPageId: null,
    archivedAt: null,
    scopeKind: "Private",
    createdById: "someone-else",
    linkAccess: "Restricted",
  };
}

const groupShare = (permission: "View" | "Edit"): Row => ({
  pageId: FOLDER_ID,
  principalType: "Group",
  principalId: GROUP,
  permission,
});

function childPage(id: string, kind: "doc" | "whiteboard"): Row {
  return {
    id,
    kind,
    workspaceType: "Lab",
    workspaceId: null,
    parentPageId: FOLDER_ID,
    archivedAt: null,
    scopeKind: null,
    createdById: "someone-else",
    linkAccess: "Restricted",
    linkPermission: "View",
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(isCore).mockResolvedValue(false);
  vi.mocked(isLabMemberOrAlum).mockResolvedValue(true);
  vi.mocked(listVisibleGroupIdsForUser).mockResolvedValue([]);
  mockPrisma.pageShare.findMany.mockResolvedValue([]);
  mockPrisma.page.findFirst.mockResolvedValue(null);
  mockPrisma.page.findMany.mockResolvedValue([]);
});

describe.each([
  { label: "doc", name: "doc:child:body", kind: "doc" as const },
  { label: "whiteboard", name: "whiteboard:child:canvas", kind: "whiteboard" as const },
])("$label under a limited folder shared with a group", ({ name, kind }) => {
  const inGroup = (id: string) =>
    vi
      .mocked(listVisibleGroupIdsForUser)
      .mockImplementation((async (user: string) => (user === id ? [{ id: GROUP, archivedAt: null }] : [])) as never);

  it("admits a group member read-write when the group has Edit", async () => {
    inGroup("design-member");
    seedPages([limitedFolder(), childPage("child", kind)], [groupShare("Edit")]);
    expect(await authorizeCollabDoc("design-member", name)).toEqual({ allowed: true, readOnly: false });
  });

  it("admits a group member read-only when the group has View", async () => {
    inGroup("design-member");
    seedPages([limitedFolder(), childPage("child", kind)], [groupShare("View")]);
    expect(await authorizeCollabDoc("design-member", name)).toEqual({ allowed: true, readOnly: true });
  });

  it("denies a lab member outside the group", async () => {
    inGroup("design-member");
    seedPages([limitedFolder(), childPage("child", kind)], [groupShare("Edit")]);
    expect(await authorizeCollabDoc("other-lab-member", name)).toMatchObject({ allowed: false });
  });

  it("denies a non-member without a lab role", async () => {
    vi.mocked(isLabMemberOrAlum).mockResolvedValue(false);
    seedPages([limitedFolder(), childPage("child", kind)], [groupShare("Edit")]);
    expect(await authorizeCollabDoc("outsider", name)).toMatchObject({ allowed: false });
  });

  it("ignores the child's own lab-wide general access inside the limited folder", async () => {
    seedPages([limitedFolder(), { ...childPage("child", kind), linkAccess: "LabMembers", linkPermission: "Edit" }], [groupShare("Edit")]);
    expect(await authorizeCollabDoc("other-lab-member", name)).toMatchObject({ allowed: false });
  });
});
