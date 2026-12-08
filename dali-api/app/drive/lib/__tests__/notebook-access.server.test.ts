import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({ prisma: { page: { findUnique: vi.fn() } } }));
vi.mock("~/lib/pageAccess.server", () => ({ getPageAccess: vi.fn(), PAGE_ACCESS_SELECT: { id: true } }));
vi.mock("~/lib/page-share-access.server", () => ({ canManageSharing: vi.fn() }));
vi.mock("~/lib/pages.server", () => ({ moveIntoNotebook: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { getPageAccess } from "~/lib/pageAccess.server";
import { canManageSharing } from "~/lib/page-share-access.server";
import { loadShareableNotebook, NotebookError } from "~/drive/lib/notebook-access.server";

const m = prisma as any;
const notebook = { id: "nb1", kind: "Notebook", archivedAt: null, workspaceType: "Core", workspaceId: null };

async function rejection(p: Promise<unknown>) {
  const err = await p.then(
    () => null,
    (e) => e,
  );
  expect(err).toBeInstanceOf(NotebookError);
  return err as NotebookError;
}

beforeEach(() => {
  vi.resetAllMocks();
  m.page.findUnique.mockResolvedValue(notebook);
  vi.mocked(getPageAccess).mockResolvedValue({ canView: true, canEdit: true, canComment: true } as never);
  vi.mocked(canManageSharing).mockResolvedValue(true);
});

describe("loadShareableNotebook", () => {
  it("returns a notebook the actor can edit and share", async () => {
    expect(await loadShareableNotebook("nb1", "u1")).toBe(notebook);
    expect(canManageSharing).toHaveBeenCalledWith(notebook, "u1");
  });

  it("refuses an editor who cannot share it, such as one whose edit came from a meeting", async () => {
    vi.mocked(canManageSharing).mockResolvedValue(false);

    expect((await rejection(loadShareableNotebook("nb1", "u1"))).status).toBe(403);
  });

  it("404s a notebook the actor cannot see, without asking about sharing", async () => {
    vi.mocked(getPageAccess).mockResolvedValue({ canView: false, canEdit: false, canComment: false } as never);

    expect((await rejection(loadShareableNotebook("nb1", "u1"))).status).toBe(404);
    expect(canManageSharing).not.toHaveBeenCalled();
  });

  it("403s a notebook the actor can only view, without asking about sharing", async () => {
    vi.mocked(getPageAccess).mockResolvedValue({ canView: true, canEdit: false, canComment: true } as never);

    expect((await rejection(loadShareableNotebook("nb1", "u1"))).status).toBe(403);
    expect(canManageSharing).not.toHaveBeenCalled();
  });

  it("404s a page that is not a live notebook", async () => {
    m.page.findUnique.mockResolvedValue({ ...notebook, archivedAt: new Date() });

    expect((await rejection(loadShareableNotebook("nb1", "u1"))).status).toBe(404);
  });
});
