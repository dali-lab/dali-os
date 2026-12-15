import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    page: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
    pageShare: { upsert: vi.fn() },
    groupDefinition: { findUnique: vi.fn() },
    $transaction: vi.fn(),
    $executeRaw: vi.fn(),
  },
}));

vi.mock("~/drive/lib/page-create.server", () => ({ createPage: vi.fn() }));
vi.mock("~/lib/groups.server", () => ({ ensureMentorsGroup: vi.fn().mockResolvedValue(undefined) }));
vi.mock("~/lib/pageAccess.server", () => ({ getPageAccess: vi.fn() }));
vi.mock("~/drive/lib/page-ancestry.server", () => ({ loadAncestorChain: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { createPage } from "~/drive/lib/page-create.server";
import { ensureMentorsGroup } from "~/lib/groups.server";
import { getPageAccess } from "~/lib/pageAccess.server";
import { loadAncestorChain } from "~/drive/lib/page-ancestry.server";
import {
  ROOTS,
  findRoot,
  ensureRoot,
  ensureAllRoots,
  findHiringFolder,
  ensureHiringFolder,
  isRoot,
  editableFolderInRoot,
} from "~/drive/lib/drive-roots.server";

const m = prisma as any;
const createPageMock = createPage as unknown as ReturnType<typeof vi.fn>;

const GROUPS: Record<string, { id: string } | null> = {
  core: { id: "grp_core" },
  mentors: null,
};

beforeEach(() => {
  vi.resetAllMocks();
  m.groupDefinition.findUnique.mockImplementation(({ where }: any) =>
    Promise.resolve(GROUPS[where.systemKey] ?? null),
  );
  m.page.findFirst.mockResolvedValue(null);
  createPageMock.mockResolvedValue({ id: "new_root" });
  m.page.update.mockResolvedValue({});
  m.$executeRaw.mockResolvedValue(0);
  m.$transaction.mockImplementation((fn: any) => fn(m));
  m.pageShare.upsert.mockResolvedValue({});
  GROUPS.mentors = null;
});

describe("ROOTS registry", () => {
  it("declares the Core and Mentorship roots, the workspace each lives in and who they are shared with", () => {
    expect(ROOTS.core).toMatchObject({ workspaceType: "Core", processType: "Core", processId: "core", title: "Core" });
    expect(ROOTS.mentorship).toMatchObject({ workspaceType: "Lab", processType: "Mentorship", processId: "mentorship", title: "Mentorship" });
    expect(Object.keys(ROOTS)).toEqual(["core", "mentorship"]);
    expect(ROOTS.core.grants).toEqual([{ groupKey: "core", permission: "Edit" }]);
    expect(ROOTS.mentorship.grants).toEqual([
      { groupKey: "mentors", permission: "View" },
      { groupKey: "core", permission: "Edit" },
    ]);
  });
});

describe("isRoot", () => {
  it("is true only for folderType Root", () => {
    expect(isRoot({ folderType: "Root" })).toBe(true);
    expect(isRoot({ folderType: "Meetings" })).toBe(false);
    expect(isRoot({ folderType: null })).toBe(false);
    expect(isRoot({})).toBe(false);
  });
});

describe("findRoot", () => {
  it("looks up the live page by process type, process id and Root type", async () => {
    m.page.findFirst.mockResolvedValue({ id: "r1" });
    expect(await findRoot("mentorship")).toBe("r1");
    expect(m.page.findFirst).toHaveBeenCalledWith({
      where: { processType: "Mentorship", processId: "mentorship", folderType: "Root", archivedAt: null },
      select: { id: true },
    });
  });

  it("returns null when there is none", async () => {
    expect(await findRoot("core")).toBeNull();
  });
});

describe("ensureRoot", () => {
  it("returns an existing root without touching anything", async () => {
    m.page.findFirst.mockResolvedValue({ id: "existing" });
    expect(await ensureRoot("core", "u1")).toBe("existing");
    expect(createPageMock).not.toHaveBeenCalled();
    expect(m.page.update).not.toHaveBeenCalled();
  });

  it("creates a fresh root rather than adopting a same-titled folder", async () => {
    GROUPS.mentors = { id: "grp_mentors" };
    m.page.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "lookalike", position: 2 });

    expect(await ensureRoot("mentorship", "u1")).toBe("new_root");

    expect(m.page.findFirst).toHaveBeenCalledTimes(2);
    expect(m.page.update).not.toHaveBeenCalled();
    expect(createPageMock.mock.calls[0][0].data).toMatchObject({ title: "Mentorship", folderType: "Root", position: 3 });
  });

  it("creates a limited top-level folder in the Core workspace shared with Core at Edit when there is no root", async () => {
    m.page.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ position: 4 });

    expect(await ensureRoot("core", "u1")).toBe("new_root");

    expect(createPageMock).toHaveBeenCalledWith({
      data: {
        workspaceType: "Core",
        workspaceId: null,
        parentPageId: null,
        title: "Core",
        kind: "Folder",
        position: 5,
        createdById: "u1",
        scopeKind: "Private",
        linkAccess: "Restricted",
        linkPermission: "View",
        folderType: "Root",
        processType: "Core",
        processId: "core",
      },
      actor: { kind: "system" },
    });
    expect(m.pageShare.upsert).toHaveBeenCalledTimes(1);
    expect(m.pageShare.upsert).toHaveBeenCalledWith({
      where: {
        pageId_principalType_principalId: { pageId: "new_root", principalType: "Group", principalId: "grp_core" },
      },
      update: { permission: "Edit" },
      create: { pageId: "new_root", principalType: "Group", principalId: "grp_core", permission: "Edit", createdById: "u1" },
    });
  });

  it("re-finds the winner when a concurrent create hits the unique index", async () => {
    m.page.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: "winner" });
    createPageMock.mockRejectedValue({ code: "P2002" });

    expect(await ensureRoot("core", "u1")).toBe("winner");
  });

  it("rethrows other create failures", async () => {
    createPageMock.mockRejectedValue(new Error("boom"));
    await expect(ensureRoot("core", "u1")).rejects.toThrow("boom");
  });

  it("throws when the Core group does not exist", async () => {
    GROUPS.core = null;
    await expect(ensureRoot("core", "u1")).rejects.toThrow(/Core group/);
    GROUPS.core = { id: "grp_core" };
  });

  it("refuses to create the Mentorship root without a mentors group", async () => {
    await expect(ensureRoot("mentorship", "u1")).rejects.toThrow(/mentors group/);
    expect(ensureMentorsGroup).toHaveBeenCalled();
    expect(createPageMock).not.toHaveBeenCalled();
  });

  it("ensures the mentors group, limits Mentorship, and shares it with mentors at View and Core at Edit", async () => {
    GROUPS.mentors = { id: "grp_mentors" };

    expect(await ensureRoot("mentorship", "u1")).toBe("new_root");

    expect(ensureMentorsGroup).toHaveBeenCalled();
    const data = createPageMock.mock.calls[0][0].data;
    expect(data).toMatchObject({
      workspaceType: "Lab",
      title: "Mentorship",
      scopeKind: "Private",
      folderType: "Root",
      processType: "Mentorship",
      processId: "mentorship",
    });
    expect(data).not.toHaveProperty("scopeGroupId");
    const shares = m.pageShare.upsert.mock.calls.map((c: any) => c[0].create);
    expect(shares).toEqual([
      { pageId: "new_root", principalType: "Group", principalId: "grp_mentors", permission: "View", createdById: "u1" },
      { pageId: "new_root", principalType: "Group", principalId: "grp_core", permission: "Edit", createdById: "u1" },
    ]);
  });

  it("creates nothing when a root's group is missing", async () => {
    GROUPS.core = null;
    await expect(ensureRoot("core", "u1")).rejects.toThrow(/Core group/);
    expect(createPageMock).not.toHaveBeenCalled();
    GROUPS.core = { id: "grp_core" };
  });
});

describe("ensureAllRoots", () => {
  it("returns an id for the Core and Mentorship roots", async () => {
    m.page.findFirst.mockResolvedValueOnce({ id: "c" }).mockResolvedValueOnce({ id: "m" });
    expect(await ensureAllRoots("u1")).toEqual({ core: "c", mentorship: "m" });
  });
});

describe("the Hiring folder", () => {
  const HIRING_WHERE = { processType: "HiringCycle", processId: "hiring", folderType: null, kind: "Folder", archivedAt: null };

  it("is found by its process marker, with no root type", async () => {
    m.page.findFirst.mockResolvedValue({ id: "h1" });
    expect(await findHiringFolder()).toBe("h1");
    expect(m.page.findFirst).toHaveBeenCalledWith({ where: HIRING_WHERE, select: { id: true } });
  });

  it("is returned as it stands when it exists", async () => {
    m.page.findFirst.mockResolvedValue({ id: "h1" });
    expect(await ensureHiringFolder("u1")).toBe("h1");
    expect(createPageMock).not.toHaveBeenCalled();
  });

  it("is created as an ordinary folder in the Core workspace under the Core root when missing", async () => {
    m.page.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: "core-root" })
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ position: 6 });

    expect(await ensureHiringFolder("u1")).toBe("new_root");

    const data = createPageMock.mock.calls[0][0].data;
    expect(data).toMatchObject({
      workspaceType: "Core",
      workspaceId: null,
      parentPageId: "core-root",
      title: "Hiring",
      kind: "Folder",
      position: 7,
      processType: "HiringCycle",
      processId: "hiring",
    });
    expect(data).not.toHaveProperty("folderType");
    expect(data).not.toHaveProperty("scopeKind");
    expect(m.pageShare.upsert).not.toHaveBeenCalled();
  });

  it("takes the advisory lock before re-checking and creating, inside the transaction", async () => {
    m.page.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: "core-root" })
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null);
    await ensureHiringFolder("u1");
    expect(m.$transaction).toHaveBeenCalledTimes(1);
    const lockOrder = m.$executeRaw.mock.invocationCallOrder[0];
    expect(lockOrder).toBeLessThan(createPageMock.mock.invocationCallOrder[0]);
    expect(createPageMock.mock.calls[0][1]).toBe(m);
  });

  it("returns the folder a concurrent call created while this one waited on the lock", async () => {
    m.page.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: "core-root" })
      .mockResolvedValueOnce({ id: "winner" });
    expect(await ensureHiringFolder("u1")).toBe("winner");
    expect(createPageMock).not.toHaveBeenCalled();
  });
});

describe("editableFolderInRoot", () => {
  const folder = (id: string, over: object = {}) => ({ id, title: id, kind: "Folder", archivedAt: null, folderType: null, ...over });
  const hiringFolder = folder("hiring-folder", { processType: "HiringCycle" });

  beforeEach(() => {
    m.page.findFirst.mockResolvedValue({ id: "hiring-folder" });
    vi.mocked(loadAncestorChain).mockResolvedValue([folder("sub"), hiringFolder] as never);
    vi.mocked(getPageAccess).mockResolvedValue({ canView: true, canEdit: true } as never);
  });

  it("returns null without a folder, reading nothing", async () => {
    expect(await editableFolderInRoot("u1", null, "hiring")).toBeNull();
    expect(loadAncestorChain).not.toHaveBeenCalled();
  });

  it("accepts an editable folder under the Hiring folder, and the Hiring folder itself", async () => {
    expect(await editableFolderInRoot("u1", "sub", "hiring")).toBe("sub");
    expect(getPageAccess).toHaveBeenCalledWith("u1", "sub", undefined);
    vi.mocked(loadAncestorChain).mockResolvedValue([hiringFolder] as never);
    expect(await editableFolderInRoot("u1", "hiring-folder", "hiring")).toBe("hiring-folder");
  });

  it("accepts a folder under a root", async () => {
    m.page.findFirst.mockResolvedValue({ id: "core-root" });
    vi.mocked(loadAncestorChain).mockResolvedValue([folder("sub"), folder("core-root", { folderType: "Root" })] as never);
    expect(await editableFolderInRoot("u1", "sub", "core")).toBe("sub");
  });

  it("rejects a folder outside Hiring, even one elsewhere in Core", async () => {
    vi.mocked(loadAncestorChain).mockResolvedValue([folder("sub"), folder("core-root", { folderType: "Root" })] as never);
    expect(await editableFolderInRoot("u1", "sub", "hiring")).toBeNull();
    vi.mocked(loadAncestorChain).mockResolvedValue([folder("sub")] as never);
    expect(await editableFolderInRoot("u1", "sub", "hiring")).toBeNull();
  });

  it("rejects a folder when the container doesn't exist", async () => {
    m.page.findFirst.mockResolvedValue(null);
    expect(await editableFolderInRoot("u1", "sub", "hiring")).toBeNull();
  });

  it("rejects a missing, trashed or non-folder page", async () => {
    vi.mocked(loadAncestorChain).mockResolvedValue([] as never);
    expect(await editableFolderInRoot("u1", "gone", "hiring")).toBeNull();
    vi.mocked(loadAncestorChain).mockResolvedValue([folder("sub", { archivedAt: new Date() }), hiringFolder] as never);
    expect(await editableFolderInRoot("u1", "sub", "hiring")).toBeNull();
    vi.mocked(loadAncestorChain).mockResolvedValue([folder("doc", { kind: "FreeForm" }), hiringFolder] as never);
    expect(await editableFolderInRoot("u1", "doc", "hiring")).toBeNull();
    expect(getPageAccess).not.toHaveBeenCalled();
  });

  it("rejects a folder the user can't edit", async () => {
    vi.mocked(getPageAccess).mockResolvedValue({ canView: true, canEdit: false } as never);
    expect(await editableFolderInRoot("u1", "sub", "hiring")).toBeNull();
  });
});
