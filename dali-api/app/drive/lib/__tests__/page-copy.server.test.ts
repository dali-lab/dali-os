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
vi.mock("~/lib/roles", () => ({ isLabMember: vi.fn() }));
vi.mock("~/drive/lib/copy-destination.server", () => ({
  canAddBeside: vi.fn(),
  resolveCopyDestination: vi.fn(),
  driveOf: (r: any) => ({ workspaceType: r.workspaceType, workspaceId: r.workspaceId }),
  sameDrive: (a: any, b: any) => a.workspaceType === b.workspaceType && a.workspaceId === b.workspaceId,
}));

import { prisma } from "~/lib/db.server";
import { getPageAccess } from "~/lib/pageAccess.server";
import { isLabMember } from "~/lib/roles";
import { ensureLiveDeck } from "~/lib/live-deck.server";
import { createPage } from "~/drive/lib/page-create.server";
import { canAddBeside, resolveCopyDestination } from "~/drive/lib/copy-destination.server";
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
  linkAccess: "LabMembers" as string,
  linkPermission: "Edit" as string,
};

const NEW_PAGE_ID = "new-page-id";

beforeEach(() => {
  vi.clearAllMocks();
  mockPrisma.page.findUnique.mockResolvedValue(SOURCE_PAGE);
  mockGetPageAccess.mockResolvedValue({ canEdit: true, canView: true, canComment: true });
  vi.mocked(canAddBeside).mockResolvedValue(true);
  vi.mocked(resolveCopyDestination).mockImplementation(async (_user, target) => ({ ok: true, dest: target.drive!, folderId: target.folderId, depth: -1 }));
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

  it("puts the copy in My Drive for a viewer who can't add beside the source", async () => {
    vi.mocked(canAddBeside).mockResolvedValue(false);
    vi.mocked(isLabMember).mockResolvedValue(true);
    mockGetPageAccess.mockResolvedValue({ canEdit: false, canView: true, canComment: false });
    expect(await duplicatePage({ sourcePageId: SOURCE_PAGE.id, createdById: "viewer" })).toEqual({ id: NEW_PAGE_ID, inMyDrive: true });
    expect(mockCreatePage.mock.calls[0][0].data).toMatchObject({ workspaceType: "Member", workspaceId: "viewer", parentPageId: null, linkAccess: "Inherit", linkPermission: "View" });
  });

  it("doesn't say My Drive when the original is there too", async () => {
    mockPrisma.page.findUnique.mockResolvedValue({ ...SOURCE_PAGE, workspaceType: "Member", workspaceId: "user-1" });
    expect((await duplicatePage({ sourcePageId: SOURCE_PAGE.id, createdById: "user-1" })).inMyDrive).toBe(false);
  });

  it("refuses someone who has no My Drive and can't add beside the source", async () => {
    vi.mocked(canAddBeside).mockResolvedValue(false);
    vi.mocked(isLabMember).mockResolvedValue(false);
    await expect(duplicatePage({ sourcePageId: SOURCE_PAGE.id, createdById: "user-no-add" })).rejects.toMatchObject({
      status: 403,
      message: "You can't add to the place this is in",
    });
    expect(mockCreatePage).not.toHaveBeenCalled();
  });

  it("refuses a named target the caller can't add to, whatever they can do to the source", async () => {
    vi.mocked(resolveCopyDestination).mockResolvedValue({ ok: false, status: 403, error: "You can't add to that drive" });
    await expect(
      duplicatePage({ sourcePageId: SOURCE_PAGE.id, createdById: "user-1", workspaceTypeOverride: "Core", workspaceIdOverride: null, parentPageIdOverride: null }),
    ).rejects.toMatchObject({ status: 403, message: "You can't add to that drive" });
    expect(mockCreatePage).not.toHaveBeenCalled();
  });

  it.each([
    ["LabMembers", "Edit", "Inherit", "View"],
    ["Restricted", "View", "Restricted", "View"],
    ["Inherit", "View", "Inherit", "View"],
    ["Public", "View", "Inherit", "View"],
    ["Partners", "View", "Inherit", "View"],
  ])("doesn't carry sharing to a copy beside the source, but keeps a restricted one restricted: %s/%s", async (linkAccess, linkPermission, access, permission) => {
    mockPrisma.page.findUnique.mockResolvedValue({ ...SOURCE_PAGE, linkAccess, linkPermission });
    await duplicatePage({ sourcePageId: SOURCE_PAGE.id, createdById: "user-1" });
    expect(mockCreatePage.mock.calls[0][0].data).toMatchObject({ linkAccess: access, linkPermission: permission });
  });

  it("gives a copy in a named target the access of the place it lands in", async () => {
    mockPrisma.page.findUnique.mockResolvedValue({ ...SOURCE_PAGE, linkAccess: "Restricted", linkPermission: "View" });
    await duplicatePage({ sourcePageId: SOURCE_PAGE.id, createdById: "user-1", workspaceTypeOverride: "Lab", workspaceIdOverride: null, parentPageIdOverride: "folder" });
    expect(mockCreatePage.mock.calls[0][0].data).toMatchObject({ parentPageId: "folder", linkAccess: "Inherit", linkPermission: "View" });
  });

  it("hides a source the caller can't view, even when they can edit the target", async () => {
    mockGetPageAccess.mockResolvedValue({ canEdit: false, canView: false, canComment: false });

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

  it("checks view access on the source page and the right to add to the target", async () => {
    const source = { ...SOURCE_PAGE, workspaceType: "Member" as const, workspaceId: "owner-1" };
    mockPrisma.page.findUnique.mockResolvedValue(source);

    await duplicatePage({
      sourcePageId: source.id,
      createdById: "owner-1",
      workspaceTypeOverride: "Project",
      workspaceIdOverride: "proj-1",
      parentPageIdOverride: null,
    });

    expect(mockGetPageAccess).toHaveBeenCalledWith("owner-1", source, undefined);
    expect(resolveCopyDestination).toHaveBeenCalledWith(
      "owner-1",
      { folderId: null, drive: { workspaceType: "Project", workspaceId: "proj-1" } },
      undefined,
    );
  });

  it("throws when source page is archived", async () => {
    mockPrisma.page.findUnique.mockResolvedValue({ ...SOURCE_PAGE, archivedAt: new Date() });

    await expect(
      duplicatePage({ sourcePageId: SOURCE_PAGE.id, createdById: "user-1" }),
    ).rejects.toThrow("Page not found");
  });
});
