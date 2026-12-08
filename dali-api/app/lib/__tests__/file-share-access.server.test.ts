import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/fileAccess.server", () => ({
  canManageFileSharing: vi.fn(),
  canViewFile: vi.fn(),
}));
vi.mock("~/lib/file-sharing.server", () => ({
  addFileShare: vi.fn(),
  removeFileShare: vi.fn(),
}));
vi.mock("~/lib/notify.server", () => ({ notify: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { canManageFileSharing, canViewFile } from "~/lib/fileAccess.server";
import { addFileShare, removeFileShare } from "~/lib/file-sharing.server";
import { notify } from "~/lib/notify.server";
import {
  requireFileShareManager,
  setFileGeneralAccess,
  shareFileWith,
  unshareFile,
  FileShareForbiddenError,
  FileShareNotFoundError,
  FileGeneralAccessError,
} from "../file-share-access.server";

const m = prisma as any;

const FILE = {
  id: "f1",
  title: "Budget.xlsx",
  projectId: null,
  workspaceType: "Lab",
  workspaceId: null,
  folderPageId: "folder-1",
  archivedAt: null,
  linkAccess: "Restricted",
  linkPermission: "View",
  project: null,
  versions: [{ uploadedById: "uploader" }],
};

beforeEach(() => {
  vi.clearAllMocks();
  m.$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(m));
  m.projectFile.findUnique.mockResolvedValue(FILE);
  m.page.findUnique.mockResolvedValue({ title: "Finance" });
  m.user.findUnique.mockResolvedValue({ id: "uploader", firstName: "Ada", lastName: "Lovelace" });
  vi.mocked(canManageFileSharing).mockResolvedValue(true);
  vi.mocked(canViewFile).mockResolvedValue(true);
  vi.mocked(addFileShare).mockResolvedValue({ ok: true, alreadyShared: false, changed: true });
});

describe("requireFileShareManager", () => {
  it("returns the dialog context with the uploader as owner and the folder as inherited access", async () => {
    const ctx = await requireFileShareManager("f1", "manager");
    expect(ctx).toEqual({
      file: { id: "f1", title: "Budget.xlsx", workspaceType: "Lab" },
      owner: { id: "uploader", name: "Ada Lovelace", isYou: false },
      linkAccess: "Restricted",
      linkPermission: "View",
      inFolder: true,
      folderGeneralAccess: { linkAccess: "Restricted", linkPermission: "View" },
      effectiveGeneralAccess: { linkAccess: "Restricted", linkPermission: "View" },
      inheritedAccess: { kind: "folder", name: "Finance" },
    });
  });

  it("shows what an Inherit file gets from its folder, or from the space default outside one", async () => {
    m.projectFile.findUnique.mockResolvedValue({ ...FILE, linkAccess: "Inherit" });
    expect((await requireFileShareManager("f1", "manager")).effectiveGeneralAccess).toEqual({
      linkAccess: "Restricted",
      linkPermission: "View",
    });
    m.projectFile.findUnique.mockResolvedValue({ ...FILE, linkAccess: "Inherit", folderPageId: null });
    const ctx = await requireFileShareManager("f1", "manager");
    expect(ctx.inFolder).toBe(false);
    expect(ctx.effectiveGeneralAccess).toEqual({ linkAccess: "LabMembers", linkPermission: "Edit" });
  });

  it("names the owner of a My Drive file and shows no inherited access", async () => {
    m.projectFile.findUnique.mockResolvedValue({ ...FILE, workspaceType: "Member", workspaceId: "me", folderPageId: null });
    m.user.findUnique.mockResolvedValue({ id: "me", firstName: "Grace", lastName: "Hopper" });
    const ctx = await requireFileShareManager("f1", "me");
    expect(ctx.owner).toEqual({ id: "me", name: "Grace Hopper", isYou: true });
    expect(ctx.inheritedAccess).toBeNull();
  });

  it("describes a project file and a loose Lab file", async () => {
    m.projectFile.findUnique.mockResolvedValue({
      ...FILE,
      folderPageId: null,
      projectId: "p1",
      project: { name: "Atlas" },
    });
    expect((await requireFileShareManager("f1", "m")).inheritedAccess).toEqual({ kind: "project", name: "Atlas" });
    m.projectFile.findUnique.mockResolvedValue({ ...FILE, folderPageId: null });
    expect((await requireFileShareManager("f1", "m")).inheritedAccess).toEqual({ kind: "lab", name: "the Lab" });
  });

  it("404s for a missing or archived file", async () => {
    m.projectFile.findUnique.mockResolvedValue(null);
    await expect(requireFileShareManager("f1", "m")).rejects.toBeInstanceOf(FileShareNotFoundError);
    m.projectFile.findUnique.mockResolvedValue({ ...FILE, archivedAt: new Date() });
    await expect(requireFileShareManager("f1", "m")).rejects.toBeInstanceOf(FileShareNotFoundError);
  });

  it("is forbidden for a viewer who cannot manage", async () => {
    vi.mocked(canManageFileSharing).mockResolvedValue(false);
    await expect(requireFileShareManager("f1", "viewer")).rejects.toBeInstanceOf(FileShareForbiddenError);
  });

  it("hides the file from someone who cannot even view it", async () => {
    vi.mocked(canManageFileSharing).mockResolvedValue(false);
    vi.mocked(canViewFile).mockResolvedValue(false);
    await expect(requireFileShareManager("f1", "stranger")).rejects.toBeInstanceOf(FileShareNotFoundError);
  });
});

describe("shareFileWith", () => {
  const args = { fileId: "f1", actorId: "manager", principalType: "User" as const, principalId: "u2", permission: "Edit" as const };

  it("adds the grant and notifies the person", async () => {
    await shareFileWith(args);
    expect(addFileShare).toHaveBeenCalledWith("f1", "manager", "User", "u2", "Edit", {
      request: undefined,
      via: undefined,
    });
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "document.shared_with_you",
        createdByUserId: "manager",
        message: { vars: { itemTitle: "Budget.xlsx" }, link: "/documents/file/f1" },
        recipients: [{ userId: "u2" }],
      }),
    );
  });

  it("does not write, audit or notify when the caller cannot manage", async () => {
    vi.mocked(canManageFileSharing).mockResolvedValue(false);
    await expect(shareFileWith(args)).rejects.toBeInstanceOf(FileShareForbiddenError);
    expect(addFileShare).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it("stays quiet on an unchanged grant", async () => {
    vi.mocked(addFileShare).mockResolvedValue({ ok: true, alreadyShared: true, changed: false });
    await shareFileWith(args);
    expect(notify).not.toHaveBeenCalled();
  });

  it("notifies nobody for a group grant", async () => {
    await shareFileWith({ ...args, principalType: "Group", principalId: "g1" });
    expect(notify).not.toHaveBeenCalled();
  });

  it("does not notify when sharing with yourself", async () => {
    await shareFileWith({ ...args, principalId: "manager" });
    expect(notify).not.toHaveBeenCalled();
  });

  it("passes the MCP tag and request through to the owner", async () => {
    const request = new Request("http://x");
    await shareFileWith({ ...args, via: "mcp", request });
    expect(addFileShare).toHaveBeenCalledWith("f1", "manager", "User", "u2", "Edit", { request, via: "mcp" });
  });
});

describe("unshareFile", () => {
  it("removes the grant through the owner", async () => {
    vi.mocked(removeFileShare).mockResolvedValue(true);
    await unshareFile({ fileId: "f1", actorId: "manager", shareId: "s1", via: "mcp" });
    expect(removeFileShare).toHaveBeenCalledWith("f1", "s1", "manager", { request: undefined, via: "mcp" });
  });

  it("requires the manager gate", async () => {
    vi.mocked(canManageFileSharing).mockResolvedValue(false);
    await expect(unshareFile({ fileId: "f1", actorId: "viewer", shareId: "s1" })).rejects.toBeInstanceOf(
      FileShareForbiddenError,
    );
    expect(removeFileShare).not.toHaveBeenCalled();
  });
});

describe("setFileGeneralAccess", () => {
  it("accepts Inherit and stores it with a View role", async () => {
    expect(await setFileGeneralAccess("f1", "manager", { linkAccess: "Inherit", linkPermission: "Edit" })).toEqual({
      linkAccess: "Inherit",
      linkPermission: "View",
    });
  });

  it("opens the file to lab members at the chosen level and emits file.access_changed", async () => {
    expect(await setFileGeneralAccess("f1", "manager", { linkAccess: "LabMembers", linkPermission: "Edit" })).toEqual({
      linkAccess: "LabMembers",
      linkPermission: "Edit",
    });
    expect(m.projectFile.update).toHaveBeenCalledWith({
      where: { id: "f1" },
      data: { linkAccess: "LabMembers", linkPermission: "Edit" },
    });
    expect(emit).toHaveBeenCalledExactlyOnceWith(m, {
      type: "file.access_changed",
      entityId: "f1",
      actor: { kind: "member", userId: "manager" },
      data: { linkAccess: "LabMembers", linkPermission: "Edit" },
      request: undefined,
    });
  });

  it("uses a passed transaction instead of opening one", async () => {
    const tx = { projectFile: { update: vi.fn() } } as any;
    await setFileGeneralAccess("f1", "manager", { linkAccess: "LabMembers", linkPermission: "View" }, tx);
    expect(tx.projectFile.update).toHaveBeenCalled();
    expect(m.$transaction).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith(tx, expect.objectContaining({ type: "file.access_changed" }));
  });

  it("emits nothing when the write throws", async () => {
    m.projectFile.update.mockRejectedValueOnce(new Error("boom"));
    await expect(
      setFileGeneralAccess("f1", "manager", { linkAccess: "LabMembers", linkPermission: "View" }),
    ).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });

  it("resets the level to View when restricting again", async () => {
    expect(await setFileGeneralAccess("f1", "manager", { linkAccess: "Restricted", linkPermission: "Edit" })).toEqual({
      linkAccess: "Restricted",
      linkPermission: "View",
    });
  });

  it.each(["Public", "SignedIn"] as const)("rejects %s access", async (linkAccess) => {
    await expect(
      setFileGeneralAccess("f1", "manager", { linkAccess, linkPermission: "View" }),
    ).rejects.toBeInstanceOf(FileGeneralAccessError);
    expect(m.projectFile.update).not.toHaveBeenCalled();
  });

  it("rejects a link that grants full access", async () => {
    await expect(
      setFileGeneralAccess("f1", "manager", { linkAccess: "LabMembers", linkPermission: "FullAccess" }),
    ).rejects.toThrow("Links can't grant full access");
    expect(m.projectFile.update).not.toHaveBeenCalled();
  });
});
