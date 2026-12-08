import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("~/lib/space-access.server", async () => (await import("~/lib/__tests__/space-access.mock")).openSpaceMock());
vi.mock("~/lib/db.server", () => ({
  prisma: {
    page: { findUnique: vi.fn(), findMany: vi.fn(), aggregate: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    projectFile: { findMany: vi.fn(), updateMany: vi.fn() },
    signingDocument: { count: vi.fn() },
    rubric: { count: vi.fn() },
    $transaction: vi.fn().mockResolvedValue([]),
  },
}));
vi.mock("~/lib/auth", () => ({ requireAuth: vi.fn() }));
vi.mock("~/lib/roles", () => ({
  isCore: vi.fn(),
  isProjectMember: vi.fn(),
  isLabMemberOrAlum: vi.fn(),
  getUserRoles: vi.fn().mockResolvedValue({ isAlumni: false }),
}));
vi.mock("~/lib/page-share-access.server", () => ({ canManageSharing: vi.fn() }));
vi.mock("~/lib/pageAccess.server", () => ({
  getPageAccess: vi.fn(),
}));
vi.mock("~/drive/lib/page-ancestry.server", async (importActual) => ({
  ...(await importActual<typeof import("~/drive/lib/page-ancestry.server")>()),
  loadAncestorChain: vi.fn(),
}));
vi.mock("~/lib/audit", () => ({ logAuditEvent: vi.fn() }));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/cors", () => ({
  withCors: (_req: Request, res: Response) => res,
  handlePreflight: () => null,
}));
vi.mock("~/lib/offering-manager.server", () => ({ isOfferingManager: vi.fn() }));
vi.mock("~/drive/lib/notebook-access.server", () => {
  class NotebookError extends Error {
    constructor(
      message: string,
      public status: number,
    ) {
      super(message);
    }
  }
  return {
    NotebookError,
    notebookErrorResponse: (err: unknown) => {
      if (err instanceof NotebookError) return Response.json({ error: err.message }, { status: err.status });
      throw err;
    },
    addToNotebook: vi.fn(),
  };
});
vi.mock("~/drive/lib/page-names.server", () => ({ uniqueTitle: vi.fn() }));
vi.mock("~/drive/lib/drive-receivers.server", () => ({ clearTypeIfLeavingRoot: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { isCore, isProjectMember, isLabMemberOrAlum, getUserRoles } from "~/lib/roles";
import { canManageSharing } from "~/lib/page-share-access.server";
import { getPageAccess } from "~/lib/pageAccess.server";
import { loadAncestorChain } from "~/drive/lib/page-ancestry.server";
import { isOfferingManager } from "~/lib/offering-manager.server";
import { logAuditEvent } from "~/lib/audit";
import { NotebookError, addToNotebook } from "~/drive/lib/notebook-access.server";
import { clearTypeIfLeavingRoot } from "~/drive/lib/drive-receivers.server";
import { uniqueTitle } from "~/drive/lib/page-names.server";
import { action } from "../api.pages.$id.move";

const m = prisma as any;

function req(body: unknown) {
  return new Request("http://localhost/api/pages/p1/move", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}
const call = (body: unknown) => action({ request: req(body), params: { id: "p1" } } as any);

function labPage(over: Record<string, unknown> = {}) {
  return {
    id: "p1",
    title: "Plans",
    parentPageId: null,
    workspaceType: "Lab",
    workspaceId: null,
    kind: "FreeForm",
    archivedAt: null,
    createdById: "u1",
    partnerVisible: false,
    publicVisible: false,
    projectAsOverview: null,
    projectAsPRD: null,
    ...over,
  };
}
function projectPage(over: Record<string, unknown> = {}) {
  return labPage({ workspaceType: "Project", workspaceId: "projA", ...over });
}
/** A personal note in My Drive — the Member workspace is keyed by its owner. */
function notePage(over: Record<string, unknown> = {}) {
  return labPage({ workspaceType: "Member", workspaceId: "u1", ...over });
}

/**
 * Child pages keyed by parent id, driving both the subtree BFS and the
 * depth walk. The route fires several `page.findMany` calls per request
 * (one per BFS level, then the destination siblings), so dispatching on the
 * `where` shape is the only stable way to script them.
 */
let childrenByParent: Record<string, string[]> = {};
/** Extra page rows by id: the destination folder and its ancestors, served as one chain. */
let pagesById: Record<string, Record<string, unknown>> = {};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as any);
  vi.mocked(canManageSharing).mockResolvedValue(true);
  vi.mocked(isCore).mockResolvedValue(false);
  vi.mocked(isProjectMember).mockResolvedValue(false);
  vi.mocked(isLabMemberOrAlum).mockResolvedValue(false);
  vi.mocked(isOfferingManager).mockResolvedValue(false);
  vi.mocked(getPageAccess).mockResolvedValue({ canView: true, canEdit: true, canComment: true });
  childrenByParent = {};
  pagesById = {};
  vi.mocked(loadAncestorChain).mockImplementation((async (startId: string) => {
    const chain: Record<string, unknown>[] = [];
    for (let id: string | null = startId; id !== null && pagesById[id]; id = pagesById[id].parentPageId as string | null) {
      chain.push({ id, scopeKind: null, ...pagesById[id] });
    }
    return chain;
  }) as never);
  m.page.aggregate.mockResolvedValue({ _max: { position: null } });
  m.page.findMany.mockImplementation(async ({ where }: any) => {
    // Subtree BFS: `parentPageId: { in: [...] }`. Siblings: a plain parentPageId.
    const inList = where?.parentPageId?.in;
    if (!inList) return [];
    return inList.flatMap((p: string) => (childrenByParent[p] ?? []).map((id) => ({ id })));
  });
  m.projectFile.findMany.mockResolvedValue([]);
  m.signingDocument.count.mockResolvedValue(0);
  m.rubric.count.mockResolvedValue(0);
  m.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(m));
  vi.mocked(clearTypeIfLeavingRoot).mockResolvedValue([]);
  vi.mocked(uniqueTitle).mockImplementation(async ({ title }) => title);
});

/** Data passed to the FIRST prisma.page.update — the moved page. */
function movedUpdateData() {
  return m.page.update.mock.calls[0][0].data;
}

/** Ids the route handed to `page.updateMany` as the carried subtree. */
function carriedPageIds(): string[] {
  const call = m.page.updateMany.mock.calls.find((c: any) => c[0].data?.workspaceType);
  return call ? call[0].where.id.in : [];
}

describe("POST /api/pages/:id/move — Drive roots", () => {
  it("400s a move of a root and writes nothing", async () => {
    m.page.findUnique.mockResolvedValue(labPage({ kind: "Folder", folderType: "Root" }));
    const res = await call({ parentPageId: null });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Drive roots can't be moved");
    expect(m.page.update).not.toHaveBeenCalled();
  });

  it("400s a cross-workspace move of a root", async () => {
    m.page.findUnique.mockResolvedValue(labPage({ kind: "Folder", folderType: "Root" }));
    vi.mocked(isProjectMember).mockResolvedValue(true);
    const res = await call({ parentPageId: null, workspaceType: "Project", workspaceId: "projA" });
    expect(res.status).toBe(400);
    expect(m.page.update).not.toHaveBeenCalled();
  });

  it("still moves a receiver-typed folder", async () => {
    m.page.findUnique.mockResolvedValue(labPage({ kind: "Folder", folderType: "Meetings" }));
    const res = await call({ parentPageId: null });
    expect(res.status).toBe(200);
  });
});

describe("POST /api/pages/:id/move — receiver lifecycle", () => {
  it("checks the moved folder and its whole subtree after the move", async () => {
    m.page.findUnique.mockResolvedValue(labPage({ kind: "Folder", folderType: "HiringForms" }));
    childrenByParent = { p1: ["c1"], c1: ["g1"] };
    await call({ parentPageId: null });
    expect(clearTypeIfLeavingRoot).toHaveBeenCalledWith(["p1", "c1", "g1"], "u1");
    expect(vi.mocked(clearTypeIfLeavingRoot).mock.invocationCallOrder[0]).toBeGreaterThan(
      m.$transaction.mock.invocationCallOrder[0],
    );
  });

  it("reports the receivers it cleared", async () => {
    m.page.findUnique.mockResolvedValue(labPage({ kind: "Folder", folderType: "HiringForms" }));
    vi.mocked(clearTypeIfLeavingRoot).mockResolvedValue(["p1"]);
    const res = await call({ parentPageId: null });
    expect(await res.json()).toMatchObject({ ok: true, clearedReceivers: ["p1"] });
  });

  it("reports an empty list when nothing was cleared", async () => {
    m.page.findUnique.mockResolvedValue(labPage());
    const res = await call({ parentPageId: null });
    expect(await res.json()).toMatchObject({ ok: true, clearedReceivers: [] });
  });

  it("reports where the page was", async () => {
    m.page.findUnique.mockResolvedValue(labPage({ parentPageId: "old" }));
    const res = await call({ parentPageId: null });
    expect((await res.json()).from).toEqual({ workspaceType: "Lab", workspaceId: null, parentPageId: "old" });
  });

  it("has no folders to check when a plain document moves", async () => {
    m.page.findUnique.mockResolvedValue(labPage());
    await call({ parentPageId: null });
    expect(clearTypeIfLeavingRoot).toHaveBeenCalledWith([], "u1");
  });
});

describe("POST /api/pages/:id/move", () => {
  it("same-workspace reorder works with no workspace fields (back-compat)", async () => {
    m.page.findUnique.mockResolvedValue(labPage());
    const res = await call({ parentPageId: null });
    expect(res.status).toBe(200);
    const data = movedUpdateData();
    expect(data.parentPageId).toBeNull();
    expect(data.workspaceType).toBeUndefined();
    expect(logAuditEvent).not.toHaveBeenCalled();
  });

  it("moves Lab → Project when actor manages source and can edit destination", async () => {
    m.page.findUnique.mockResolvedValue(labPage());
    vi.mocked(isProjectMember).mockResolvedValue(true);
    const res = await call({ parentPageId: null, workspaceType: "Project", workspaceId: "projA" });
    expect(res.status).toBe(200);
    const data = movedUpdateData();
    expect(data.workspaceType).toBe("Project");
    expect(data.workspaceId).toBe("projA");
    expect(data.pinnedAt).toBeNull();
    // Leaving the lab shelf drops explicit lab-wide access; the doc follows its new place.
    expect(data.linkAccess).toBe("Inherit");
    expect(data.linkPermission).toBe("View");
    expect(logAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: "page.move-workspace" }),
    );
  });

  it("resets partner/public sharing when a doc leaves a project", async () => {
    m.page.findUnique.mockResolvedValue(projectPage({ partnerVisible: true, publicVisible: true }));
    vi.mocked(isLabMemberOrAlum).mockResolvedValue(true);
    const res = await call({ parentPageId: null, workspaceType: "Lab", workspaceId: null });
    expect(res.status).toBe(200);
    const data = movedUpdateData();
    expect(data.workspaceType).toBe("Lab");
    expect(data.partnerVisible).toBe(false);
    expect(data.publicVisible).toBe(false);
    // Landing in the Lab follows its new place; at the top level that is the shelf default.
    expect(data.linkAccess).toBe("Inherit");
    expect(data.linkPermission).toBe("View");
  });

  it("403 when the actor can't manage the source", async () => {
    m.page.findUnique.mockResolvedValue(labPage());
    vi.mocked(canManageSharing).mockResolvedValue(false);
    const res = await call({ parentPageId: null, workspaceType: "Project", workspaceId: "projA" });
    expect(res.status).toBe(403);
  });

  it("403 when the actor can't edit the destination", async () => {
    m.page.findUnique.mockResolvedValue(labPage());
    vi.mocked(isProjectMember).mockResolvedValue(false);
    vi.mocked(isCore).mockResolvedValue(false);
    const res = await call({ parentPageId: null, workspaceType: "Project", workspaceId: "projA" });
    expect(res.status).toBe(403);
  });

  it("400 when moving the Overview/PRD doc out of its project", async () => {
    m.page.findUnique.mockResolvedValue(projectPage({ projectAsOverview: { id: "projA" } }));
    vi.mocked(isLabMemberOrAlum).mockResolvedValue(true);
    const res = await call({ parentPageId: null, workspaceType: "Lab", workspaceId: null });
    expect(res.status).toBe(400);
  });

  it("rejects a Member destination via the enum (400)", async () => {
    m.page.findUnique.mockResolvedValue(labPage());
    const res = await call({ parentPageId: null, workspaceType: "Member", workspaceId: "u2" });
    expect(res.status).toBe(400);
  });

  it("403 moving to an EducationOffering the user doesn't manage", async () => {
    m.page.findUnique.mockResolvedValue(labPage());
    vi.mocked(isOfferingManager).mockResolvedValue(false);
    const res = await call({ parentPageId: null, workspaceType: "EducationOffering", workspaceId: "off1" });
    expect(res.status).toBe(403);
  });

  it("moves into an EducationOffering the user manages (200)", async () => {
    m.page.findUnique.mockResolvedValue(labPage());
    vi.mocked(isOfferingManager).mockResolvedValue(true);
    const res = await call({ parentPageId: null, workspaceType: "EducationOffering", workspaceId: "off1" });
    expect(res.status).toBe(200);
  });

  it("moves a personal note out of My Drive into a project", async () => {
    m.page.findUnique.mockResolvedValue(notePage({ profileVisible: true, labListing: "Listed" }));
    vi.mocked(isProjectMember).mockResolvedValue(true);
    const res = await call({ parentPageId: null, workspaceType: "Project", workspaceId: "projA" });
    expect(res.status).toBe(200);
    const data = movedUpdateData();
    expect(data.workspaceType).toBe("Project");
    expect(data.workspaceId).toBe("projA");
    // The personal-note flags are Member-workspace concepts — they don't follow.
    expect(data.profileVisible).toBe(false);
    expect(data.labListing).toBe("None");
    expect(logAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({ action: "page.move-workspace" }),
    );
  });

  it("moves a personal note onto the lab shelf", async () => {
    m.page.findUnique.mockResolvedValue(notePage());
    vi.mocked(isLabMemberOrAlum).mockResolvedValue(true);
    const res = await call({ parentPageId: null, workspaceType: "Lab", workspaceId: null });
    expect(res.status).toBe(200);
    const data = movedUpdateData();
    expect(data.workspaceType).toBe("Lab");
    expect(data.workspaceId).toBeNull();
    expect(data.linkAccess).toBe("Inherit");
  });

  it("403 when the actor doesn't own the note being moved out of My Drive", async () => {
    m.page.findUnique.mockResolvedValue(notePage({ workspaceId: "u2" }));
    vi.mocked(canManageSharing).mockResolvedValue(false);
    vi.mocked(isLabMemberOrAlum).mockResolvedValue(true);
    const res = await call({ parentPageId: null, workspaceType: "Lab", workspaceId: null });
    expect(res.status).toBe(403);
  });

  it("404 for a Member page with no owner (malformed source)", async () => {
    m.page.findUnique.mockResolvedValue(notePage({ workspaceId: null }));
    const res = await call({ parentPageId: null, workspaceType: "Lab", workspaceId: null });
    expect(res.status).toBe(404);
  });

  it("cascades a folder's children to the new workspace (keeping their parent)", async () => {
    m.page.findUnique.mockResolvedValue(projectPage({ kind: "Folder" }));
    vi.mocked(isProjectMember).mockResolvedValue(true);
    childrenByParent = { p1: ["c1", "c2"] };
    const res = await call({ parentPageId: null, workspaceType: "Project", workspaceId: "projB" });
    expect(res.status).toBe(200);
    expect(carriedPageIds().sort()).toEqual(["c1", "c2"]);
    const data = m.page.updateMany.mock.calls[0][0].data;
    expect(data.workspaceType).toBe("Project");
    expect(data.workspaceId).toBe("projB");
    expect(data.parentPageId).toBeUndefined(); // children stay under the folder
  });

  // ── The subtree, not just the first level ─────────────────────────────────
  // A grandchild left behind is listed by neither drive: the destination
  // filters it out by workspace, and the source no longer holds its parent.

  it("carries grandchildren, not only direct children", async () => {
    m.page.findUnique.mockResolvedValue(projectPage({ kind: "Folder" }));
    vi.mocked(isProjectMember).mockResolvedValue(true);
    vi.mocked(isLabMemberOrAlum).mockResolvedValue(true);
    childrenByParent = { p1: ["sub"], sub: ["deep"], deep: ["deeper"] };
    const res = await call({ parentPageId: null, workspaceType: "Lab", workspaceId: null });
    expect(res.status).toBe(200);
    expect(carriedPageIds().sort()).toEqual(["deep", "deeper", "sub"]);
  });

  it("carries files filed anywhere in the subtree and re-scopes them", async () => {
    m.page.findUnique.mockResolvedValue(projectPage({ kind: "Folder" }));
    vi.mocked(isProjectMember).mockResolvedValue(true);
    vi.mocked(isLabMemberOrAlum).mockResolvedValue(true);
    childrenByParent = { p1: ["sub"] };
    m.projectFile.findMany.mockResolvedValue([{ id: "f1" }, { id: "f2" }]);

    const res = await call({ parentPageId: null, workspaceType: "Lab", workspaceId: null });
    expect(res.status).toBe(200);

    // Every folder in the subtree is a candidate parent for a file.
    expect(m.projectFile.findMany.mock.calls[0][0].where.folderPageId.in.sort()).toEqual([
      "p1",
      "sub",
    ]);
    const update = m.projectFile.updateMany.mock.calls[0][0];
    expect(update.where.id.in).toEqual(["f1", "f2"]);
    // Lab-scoped files are keyed by workspaceType, not projectId.
    expect(update.data).toMatchObject({
      projectId: null,
      workspaceType: "Lab",
      workspaceId: null,
      partnerVisible: false,
    });
  });

  it("carries a notebook's tabs by its kind, without needing a notebookKey", async () => {
    m.page.findUnique.mockResolvedValue(projectPage({ kind: "Notebook", notebookKey: null }));
    vi.mocked(isProjectMember).mockResolvedValue(true);
    vi.mocked(isLabMemberOrAlum).mockResolvedValue(true);
    childrenByParent = { p1: ["tab1", "tab2"] };
    const res = await call({ parentPageId: null, workspaceType: "Lab", workspaceId: null });
    expect(res.status).toBe(200);
    expect(carriedPageIds().sort()).toEqual(["tab1", "tab2"]);
  });

  it("does not collect a subtree for a plain document", async () => {
    m.page.findUnique.mockResolvedValue(projectPage({ kind: "FreeForm", notebookKey: null }));
    vi.mocked(isProjectMember).mockResolvedValue(true);
    vi.mocked(isLabMemberOrAlum).mockResolvedValue(true);
    childrenByParent = { p1: ["stray"] };
    const res = await call({ parentPageId: null, workspaceType: "Lab", workspaceId: null });
    expect(res.status).toBe(200);
    expect(carriedPageIds()).toEqual([]);
  });

  it("files landing in a project are keyed by projectId, not workspaceType", async () => {
    m.page.findUnique.mockResolvedValue(labPage({ kind: "Folder" }));
    vi.mocked(isCore).mockResolvedValue(true);
    m.projectFile.findMany.mockResolvedValue([{ id: "f1" }]);
    const res = await call({ parentPageId: null, workspaceType: "Project", workspaceId: "projB" });
    expect(res.status).toBe(200);
    expect(m.projectFile.updateMany.mock.calls[0][0].data).toMatchObject({
      projectId: "projB",
      workspaceType: null,
      workspaceId: null,
    });
  });

  it("leaves files alone on a same-workspace reorder", async () => {
    m.page.findUnique.mockResolvedValue(projectPage({ kind: "Folder" }));
    const res = await call({ parentPageId: null });
    expect(res.status).toBe(200);
    expect(m.projectFile.findMany).not.toHaveBeenCalled();
    expect(m.projectFile.updateMany).not.toHaveBeenCalled();
  });

  it("refuses to move a Core folder holding an agreement out of the Core drive", async () => {
    m.page.findUnique.mockResolvedValue(labPage({ kind: "Folder", workspaceType: "Core" }));
    vi.mocked(isCore).mockResolvedValue(true);
    m.signingDocument.count.mockResolvedValue(1);
    const res = await call({ parentPageId: null, workspaceType: "Project", workspaceId: "projB" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/agreements or rubrics/i);
    expect(m.$transaction).not.toHaveBeenCalled();
  });

  it("allows a Lab folder holding an agreement to be reordered within Lab", async () => {
    m.page.findUnique.mockResolvedValue(labPage({ kind: "Folder" }));
    m.signingDocument.count.mockResolvedValue(1);
    const res = await call({ parentPageId: null });
    expect(res.status).toBe(200);
  });

  it("rejects a move whose subtree would land past the depth cap", async () => {
    // Destination parent sits at depth 4; a folder 3 levels tall would put its
    // deepest page at 8, past MAX_PAGE_DEPTH (6).
    m.page.findUnique.mockImplementation(async ({ where }: any) =>
      where.id === "p1" ? labPage({ kind: "Folder" }) : pagesById[where.id] ?? null,
    );
    pagesById = {
      dest: { workspaceType: "Lab", workspaceId: null, parentPageId: "a3", kind: "Folder", archivedAt: null },
      a3: { parentPageId: "a2" },
      a2: { parentPageId: "a1" },
      a1: { parentPageId: null },
    };
    childrenByParent = { p1: ["s1"], s1: ["s2"], s2: ["s3"] };
    const res = await call({ parentPageId: "dest" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/too deeply nested/i);
  });

  it("allows the same subtree when the destination leaves room for it", async () => {
    m.page.findUnique.mockImplementation(async ({ where }: any) =>
      where.id === "p1" ? labPage({ kind: "Folder" }) : pagesById[where.id] ?? null,
    );
    // Destination at depth 1 → deepest moved page lands at 5, within the cap.
    pagesById = {
      dest: { workspaceType: "Lab", workspaceId: null, parentPageId: "a1", kind: "Folder", archivedAt: null },
      a1: { parentPageId: null },
    };
    childrenByParent = { p1: ["s1"], s1: ["s2"], s2: ["s3"] };
    const res = await call({ parentPageId: "dest" });
    expect(res.status).toBe(200);
  });

  // Editing in the destination WORKSPACE is not the same as editing in the
  // destination FOLDER: every lab member passes the Lab check, Core-scoped
  // folders included. /api/drive/move already gated this for files and forms.
  it("403 when the actor can't edit the destination folder", async () => {
    m.page.findUnique.mockImplementation(async ({ where }: any) =>
      where.id === "p1" ? labPage() : pagesById[where.id] ?? null,
    );
    pagesById = {
      core: { workspaceType: "Lab", workspaceId: null, parentPageId: null, kind: "Folder", archivedAt: null },
    };
    vi.mocked(getPageAccess).mockImplementation((async (_u: string, id: string) => ({
      canView: true,
      canEdit: id === "p1",
      canComment: true,
    })) as never);

    const res = await call({ parentPageId: "core" });
    expect(res.status).toBe(403);
    expect((await res.json()).error).toMatch(/can't put things in that folder/i);
    expect(m.$transaction).not.toHaveBeenCalled();
  });

  it("allows the move when the actor can edit the destination folder", async () => {
    m.page.findUnique.mockImplementation(async ({ where }: any) =>
      where.id === "p1" ? labPage() : pagesById[where.id] ?? null,
    );
    pagesById = {
      ok: { workspaceType: "Lab", workspaceId: null, parentPageId: null, kind: "Folder", archivedAt: null },
    };
    const res = await call({ parentPageId: "ok" });
    expect(res.status).toBe(200);
  });

  it("lets an editor reorganise within the drive without manage-sharing rights", async () => {
    m.page.findUnique.mockResolvedValue(labPage());
    vi.mocked(canManageSharing).mockResolvedValue(false);
    expect((await call({ parentPageId: null })).status).toBe(200);
  });

  it("refuses an alumnus a move inside the Lab drive, whatever general access says", async () => {
    m.page.findUnique.mockResolvedValue(labPage());
    vi.mocked(getUserRoles).mockResolvedValue({ isAlumni: true } as never);
    const res = await call({ parentPageId: null });
    expect(res.status).toBe(403);
    expect(m.$transaction).not.toHaveBeenCalled();
    vi.mocked(getUserRoles).mockResolvedValue({ isAlumni: false } as never);
  });

  it("needs no folder check when moving to a drive's top level", async () => {
    m.page.findUnique.mockResolvedValue(labPage());
    const res = await call({ parentPageId: null });
    expect(res.status).toBe(200);
    expect(vi.mocked(getPageAccess).mock.calls.map((c) => c[1])).toEqual(["p1"]);
  });
});
describe("POST /api/pages/:id/move — into a notebook", () => {
  const notebook = { workspaceType: "Lab", workspaceId: null, parentPageId: null, kind: "Notebook", archivedAt: null };
  const mockPage = (page: Record<string, unknown>) =>
    m.page.findUnique.mockImplementation(async ({ where }: any) =>
      where.id === "p1" ? page : (pagesById[where.id] ?? null),
    );

  beforeEach(() => {
    pagesById = { nb1: notebook };
    vi.mocked(addToNotebook).mockReset();
  });

  it("files a doc into the notebook through addToNotebook and writes nothing itself", async () => {
    mockPage(labPage());
    const res = await call({ parentPageId: "nb1" });
    expect(res.status).toBe(200);
    expect(addToNotebook).toHaveBeenCalledWith("p1", "nb1", "u1");
    expect(m.$transaction).not.toHaveBeenCalled();
    expect(m.page.update).not.toHaveBeenCalled();
  });

  it("files a meeting note the same way", async () => {
    mockPage(labPage({ meetingNoteId: "m1" }));
    expect((await call({ parentPageId: "nb1" })).status).toBe(200);
    expect(addToNotebook).toHaveBeenCalledWith("p1", "nb1", "u1");
  });

  it("files into a notebook of another workspace without a workspace in the body", async () => {
    mockPage(projectPage());
    pagesById = { nb1: { ...notebook, workspaceType: "Lab", workspaceId: null } };
    expect((await call({ parentPageId: "nb1" })).status).toBe(200);
    expect(addToNotebook).toHaveBeenCalled();
  });

  it.each(["Folder", "Whiteboard", "Notebook"])("refuses a %s as a tab", async (kind) => {
    mockPage(labPage({ kind }));
    const res = await call({ parentPageId: "nb1" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/only documents/i);
    expect(addToNotebook).not.toHaveBeenCalled();
  });

  it("maps the library's refusal to its status", async () => {
    mockPage(labPage());
    vi.mocked(addToNotebook).mockRejectedValue(new NotebookError("You can't edit this notebook", 403));
    const res = await call({ parentPageId: "nb1" });
    expect(res.status).toBe(403);
    expect(m.$transaction).not.toHaveBeenCalled();
  });

  it("still 404s a trashed notebook", async () => {
    mockPage(labPage());
    pagesById = { nb1: { ...notebook, archivedAt: new Date() } };
    expect((await call({ parentPageId: "nb1" })).status).toBe(404);
    expect(addToNotebook).not.toHaveBeenCalled();
  });

  it("still refuses a plain doc as a parent", async () => {
    mockPage(labPage());
    pagesById = { d2: { ...notebook, kind: "FreeForm" } };
    expect((await call({ parentPageId: "d2" })).status).toBe(400);
    expect(addToNotebook).not.toHaveBeenCalled();
  });
});

describe("POST /api/pages/:id/move — names", () => {
  it("numbers the title instead of refusing, and still moves", async () => {
    m.page.findUnique.mockResolvedValue(labPage({ kind: "Folder" }));
    vi.mocked(uniqueTitle).mockResolvedValueOnce("Plans 2");
    pagesById = { dest: { id: "dest", parentPageId: null, kind: "Folder", workspaceType: "Lab", workspaceId: null, archivedAt: null } };
    const res = await call({ parentPageId: "dest" });
    expect(res.status).toBe(200);
    expect(m.page.update.mock.calls[0][0].data).toMatchObject({ parentPageId: "dest", title: "Plans 2" });
  });
});
