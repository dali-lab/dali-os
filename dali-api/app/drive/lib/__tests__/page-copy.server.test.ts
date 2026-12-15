import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock prisma and its dependencies before importing the module under test.
vi.mock("~/lib/db.server", () => ({
  prisma: {
    page: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
    },
    collabDocument: {
      findUnique: vi.fn(),
      create: vi.fn(),
    },
    slideDeck: {
      findUnique: vi.fn(),
      create: vi.fn(),
    },
  },
  Prisma: {},
}));

vi.mock("~/drive/lib/page-create.server", () => ({ createPage: vi.fn() }));
vi.mock("~/lib/live-deck.server", () => ({ ensureLiveDeck: vi.fn() }));
vi.mock("~/lib/pageAccess.server", () => ({
  PAGE_ACCESS_SELECT: {},
  getPageAccess: vi.fn(),
}));

import { prisma } from "~/lib/db.server";
import { getPageAccess } from "~/lib/pageAccess.server";
import { ensureLiveDeck } from "~/lib/live-deck.server";
import { createPage } from "~/drive/lib/page-create.server";
import { duplicatePage } from "../page-copy.server";

const mockPrisma = prisma as any;
const mockCreatePage = createPage as ReturnType<typeof vi.fn>;
const mockGetPageAccess = getPageAccess as ReturnType<typeof vi.fn>;

const SOURCE_PAGE = {
  id: "src-page-id",
  title: "My Document",
  workspaceType: "Lab" as const,
  workspaceId: null,
  parentPageId: null,
  kind: "FreeForm" as const,
  iconEmoji: null,
  coverImageUrl: null,
  archivedAt: null,
};

const NEW_PAGE_ID = "new-page-id";

beforeEach(() => {
  vi.clearAllMocks();
  mockPrisma.page.findUnique.mockResolvedValue(SOURCE_PAGE);
  mockGetPageAccess.mockResolvedValue({ canEdit: true, canView: true, canComment: true });
  mockPrisma.page.findFirst.mockResolvedValue(null);
  mockCreatePage.mockResolvedValue({ id: NEW_PAGE_ID });
  mockPrisma.collabDocument.findUnique.mockResolvedValue(null);
});

describe("duplicatePage", () => {
  it("byte-copies a deck's room state under the new page and marks the copy live", async () => {
    mockPrisma.page.findUnique.mockResolvedValue({ ...SOURCE_PAGE, kind: "Slides" });
    const state = Buffer.from([1, 2, 3]);
    mockPrisma.collabDocument.findUnique.mockResolvedValue({ state });
    await duplicatePage({ sourcePageId: SOURCE_PAGE.id, createdById: "user-1" });
    expect(mockPrisma.collabDocument.findUnique).toHaveBeenCalledWith({
      where: { name: `slides:${SOURCE_PAGE.id}:deck` },
      select: { state: true },
    });
    expect(mockPrisma.slideDeck.create).toHaveBeenCalledWith({
      data: { pageId: NEW_PAGE_ID, lastEditedById: "user-1" },
    });
    expect(mockPrisma.collabDocument.create).toHaveBeenCalledWith({
      data: { name: `slides:${NEW_PAGE_ID}:deck`, state },
    });
    expect(ensureLiveDeck).not.toHaveBeenCalled();
  });

  it("makes the copy of a deck with no room an empty live deck instead of leaving it without one", async () => {
    mockPrisma.page.findUnique.mockResolvedValue({ ...SOURCE_PAGE, kind: "Slides" });
    await duplicatePage({ sourcePageId: SOURCE_PAGE.id, createdById: "user-1" });
    expect(ensureLiveDeck).toHaveBeenCalledWith(NEW_PAGE_ID, "user-1");
    expect(mockPrisma.slideDeck.create).not.toHaveBeenCalled();
    expect(mockPrisma.collabDocument.create).not.toHaveBeenCalled();
  });

  it("does not make a copied document a deck", async () => {
    await duplicatePage({ sourcePageId: SOURCE_PAGE.id, createdById: "user-1" });
    expect(ensureLiveDeck).not.toHaveBeenCalled();
  });

  it("creates a new page with '(copy)' suffix", async () => {
    const result = await duplicatePage({
      sourcePageId: SOURCE_PAGE.id,
      createdById: "user-1",
    });

    expect(result.id).toBe(NEW_PAGE_ID);
    expect(mockCreatePage).toHaveBeenCalledWith(expect.objectContaining({ actor: { kind: "member", userId: "user-1" } }));
    expect(mockCreatePage).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          title: "My Document (copy)",
          isTemplate: false,
        }),
      }),
    );
  });

  it("uses titleOverride when provided", async () => {
    await duplicatePage({
      sourcePageId: SOURCE_PAGE.id,
      createdById: "user-1",
      titleOverride: "Custom title",
    });

    expect(mockCreatePage).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ title: "Custom title" }),
      }),
    );
  });

  it("copies the CollabDocument state when one exists", async () => {
    const stateBytes = new Uint8Array([1, 2, 3]) as Uint8Array<ArrayBuffer>;
    mockPrisma.collabDocument.findUnique.mockResolvedValue({ state: stateBytes });

    await duplicatePage({ sourcePageId: SOURCE_PAGE.id, createdById: "user-1" });

    expect(mockPrisma.collabDocument.create).toHaveBeenCalledWith({
      data: { name: `doc:${NEW_PAGE_ID}:body`, state: stateBytes },
    });
  });

  it("skips CollabDocument copy when source has no collab doc yet", async () => {
    mockPrisma.collabDocument.findUnique.mockResolvedValue(null);

    await duplicatePage({ sourcePageId: SOURCE_PAGE.id, createdById: "user-1" });

    expect(mockPrisma.collabDocument.create).not.toHaveBeenCalled();
  });

  it("throws when user lacks canEdit", async () => {
    mockGetPageAccess.mockResolvedValue({ canEdit: false, canView: true, canComment: false });

    await expect(
      duplicatePage({ sourcePageId: SOURCE_PAGE.id, createdById: "user-no-edit" }),
    ).rejects.toThrow("Permission denied");
  });

  it("hides a source the caller can't view, even when they can edit the target", async () => {
    mockGetPageAccess
      .mockResolvedValueOnce({ canEdit: false, canView: false, canComment: false })
      .mockResolvedValueOnce({ canEdit: true, canView: true, canComment: true });

    await expect(
      duplicatePage({
        sourcePageId: SOURCE_PAGE.id,
        createdById: "someone-else",
        workspaceTypeOverride: "Member",
        workspaceIdOverride: "someone-else",
      }),
    ).rejects.toThrow("Page not found");
    expect(mockCreatePage).not.toHaveBeenCalled();
  });

  it("checks view access on the source page and edit access on the target workspace", async () => {
    const source = { ...SOURCE_PAGE, workspaceType: "Member" as const, workspaceId: "owner-1" };
    mockPrisma.page.findUnique.mockResolvedValue(source);

    await duplicatePage({
      sourcePageId: source.id,
      createdById: "owner-1",
      workspaceTypeOverride: "Project",
      workspaceIdOverride: "proj-1",
      parentPageIdOverride: null,
    });

    expect(mockGetPageAccess).toHaveBeenNthCalledWith(1, "owner-1", source);
    expect(mockGetPageAccess).toHaveBeenNthCalledWith(
      2,
      "owner-1",
      expect.objectContaining({ workspaceType: "Project", workspaceId: "proj-1", parentPageId: null }),
    );
  });

  it("throws when source page is archived", async () => {
    mockPrisma.page.findUnique.mockResolvedValue({ ...SOURCE_PAGE, archivedAt: new Date() });

    await expect(
      duplicatePage({ sourcePageId: SOURCE_PAGE.id, createdById: "user-1" }),
    ).rejects.toThrow("Page not found");
  });
});
