import { describe, it, expect, vi, beforeEach } from "vitest";

const h = vi.hoisted(() => ({
  pageFindUnique: vi.fn(),
  pageFindMany: vi.fn(),
  pageDelete: vi.fn(),
  fileFindMany: vi.fn(),
  deleteDocs: vi.fn(),
  collectSubtree: vi.fn(),
  purgeFile: vi.fn(),
  order: [] as string[],
}));

vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/db.server", () => {
  const prisma: Record<string, unknown> = {
    page: { findUnique: h.pageFindUnique, findMany: h.pageFindMany, delete: h.pageDelete },
    collabDocument: { deleteMany: h.deleteDocs },
    projectFile: { findMany: h.fileFindMany },
  };
  prisma.$transaction = (fn: (d: unknown) => unknown) => fn(prisma);
  return { prisma };
});
vi.mock("~/lib/pages.server", () => ({ MAX_PAGE_DEPTH: 6, collectSubtree: h.collectSubtree }));
vi.mock("~/drive/lib/file-lifecycle.server", () => ({ purgeFile: h.purgeFile }));

import { purgePageSubtree } from "../page-trash.server";

const AT = new Date("2026-11-20T15:00:00Z");
const below = (over: Record<string, unknown> = {}) => ({ kind: "FreeForm", folderType: null, archivedAt: AT, ...over });

beforeEach(() => {
  vi.resetAllMocks();
  h.order.length = 0;
  h.pageFindUnique.mockImplementation(async ({ where }: { where: { id: string } }) =>
    where.id === "gone" ? null : { kind: "Folder", title: where.id, workspaceType: "Lab", workspaceId: null, folderType: null },
  );
  h.collectSubtree.mockResolvedValue({ ids: ["a", "a1", "b"], height: 2 });
  h.pageFindMany.mockResolvedValue([below(), below(), below()]);
  h.fileFindMany.mockResolvedValue([{ id: "f1", archivedAt: AT }]);
  h.pageDelete.mockImplementation(async ({ where }: { where: { id: string } }) => void h.order.push(where.id));
  h.purgeFile.mockImplementation(async ({ fileId }: { fileId: string }) => void h.order.push(`file:${fileId}`));
});

describe("purgePageSubtree", () => {
  it("deletes the files, then the pages deepest first, then the page itself", async () => {
    expect(await purgePageSubtree({ pageId: "root", actorId: "u1" })).toEqual({ ok: true, pages: 4, files: 1 });
    expect(h.order).toEqual(["file:f1", "b", "a1", "a", "root"]);
    expect(h.collectSubtree).toHaveBeenCalledWith("root", { includeArchived: true });
  });

  it("refuses while anything inside is still live, and deletes nothing", async () => {
    h.pageFindMany.mockResolvedValue([below(), below({ archivedAt: null }), below()]);
    expect(await purgePageSubtree({ pageId: "root", actorId: "u1" })).toMatchObject({ ok: false, status: 409 });
    h.pageFindMany.mockResolvedValue([below(), below(), below()]);
    h.fileFindMany.mockResolvedValue([{ id: "f1", archivedAt: null }]);
    expect(await purgePageSubtree({ pageId: "root", actorId: "u1" })).toMatchObject({ ok: false, status: 409 });
    expect(h.order).toEqual([]);
  });

  it("refuses a folder that holds a form", async () => {
    h.pageFindMany.mockResolvedValue([below(), below({ kind: "Form" }), below()]);
    const out = await purgePageSubtree({ pageId: "root", actorId: "u1" });
    expect(out).toMatchObject({ ok: false, status: 409 });
    expect(h.order).toEqual([]);
  });

  it("refuses a Drive root, as the root itself or inside", async () => {
    h.pageFindUnique.mockResolvedValueOnce({ folderType: "Root" });
    expect(await purgePageSubtree({ pageId: "root", actorId: "u1" })).toMatchObject({ ok: false, status: 400 });
    h.pageFindMany.mockResolvedValue([below({ folderType: "Root" }), below(), below()]);
    expect(await purgePageSubtree({ pageId: "root", actorId: "u1" })).toMatchObject({ ok: false, status: 400 });
    expect(h.order).toEqual([]);
  });

  it("deletes a page with nothing under it without looking for children", async () => {
    h.collectSubtree.mockResolvedValue({ ids: [], height: 0 });
    h.fileFindMany.mockResolvedValue([]);
    expect(await purgePageSubtree({ pageId: "leaf", actorId: "u1" })).toEqual({ ok: true, pages: 1, files: 0 });
    expect(h.pageFindMany).not.toHaveBeenCalled();
    expect(h.order).toEqual(["leaf"]);
  });

  it("does nothing for a page that is already gone", async () => {
    expect(await purgePageSubtree({ pageId: "gone", actorId: "u1" })).toEqual({ ok: true, pages: 0, files: 0 });
    expect(h.order).toEqual([]);
  });
});
