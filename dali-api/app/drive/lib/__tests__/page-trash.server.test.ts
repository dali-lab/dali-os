import { describe, it, expect, vi, beforeEach } from "vitest";

const h = vi.hoisted(() => ({
  findUnique: vi.fn(),
  findMany: vi.fn(),
  update: vi.fn(),
  updateMany: vi.fn(),
  fileUpdateMany: vi.fn(),
  del: vi.fn(),
  deleteDocs: vi.fn(),
  collectSubtree: vi.fn(),
  transaction: vi.fn(),
}));

vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/db.server", () => {
  const prisma: Record<string, unknown> = {
    page: { findUnique: h.findUnique, findMany: h.findMany, update: h.update, updateMany: h.updateMany, delete: h.del },
    collabDocument: { deleteMany: h.deleteDocs },
    projectFile: { updateMany: h.fileUpdateMany },
  };
  prisma.$transaction = h.transaction;
  return { prisma };
});
vi.mock("~/lib/s3.server", () => ({ deleteObject: vi.fn() }));
vi.mock("~/lib/pages.server", () => ({ MAX_PAGE_DEPTH: 6, collectSubtree: h.collectSubtree }));

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { pageDocName } from "~/collab/roomName";
import { deleteObject } from "~/lib/s3.server";
import { trashPage, restorePageSubtree, purgePage } from "../page-trash.server";

const db = prisma as never;
const AT = new Date("2026-11-20T15:00:00Z");
const pageRow = { kind: "FreeForm", title: "Notes", workspaceType: "Project", workspaceId: "p1" };

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(emit).mockResolvedValue(undefined as never);
  vi.mocked(deleteObject).mockResolvedValue(undefined);
  h.transaction.mockImplementation((arg: unknown) =>
    typeof arg === "function" ? (arg as (d: unknown) => unknown)(db) : Promise.all(arg as unknown[]),
  );
});

describe("trashPage", () => {
  beforeEach(() => {
    h.findUnique.mockResolvedValue(pageRow);
    h.updateMany.mockResolvedValue({ count: 1 });
  });

  it("trashes the root and every live descendant at one instant with the extra fields, then emits", async () => {
    h.collectSubtree.mockResolvedValue({ ids: ["c1", "c2"], height: 2 });
    const request = new Request("https://x.test/a");

    const out = await trashPage({
      pageId: "root",
      actorId: "u1",
      request,
      data: { labListing: "None" },
      auditMetadata: { notebook: true },
    });

    expect(out).toEqual({ archivedDescendants: 2, archivedFiles: 0 });
    const [rootCall, kidsCall] = h.updateMany.mock.calls;
    expect(rootCall[0]).toEqual({
      where: { id: "root", archivedAt: null },
      data: { labListing: "None", archivedAt: expect.any(Date) },
    });
    expect(kidsCall[0]).toEqual({
      where: { id: { in: ["c1", "c2"] }, archivedAt: null },
      data: { labListing: "None", archivedAt: rootCall[0].data.archivedAt },
    });
    expect(emit).toHaveBeenCalledWith(db, {
      type: "document.trashed",
      entityId: "root",
      actor: { kind: "member", userId: "u1" },
      data: { pageKind: "FreeForm", workspaceType: "Project", workspaceId: "p1", descendants: 2 },
      request,
      auditMetadata: { soft: true, notebook: true },
    });
  });

  it("emits notebook.trashed for a notebook", async () => {
    h.collectSubtree.mockResolvedValue({ ids: [], height: 0 });

    await trashPage({ pageId: "root", actorId: "u1", notebook: true });

    expect(vi.mocked(emit).mock.calls[0][1]).toMatchObject({ type: "notebook.trashed", entityId: "root" });
  });

  it("writes no descendants for a page with no children", async () => {
    h.collectSubtree.mockResolvedValue({ ids: [], height: 0 });

    expect(await trashPage({ pageId: "root", actorId: "u1" })).toEqual({ archivedDescendants: 0, archivedFiles: 0 });
    expect(h.updateMany).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledTimes(1);
  });

  it("trashes the files filed in the folder and its subfolders at the same instant when asked", async () => {
    h.collectSubtree.mockResolvedValue({ ids: ["c1"], height: 1 });
    h.fileUpdateMany.mockResolvedValue({ count: 3 });

    const out = await trashPage({ pageId: "root", actorId: "u1", files: true });

    expect(out).toEqual({ archivedDescendants: 1, archivedFiles: 3 });
    expect(h.fileUpdateMany).toHaveBeenCalledWith({
      where: { folderPageId: { in: ["root", "c1"] }, archivedAt: null },
      data: { archivedAt: h.updateMany.mock.calls[0][0].data.archivedAt },
    });
  });

  it("leaves files alone unless asked", async () => {
    h.collectSubtree.mockResolvedValue({ ids: ["c1"], height: 1 });
    await trashPage({ pageId: "root", actorId: "u1" });
    expect(h.fileUpdateMany).not.toHaveBeenCalled();
  });

  it("does not look up descendants when subtree is false", async () => {
    await trashPage({ pageId: "root", actorId: "u1", subtree: false });

    expect(h.collectSubtree).not.toHaveBeenCalled();
    expect(h.updateMany).toHaveBeenCalledTimes(1);
    expect(vi.mocked(emit).mock.calls[0][1]).toMatchObject({ data: { descendants: 0 } });
  });

  it("emits nothing and leaves descendants alone when the root is already in the trash", async () => {
    h.collectSubtree.mockResolvedValue({ ids: ["c1"], height: 1 });
    h.updateMany.mockResolvedValue({ count: 0 });

    expect(await trashPage({ pageId: "root", actorId: "u1" })).toEqual({ archivedDescendants: 0, archivedFiles: 0 });
    expect(h.updateMany).toHaveBeenCalledTimes(1);
    expect(emit).not.toHaveBeenCalled();
  });

  it("does nothing for a page that does not exist", async () => {
    h.findUnique.mockResolvedValue(null);

    expect(await trashPage({ pageId: "gone", actorId: "u1" })).toEqual({ archivedDescendants: 0, archivedFiles: 0 });
    expect(h.transaction).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("emits nothing when a write throws", async () => {
    h.collectSubtree.mockResolvedValue({ ids: ["c1"], height: 1 });
    h.updateMany.mockResolvedValueOnce({ count: 1 }).mockRejectedValueOnce(new Error("boom"));

    await expect(trashPage({ pageId: "root", actorId: "u1" })).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
    expect(deleteObject).not.toHaveBeenCalled();
  });

  it("uses a passed transaction instead of opening one", async () => {
    const tx = { page: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) } };
    h.collectSubtree.mockResolvedValue({ ids: [], height: 0 });

    await trashPage({ pageId: "root", actorId: "u1" }, tx as never);

    expect(h.transaction).not.toHaveBeenCalled();
    expect(tx.page.updateMany).toHaveBeenCalledTimes(1);
    expect(h.updateMany).not.toHaveBeenCalled();
    expect(vi.mocked(emit).mock.calls[0][0]).toBe(tx);
  });

  it("records a system actor and the mcp channel when there is no member", async () => {
    await trashPage({ pageId: "root", actorId: null, via: "mcp", subtree: false });

    expect(vi.mocked(emit).mock.calls[0][1]).toMatchObject({
      actor: { kind: "system" },
      auditMetadata: { soft: true, via: "mcp" },
    });
  });
});

describe("restorePageSubtree", () => {
  beforeEach(() => h.update.mockResolvedValue({}));

  it("restores the root and, level by level, the descendants trashed at the same instant, then emits", async () => {
    h.findUnique.mockResolvedValueOnce({ title: "Notes" }).mockResolvedValueOnce({ archivedAt: AT });
    h.findMany.mockResolvedValueOnce([{ id: "c1" }]).mockResolvedValueOnce([{ id: "g1" }]).mockResolvedValueOnce([]);
    const request = new Request("https://x.test/a");

    await restorePageSubtree({ pageId: "root", actorId: "u1", request });

    expect(h.update).toHaveBeenCalledWith({ where: { id: "root" }, data: { archivedAt: null } });
    expect(h.findMany.mock.calls[0][0].where).toEqual({ parentPageId: { in: ["root"] }, archivedAt: AT });
    expect(h.findMany.mock.calls[1][0].where).toEqual({ parentPageId: { in: ["c1"] }, archivedAt: AT });
    expect(h.updateMany.mock.calls).toEqual([[{ where: { id: { in: ["c1", "g1"] } }, data: { archivedAt: null } }]]);
    expect(emit).toHaveBeenCalledWith(db, {
      type: "document.restored",
      entityId: "root",
      actor: { kind: "member", userId: "u1" },
      data: { descendants: 2 },
      request,
      auditMetadata: { type: "doc", title: "Notes" },
    });
  });

  it("restores the files trashed with the folder, but not ones trashed earlier", async () => {
    h.findUnique.mockResolvedValueOnce({ title: "Notes", archivedAt: AT }).mockResolvedValueOnce({ archivedAt: AT });
    h.findMany.mockResolvedValueOnce([{ id: "c1" }]).mockResolvedValueOnce([]);

    await restorePageSubtree({ pageId: "root", actorId: "u1" });

    expect(h.fileUpdateMany).toHaveBeenCalledWith({
      where: { folderPageId: { in: ["root", "c1"] }, archivedAt: AT },
      data: { archivedAt: null },
    });
  });

  it("restores only the page itself when subtree is false", async () => {
    h.findUnique.mockResolvedValue({ title: "Notes", archivedAt: AT });

    await restorePageSubtree({ pageId: "root", actorId: "u1", subtree: false });

    expect(h.update).toHaveBeenCalledWith({ where: { id: "root" }, data: { archivedAt: null } });
    expect(h.findMany).not.toHaveBeenCalled();
    expect(h.updateMany).not.toHaveBeenCalled();
    expect(h.fileUpdateMany).not.toHaveBeenCalled();
  });

  it("detaches the page from its trashed folder when re-homing it", async () => {
    h.findUnique.mockResolvedValue({ title: "Notes", archivedAt: AT });
    h.findMany.mockResolvedValue([]);

    await restorePageSubtree({ pageId: "root", actorId: "u1", rehome: true });

    expect(h.update).toHaveBeenCalledWith({ where: { id: "root" }, data: { archivedAt: null, parentPageId: null } });
  });

  it("keeps a personal note's title out of the restore audit metadata", async () => {
    h.findUnique.mockResolvedValue({ archivedAt: null, title: "Private", workspaceType: "Member" });

    await restorePageSubtree({ pageId: "root", actorId: "u1" });

    expect(vi.mocked(emit).mock.calls[0][1].auditMetadata).toEqual({ type: "doc" });
  });

  it("leaves children alone when the root was not in the trash", async () => {
    h.findUnique.mockResolvedValue({ archivedAt: null, title: "Notes" });

    await restorePageSubtree({ pageId: "root", actorId: "u1" });

    expect(h.update).toHaveBeenCalledTimes(1);
    expect(h.findMany).not.toHaveBeenCalled();
    expect(h.updateMany).not.toHaveBeenCalled();
    expect(vi.mocked(emit).mock.calls[0][1]).toMatchObject({ data: { descendants: 0 } });
  });

  it("emits nothing when a write throws", async () => {
    h.findUnique.mockResolvedValue({ archivedAt: null, title: "Notes" });
    const tx = { page: { update: vi.fn().mockRejectedValue(new Error("boom")), updateMany: vi.fn() } };

    await expect(restorePageSubtree({ pageId: "root", actorId: "u1" }, tx as never)).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });

  it("uses a passed transaction and records a system actor for no member", async () => {
    const tx = { page: { update: vi.fn().mockResolvedValue({}), updateMany: vi.fn() } };
    h.findUnique.mockResolvedValue({ archivedAt: null, title: "Notes" });

    await restorePageSubtree({ pageId: "root", actorId: null, via: "mcp" }, tx as never);

    expect(h.transaction).not.toHaveBeenCalled();
    expect(tx.page.update).toHaveBeenCalledTimes(1);
    expect(h.update).not.toHaveBeenCalled();
    expect(vi.mocked(emit).mock.calls[0][1]).toMatchObject({
      actor: { kind: "system" },
      auditMetadata: { type: "doc", title: "Notes", via: "mcp" },
    });
  });
});

describe("purgePage", () => {
  beforeEach(() => h.findUnique.mockResolvedValue(pageRow));

  it("deletes the collab document and the page, then emits", async () => {
    const request = new Request("https://x.test/a");

    await purgePage({ pageId: "root", actorId: "u1", request });

    expect(h.deleteDocs).toHaveBeenCalledWith({ where: { name: pageDocName("root") } });
    expect(h.del).toHaveBeenCalledWith({ where: { id: "root" } });
    expect(emit).toHaveBeenCalledWith(db, {
      type: "document.purged",
      entityId: "root",
      actor: { kind: "member", userId: "u1" },
      data: { pageKind: "FreeForm", workspaceType: "Project", workspaceId: "p1" },
      request,
      auditMetadata: { type: "doc", title: "Notes" },
    });
  });

  it("keeps a personal note's title out of the purge audit metadata", async () => {
    h.findUnique.mockResolvedValue({ ...pageRow, title: "Private", workspaceType: "Member", workspaceId: "u1" });

    await purgePage({ pageId: "root", actorId: "u1" });

    expect(vi.mocked(emit).mock.calls[0][1]).toMatchObject({ type: "document.purged", auditMetadata: { type: "doc" } });
  });

  it("emits note.purged with no title for a personal note delete", async () => {
    h.findUnique.mockResolvedValue({ ...pageRow, workspaceType: "Member", workspaceId: "u1" });

    await purgePage({ pageId: "root", actorId: "u1", personalNote: true });

    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "note.purged",
      entityId: "root",
      actor: { kind: "member", userId: "u1" },
      data: {},
      request: undefined,
    });
  });

  it("deletes the stored link preview, and a storage failure doesn't fail the purge", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(deleteObject).mockRejectedValue(new Error("down"));
    await purgePage({ pageId: "root", actorId: "u1" });
    expect(deleteObject).toHaveBeenCalledWith("link-previews/document/root.png");
  });

  it("does nothing for a page that does not exist", async () => {
    h.findUnique.mockResolvedValue(null);

    await purgePage({ pageId: "gone", actorId: "u1" });

    expect(h.transaction).not.toHaveBeenCalled();
    expect(h.del).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("emits nothing when the delete throws", async () => {
    h.del.mockRejectedValue(new Error("boom"));

    await expect(purgePage({ pageId: "root", actorId: "u1" })).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });

  it("uses a passed transaction and records a system actor for no member", async () => {
    const tx = { page: { delete: vi.fn() }, collabDocument: { deleteMany: vi.fn() } };

    await purgePage({ pageId: "root", actorId: null }, tx as never);

    expect(h.transaction).not.toHaveBeenCalled();
    expect(tx.page.delete).toHaveBeenCalledWith({ where: { id: "root" } });
    expect(h.del).not.toHaveBeenCalled();
    expect(vi.mocked(emit).mock.calls[0][1]).toMatchObject({ actor: { kind: "system" } });
  });
});
