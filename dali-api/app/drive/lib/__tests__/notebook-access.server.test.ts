import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({ prisma: { page: { findUnique: vi.fn() } } }));
vi.mock("~/lib/pageAccess.server", () => ({ getPageAccess: vi.fn(), PAGE_ACCESS_SELECT: { id: true } }));
vi.mock("~/lib/page-share-access.server", () => ({ canManageSharing: vi.fn() }));
vi.mock("~/lib/pages.server", () => ({ moveIntoNotebook: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { getPageAccess } from "~/lib/pageAccess.server";
import { canManageSharing } from "~/lib/page-share-access.server";
import { addToNotebook, loadShareableNotebook, NotebookError } from "~/drive/lib/notebook-access.server";
import { moveIntoNotebook } from "~/lib/pages.server";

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

describe("addToNotebook for a meeting note", () => {
  const note = { id: "p1", kind: "FreeForm", archivedAt: null, workspaceType: "Lab", workspaceId: null, meetingNoteId: "m1" };
  const core = { ...notebook, workspaceType: "Core" };
  const lab = { ...notebook, workspaceType: "Lab" };

  function setup(target: Record<string, unknown>, page: Record<string, unknown> = note) {
    m.page.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) =>
      where.id === "nb1" ? target : page,
    );
  }

  it("moves it into another space when the actor can share that notebook", async () => {
    setup(core);

    await addToNotebook("p1", "nb1", "u1");

    expect(moveIntoNotebook).toHaveBeenCalledWith("p1", "nb1", undefined, "u1");
  });

  it("refuses a move out of its space into a notebook the actor cannot share", async () => {
    setup(core);
    vi.mocked(canManageSharing).mockResolvedValue(false);

    expect((await rejection(addToNotebook("p1", "nb1", "u1"))).status).toBe(403);
    expect(moveIntoNotebook).not.toHaveBeenCalled();
  });

  it("does not ask about sharing for a move inside its space", async () => {
    setup(lab);
    vi.mocked(canManageSharing).mockResolvedValue(false);

    await addToNotebook("p1", "nb1", "u1");

    expect(moveIntoNotebook).toHaveBeenCalled();
  });

  it("does not ask about sharing for a plain document leaving its space", async () => {
    setup(core, { ...note, meetingNoteId: null });
    vi.mocked(canManageSharing).mockResolvedValue(false);

    await addToNotebook("p1", "nb1", "u1");

    expect(moveIntoNotebook).toHaveBeenCalled();
  });
});
