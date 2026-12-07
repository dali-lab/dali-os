import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => {
  const model = (...names: string[]) => Object.fromEntries(names.map((n) => [n, vi.fn()]));
  return {
    prisma: {
      page: model("findUnique", "update", "create", "delete"),
      projectFile: model("findUnique", "update"),
      pageShare: model("findMany", "create", "delete"),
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
vi.mock("~/lib/groups.server", () => ({ resolveGroupMembers: vi.fn() }));
vi.mock("~/lib/roles", () => ({ currentTerm: vi.fn() }));
vi.mock("~/drive/lib/page-ancestry.server", () => ({ loadAncestorChains: vi.fn() }));
vi.mock("~/drive/lib/drive-items.server", () => ({
  driveOf: (r: { workspaceType: string; workspaceId: string | null }) => ({ workspaceType: r.workspaceType, workspaceId: r.workspaceId }),
  fileDrive: (f: { projectId: string | null; workspaceType: string | null; workspaceId: string | null }) =>
    f.projectId ? { workspaceType: "Project", workspaceId: f.projectId } : { workspaceType: f.workspaceType ?? "Lab", workspaceId: f.workspaceId },
}));

import { prisma } from "~/lib/db.server";
import { getPageAccess } from "~/lib/pageAccess.server";
import { resolveGroupMembers } from "~/lib/groups.server";
import { currentTerm } from "~/lib/roles";
import { loadAncestorChains } from "~/drive/lib/page-ancestry.server";
import { previewMoveAccess } from "~/drive/lib/access-change.server";

const db = prisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;

const layer = (over: Record<string, unknown>) => ({
  id: "x",
  title: "x",
  parentPageId: null,
  scopeKind: null,
  archivedAt: null,
  workspaceType: "Lab",
  workspaceId: null,
  kind: "Folder",
  linkAccess: "Inherit",
  linkPermission: "View",
  ...over,
});

const page = (over: Record<string, unknown> = {}) => ({
  workspaceType: "Project",
  workspaceId: "tm",
  parentPageId: null,
  createdById: "me",
  linkAccess: "Inherit",
  scopeKind: null,
  ...over,
});

function seed({ itemPage = page(), destChain = [] as unknown[], shares = [] as unknown[] } = {}) {
  db.page.findUnique.mockResolvedValue(itemPage);
  vi.mocked(loadAncestorChains).mockImplementation((async (ids: string[]) => new Map(ids.map((id) => [id, destChain]))) as never);
  db.pageShare.findMany.mockResolvedValue(shares);
  db.user.findMany.mockResolvedValue([{ id: "mary", firstName: "Mary", lastName: "Reed" }]);
  db.groupDefinition.findMany.mockResolvedValue([]);
  db.project.findMany.mockImplementation(async ({ where }: { where: { id: { in: string[] } } }) =>
    where.id.in.map((id) => ({ id, name: id === "tm" ? "Tutor Match" : "Bike Share" })),
  );
  db.educationOffering.findMany.mockResolvedValue([]);
  db.projectAssignment.count.mockImplementation(async ({ where }: { where: { projectId: string } }) => (where.projectId === "tm" ? 5 : 7));
  db.instructorAssignment.count.mockResolvedValue(0);
}

const run = (target: { folderId: string | null; drive?: { workspaceType: "Lab" | "Project" | "Member"; workspaceId: string | null } | null }) =>
  previewMoveAccess({ items: [{ type: "page", id: "p1" }], target, userId: "me" });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getPageAccess).mockResolvedValue({ canView: true, canEdit: true, canComment: true });
  vi.mocked(currentTerm).mockResolvedValue({ id: "term" } as never);
  vi.mocked(resolveGroupMembers).mockResolvedValue([]);
});

describe("previewMoveAccess", () => {
  it("reports no change for a move between folders of the same drive with the same shares", async () => {
    seed({ destChain: [layer({ id: "dest", workspaceType: "Project", workspaceId: "tm" })] });
    expect(await run({ folderId: "dest" })).toMatchObject({ changes: false, crossSpace: false, gains: [], loses: [] });
  });

  it("names the old and new project team on a project-to-project move and keeps the lab and the owner", async () => {
    seed({ destChain: [layer({ id: "dest", workspaceType: "Project", workspaceId: "bs" })] });
    const result = await run({ folderId: "dest" });
    expect(result).toMatchObject({
      changes: true,
      crossSpace: true,
      gains: [{ label: "Bike Share project team", count: 7 }],
      loses: [{ label: "Tutor Match project team", count: 5 }],
    });
    expect(result).toMatchObject({ keeps: [{ label: "You" }, { label: "Everyone in the lab" }] });
  });

  it("loses the space and gains the named people when the destination folder limits access", async () => {
    seed({
      destChain: [layer({ id: "dest", workspaceType: "Project", workspaceId: "tm", scopeKind: "Private" })],
      shares: [{ pageId: "dest", principalType: "User", principalId: "mary" }],
    });
    const result = await run({ folderId: "dest" });
    expect(result).toMatchObject({
      changes: true,
      crossSpace: false,
      gains: [{ label: "Mary Reed" }],
      loses: [{ label: "Tutor Match project team", count: 5 }, { label: "Everyone in the lab" }],
    });
  });

  it("keeps the item's own direct shares", async () => {
    seed({
      destChain: [layer({ id: "dest", workspaceType: "Lab", workspaceId: null })],
      shares: [{ pageId: "p1", principalType: "User", principalId: "mary" }],
    });
    const result = await run({ folderId: "dest" });
    expect(result).toMatchObject({ keeps: expect.arrayContaining([{ label: "You" }, { label: "Mary Reed" }]) });
    expect(result).toMatchObject({ loses: [{ label: "Tutor Match project team", count: 5 }] });
  });

  it("uses the named drive for a top-level move", async () => {
    seed();
    const result = await run({ folderId: null, drive: { workspaceType: "Lab", workspaceId: null } });
    expect(result).toMatchObject({ changes: true, crossSpace: true });
  });

  it("combines several items into one preview", async () => {
    seed({ destChain: [layer({ id: "dest", workspaceType: "Project", workspaceId: "bs" })] });
    db.projectFile.findUnique.mockResolvedValue({ projectId: "tm", workspaceType: null, workspaceId: null, folderPageId: null });
    const result = await previewMoveAccess({
      items: [{ type: "page", id: "p1" }, { type: "file", id: "f1" }],
      target: { folderId: "dest" },
      userId: "me",
    });
    expect(result).toMatchObject({ loses: [{ label: "Tutor Match project team", count: 5 }], gains: [{ label: "Bike Share project team", count: 7 }] });
  });

  it("refuses a destination folder the viewer cannot see, without revealing it exists", async () => {
    seed({ destChain: [layer({ id: "dest" })] });
    vi.mocked(getPageAccess).mockResolvedValue({ canView: false, canEdit: false, canComment: false });
    expect(await run({ folderId: "dest" })).toEqual({ ok: false, status: 404, error: "Folder not found" });
  });

  it("refuses a missing or trashed destination folder", async () => {
    seed({ destChain: [] });
    expect(await run({ folderId: "gone" })).toMatchObject({ ok: false, status: 404 });
    seed({ destChain: [layer({ id: "dest", archivedAt: new Date() })] });
    expect(await run({ folderId: "dest" })).toMatchObject({ ok: false, status: 404 });
  });

  it("writes nothing", async () => {
    seed({ destChain: [layer({ id: "dest", workspaceType: "Project", workspaceId: "bs" })] });
    await run({ folderId: "dest" });
    for (const model of Object.values(db)) {
      for (const [name, fn] of Object.entries(model)) {
        if (/^(create|update|delete|upsert)/.test(name)) expect(fn).not.toHaveBeenCalled();
      }
    }
  });
});
