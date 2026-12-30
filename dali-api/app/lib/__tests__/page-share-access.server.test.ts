import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    page: { findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    projectFile: { count: vi.fn() },
    groupDefinition: { findUnique: vi.fn() },
    user: { findUnique: vi.fn() },
    instructorAssignment: { findFirst: vi.fn() },
    projectPartner: { findFirst: vi.fn() },
    $transaction: vi.fn().mockResolvedValue([]),
  },
}));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn(), isProjectMember: vi.fn() }));
vi.mock("~/lib/page-sharing.server", () => ({ sharePermissionFor: vi.fn() }));
vi.mock("~/lib/pages.server", () => ({ collectSubtree: vi.fn() }));
vi.mock("~/lib/pageAccess.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/pageAccess.server")>()),
  getPageAccess: vi.fn(),
}));
vi.mock("~/lib/lab-documents.server", () => ({ labDocAccess: vi.fn() }));
vi.mock("~/members/lib/personal-notes.server", () => ({ noteAccess: vi.fn() }));
vi.mock("~/partners/lib/partner-access", () => ({
  activeProjectPartnerWhere: () => ({ status: "Active" }),
}));
vi.mock("~/lib/notify.server", () => ({ notify: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { collectSubtree } from "~/lib/pages.server";
import { isCore, isProjectMember } from "~/lib/roles";
import { runWithoutElevatedRoles } from "~/lib/elevated-roles.server";
import { sharePermissionFor } from "~/lib/page-sharing.server";
import { getPageAccess } from "~/lib/pageAccess.server";
import { labDocAccess } from "~/lib/lab-documents.server";
import { noteAccess } from "~/members/lib/personal-notes.server";
import { emit } from "~/lib/events/emit.server";
import { notify } from "~/lib/notify.server";
import {
  setFolderLimit,
  countFolderContents,
  setGeneralAccess,
  canManageSharing,
  requirePageShareManager,
  notifyDocumentShared,
  PageShareForbiddenError,
  PageShareNotFoundError,
  GeneralAccessError,
} from "~/lib/page-share-access.server";

const m = prisma as any;

const OPEN_ACCESS = { canView: true, canEdit: true, canComment: true, sources: [], limited: false };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getPageAccess).mockResolvedValue(OPEN_ACCESS as never);
  m.page.findUnique.mockResolvedValue({ kind: "Folder" });
  m.groupDefinition.findUnique.mockResolvedValue({ id: "grp_core" });
  m.$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(m));
  vi.mocked(collectSubtree).mockResolvedValue({ ids: [], height: 0 });
});

describe("setFolderLimit", () => {
  beforeEach(() => {
    m.page.update.mockResolvedValue({});
  });

  it("limits a folder: the scope is people-only and the group columns stay clear", async () => {
    await expect(setFolderLimit("f1", "u1", { limited: true })).resolves.toEqual({ limited: true });
    expect(m.page.update).toHaveBeenCalledWith({
      where: { id: "f1" },
      data: { scopeKind: "Private", scopeGroupId: null, scopePermission: null },
    });
  });

  it("lifts the limit", async () => {
    await expect(setFolderLimit("f1", "u1", { limited: false })).resolves.toEqual({ limited: false });
    expect(m.page.update).toHaveBeenCalledWith({
      where: { id: "f1" },
      data: { scopeKind: null, scopeGroupId: null, scopePermission: null },
    });
  });

  it("never rewrites anything inside the folder", async () => {
    await setFolderLimit("f1", "u1", { limited: true });
    expect(collectSubtree).not.toHaveBeenCalled();
    expect(m.page.updateMany).not.toHaveBeenCalled();
  });

  it("emits one event in the same transaction", async () => {
    const request = new Request("http://x");
    await setFolderLimit("f1", "u1", { limited: true }, undefined, request);
    expect(m.$transaction).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledExactlyOnceWith(m, {
      type: "document.folder_scope_changed",
      entityId: "f1",
      actor: { kind: "member", userId: "u1" },
      data: { scopeKind: "Private", scopeGroupId: null, scopePermission: null, restrictedDescendants: 0 },
      request,
    });
  });

  it("emits nothing when the update throws", async () => {
    m.page.update.mockRejectedValue(new Error("boom"));
    await expect(setFolderLimit("f1", "u1", { limited: true })).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });

  it("uses a passed transaction", async () => {
    const tx = { page: { update: vi.fn() } } as any;
    await setFolderLimit("f1", "u1", { limited: true }, tx);
    expect(tx.page.update).toHaveBeenCalled();
    expect(m.$transaction).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith(tx, expect.objectContaining({ type: "document.folder_scope_changed" }));
  });

  it("refuses a non-folder", async () => {
    m.page.findUnique.mockResolvedValue({ kind: "FreeForm" });
    await expect(setFolderLimit("p1", "u1", { limited: true })).rejects.toThrow(/only folders/i);
    expect(m.page.update).not.toHaveBeenCalled();
  });

  it("throws not-found for a missing page", async () => {
    m.page.findUnique.mockResolvedValue(null);
    await expect(setFolderLimit("gone", "u1", { limited: true })).rejects.toBeInstanceOf(PageShareNotFoundError);
  });

  describe("on a Drive root", () => {
    beforeEach(() => {
      m.page.findUnique.mockResolvedValue({ kind: "Folder", folderType: "Root" });
    });

    it("refuses to lift the limit", async () => {
      await expect(setFolderLimit("root", "u1", { limited: false })).rejects.toThrow(
        "A Drive root stays limited to the people and groups it is shared with",
      );
      expect(m.page.update).not.toHaveBeenCalled();
    });

    it("accepts limiting what is already limited", async () => {
      await expect(setFolderLimit("root", "u1", { limited: true })).resolves.toEqual({ limited: true });
    });
  });
});

describe("countFolderContents", () => {
  it("counts live pages at any depth plus live files in the folder and its subfolders", async () => {
    vi.mocked(collectSubtree).mockResolvedValue({ ids: ["a", "b", "c"], height: 2 });
    m.projectFile.count.mockResolvedValue(4);
    expect(await countFolderContents("f1")).toBe(7);
    expect(m.projectFile.count).toHaveBeenCalledWith({
      where: { folderPageId: { in: ["f1", "a", "b", "c"] }, archivedAt: null },
    });
  });

  it("is zero for an empty folder", async () => {
    m.projectFile.count.mockResolvedValue(0);
    expect(await countFolderContents("f1")).toBe(0);
  });
});

describe("setGeneralAccess — Drive roots", () => {
  beforeEach(() => {
    m.page.update.mockResolvedValue({});
  });

  it("refuses Public on a root", async () => {
    m.page.findUnique.mockResolvedValue({ folderType: "Root" });
    await expect(
      setGeneralAccess("root", "u1", { linkAccess: "Public", linkPermission: "View" }),
    ).rejects.toThrow("A Drive root can't be shared publicly");
    expect(m.page.update).not.toHaveBeenCalled();
  });

  it("allows lab-wide access on a root (Core widening it)", async () => {
    m.page.findUnique.mockResolvedValue({ folderType: "Root" });
    await expect(
      setGeneralAccess("root", "u1", { linkAccess: "LabMembers", linkPermission: "View" }),
    ).resolves.toEqual({ linkAccess: "LabMembers", linkPermission: "View" });
  });

  it("allows Public on an ordinary page", async () => {
    m.page.findUnique.mockResolvedValue({ folderType: null });
    await expect(
      setGeneralAccess("p1", "u1", { linkAccess: "Public", linkPermission: "View" }),
    ).resolves.toEqual({ linkAccess: "Public", linkPermission: "View" });
  });
});

describe("setGeneralAccess — invariants", () => {
  beforeEach(() => {
    m.page.findUnique.mockResolvedValue({ folderType: null });
    m.page.update.mockResolvedValue({});
  });

  it("refuses a link that grants full access, before touching the page", async () => {
    await expect(
      setGeneralAccess("p1", "u1", { linkAccess: "LabMembers", linkPermission: "FullAccess" }),
    ).rejects.toBeInstanceOf(GeneralAccessError);
    expect(m.page.update).not.toHaveBeenCalled();
  });

  it("forces a Public link to view-only whatever role was asked for", async () => {
    await expect(
      setGeneralAccess("p1", "u1", { linkAccess: "Public", linkPermission: "Edit" }),
    ).resolves.toEqual({ linkAccess: "Public", linkPermission: "View" });
    expect(m.page.update).toHaveBeenCalledWith({
      where: { id: "p1" },
      data: { linkAccess: "Public", linkPermission: "View" },
    });
  });

  it("accepts Inherit and stores it with a View role", async () => {
    await expect(
      setGeneralAccess("p1", "u1", { linkAccess: "Inherit", linkPermission: "Edit" }),
    ).resolves.toEqual({ linkAccess: "Inherit", linkPermission: "View" });
  });

  it("refuses Inherit on a form, whose general access is its fill audience", async () => {
    m.page.findUnique.mockResolvedValue({ folderType: null, kind: "Form" });
    await expect(
      setGeneralAccess("f1", "u1", { linkAccess: "Inherit", linkPermission: "View" }),
    ).rejects.toBeInstanceOf(GeneralAccessError);
    expect(m.page.update).not.toHaveBeenCalled();
  });

  it("resets a Restricted page's stale higher role to View", async () => {
    await setGeneralAccess("p1", "u1", { linkAccess: "Restricted", linkPermission: "Edit" });
    expect(m.page.update).toHaveBeenCalledWith({
      where: { id: "p1" },
      data: { linkAccess: "Restricted", linkPermission: "View" },
    });
  });

  it("keeps the chosen role for lab-wide and signed-in links", async () => {
    await expect(
      setGeneralAccess("p1", "u1", { linkAccess: "LabMembers", linkPermission: "Comment" }),
    ).resolves.toEqual({ linkAccess: "LabMembers", linkPermission: "Comment" });
    await expect(
      setGeneralAccess("p1", "u1", { linkAccess: "SignedIn", linkPermission: "Edit" }),
    ).resolves.toEqual({ linkAccess: "SignedIn", linkPermission: "Edit" });
  });

  it("emits document.access_changed with the actor and the stored values", async () => {
    const request = new Request("http://x");
    await setGeneralAccess("p1", "actor", { linkAccess: "Public", linkPermission: "Edit" }, undefined, request);
    expect(emit).toHaveBeenCalledExactlyOnceWith(m, {
      type: "document.access_changed",
      entityId: "p1",
      actor: { kind: "member", userId: "actor" },
      data: { linkAccess: "Public", linkPermission: "View" },
      request,
    });
  });

  it("emits nothing when the update throws", async () => {
    m.page.update.mockRejectedValue(new Error("boom"));
    await expect(
      setGeneralAccess("p1", "actor", { linkAccess: "LabMembers", linkPermission: "View" }),
    ).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("canManageSharing — who may change a page's sharing", () => {
  const page = (over: Record<string, unknown>) =>
    ({ id: "p1", workspaceType: "Lab", workspaceId: null, createdById: "creator", ...over }) as never;

  beforeEach(() => {
    vi.mocked(sharePermissionFor).mockResolvedValue(null as never);
    vi.mocked(labDocAccess).mockResolvedValue({ canManageAccess: false } as never);
    vi.mocked(noteAccess).mockResolvedValue({ isOwner: false } as never);
    vi.mocked(isCore).mockResolvedValue(false);
    vi.mocked(isProjectMember).mockResolvedValue(false);
    m.instructorAssignment.findFirst.mockResolvedValue(null);
  });

  it("Lab: allows whoever labDocAccess lets manage access, and asks with the page's creator", async () => {
    vi.mocked(labDocAccess).mockResolvedValue({ canManageAccess: true } as never);
    expect(await canManageSharing(page({}), "u1")).toBe(true);
    expect(labDocAccess).toHaveBeenCalledWith({ id: "p1", createdById: "creator" }, "u1", undefined);
  });

  it("Lab: refuses someone labDocAccess does not allow", async () => {
    expect(await canManageSharing(page({}), "u1")).toBe(false);
  });

  it("Core: only Core manages sharing on a Core page", async () => {
    const p = page({ workspaceType: "Core" });
    expect(await canManageSharing(p, "u1")).toBe(false);
    vi.mocked(isCore).mockResolvedValue(true);
    expect(await canManageSharing(p, "u1")).toBe(true);
    expect(labDocAccess).not.toHaveBeenCalled();
  });

  it("Member: only the note's owner", async () => {
    vi.mocked(noteAccess).mockResolvedValue({ isOwner: true } as never);
    expect(await canManageSharing(page({ workspaceType: "Member", workspaceId: "u1" }), "u1")).toBe(true);
    vi.mocked(noteAccess).mockResolvedValue({ isOwner: false } as never);
    expect(await canManageSharing(page({ workspaceType: "Member", workspaceId: "u1" }), "u2")).toBe(false);
  });

  it("Project: Core or a project member, nobody else", async () => {
    const p = page({ workspaceType: "Project", workspaceId: "proj" });
    expect(await canManageSharing(p, "u1")).toBe(false);
    vi.mocked(isCore).mockResolvedValue(true);
    expect(await canManageSharing(p, "u1")).toBe(true);
    vi.mocked(isCore).mockResolvedValue(false);
    vi.mocked(isProjectMember).mockResolvedValue(true);
    expect(await canManageSharing(p, "u1")).toBe(true);
    expect(isProjectMember).toHaveBeenCalledWith("u1", "proj", undefined);
  });

  it("Project doc with no project id is not manageable by role", async () => {
    vi.mocked(isCore).mockResolvedValue(true);
    expect(await canManageSharing(page({ workspaceType: "Project", workspaceId: null }), "u1")).toBe(false);
  });

  it("Education: Core or an instructor of that offering, nobody else", async () => {
    const p = page({ workspaceType: "EducationOffering", workspaceId: "off1" });
    expect(await canManageSharing(p, "u1")).toBe(false);
    expect(m.instructorAssignment.findFirst).toHaveBeenCalledWith({
      where: { userId: "u1", offeringId: "off1" },
      select: { id: true },
    });
    m.instructorAssignment.findFirst.mockResolvedValue({ id: "ia" });
    expect(await canManageSharing(p, "u1")).toBe(true);
    expect(await runWithoutElevatedRoles(() => canManageSharing(p, "u1"))).toBe(false);
    m.instructorAssignment.findFirst.mockResolvedValue(null);
    vi.mocked(isCore).mockResolvedValue(true);
    expect(await canManageSharing(p, "u1")).toBe(true);
  });

  it("a FullAccess grantee may re-share in any workspace", async () => {
    vi.mocked(sharePermissionFor).mockResolvedValue("FullAccess" as never);
    expect(await canManageSharing(page({}), "u1")).toBe(true);
    expect(sharePermissionFor).toHaveBeenCalledWith("p1", "u1", undefined);
  });

  it("an Edit grantee may not re-share", async () => {
    vi.mocked(sharePermissionFor).mockResolvedValue("Edit" as never);
    expect(await canManageSharing(page({}), "u1")).toBe(false);
  });
});

describe("canManageSharing in or on a limited folder", () => {
  const project = { id: "p1", workspaceType: "Project", workspaceId: "proj", createdById: "creator" } as never;
  const space = { principal: { type: "space" }, permission: "Edit", from: "space" };
  const named = (permission: string, from = "folder") => ({ principal: { type: "user", id: "u1" }, permission, from });
  const limited = (sources: unknown[], canView = sources.length > 0) =>
    vi.mocked(getPageAccess).mockResolvedValue({ canView, canEdit: canView, canComment: canView, sources, limited: true } as never);

  beforeEach(() => {
    vi.mocked(sharePermissionFor).mockResolvedValue(null as never);
    vi.mocked(labDocAccess).mockResolvedValue({ canManageAccess: true } as never);
    vi.mocked(noteAccess).mockResolvedValue({ isOwner: true } as never);
    vi.mocked(isCore).mockResolvedValue(false);
    vi.mocked(isProjectMember).mockResolvedValue(true);
    m.instructorAssignment.findFirst.mockResolvedValue({ id: "ia" });
  });

  it("reads the limit from the access walk, trashed pages included", async () => {
    limited([]);
    await canManageSharing(project, "u1");
    expect(getPageAccess).toHaveBeenCalledWith("u1", "p1", undefined, { withSources: true, includeArchived: true });
  });

  it.each(["Lab", "Core", "Member", "Project", "EducationOffering"])(
    "refuses the %s workspace role for someone the limit shuts out",
    async (workspaceType) => {
      limited([]);
      vi.mocked(isCore).mockResolvedValue(workspaceType === "Core");
      const page = { id: "p1", workspaceType, workspaceId: workspaceType === "Lab" || workspaceType === "Core" ? null : "w1", createdById: "creator" };
      expect(await canManageSharing(page as never, "u1")).toBe(false);
    },
  );

  it("refuses a project member the folder names only as an editor or viewer", async () => {
    limited([named("Edit")]);
    expect(await canManageSharing(project, "u1")).toBe(false);
    limited([named("View", "direct")]);
    expect(await canManageSharing(project, "u1")).toBe(false);
  });

  it("allows a project member the limit lets through: Core or the creator", async () => {
    limited([space]);
    expect(await canManageSharing(project, "u1")).toBe(true);
  });

  it("still needs the workspace role from someone the limit lets through", async () => {
    limited([space]);
    vi.mocked(isProjectMember).mockResolvedValue(false);
    expect(await canManageSharing(project, "u1")).toBe(false);
  });

  it("does not count view-level space access as being let through", async () => {
    limited([{ ...space, permission: "Comment" }]);
    expect(await canManageSharing(project, "u1")).toBe(false);
  });

  it("allows a full-access share on the item or on a folder up to the limited one, by user or group", async () => {
    limited([named("FullAccess", "folder")]);
    vi.mocked(isProjectMember).mockResolvedValue(false);
    expect(await canManageSharing(project, "u1")).toBe(true);
    limited([{ principal: { type: "group", id: "g1" }, permission: "FullAccess", from: "direct" }]);
    expect(await canManageSharing(project, "u1")).toBe(true);
  });

  it("uses an access result it is handed instead of walking again", async () => {
    const known = { canView: false, canEdit: false, canComment: false, sources: [], limited: true };
    expect(await canManageSharing(project, "u1", known as never)).toBe(false);
    expect(getPageAccess).not.toHaveBeenCalled();
  });

  it("walks again when the result it is handed says nothing about a limit", async () => {
    limited([]);
    const known = { canView: false, canEdit: false, canComment: false };
    expect(await canManageSharing(project, "u1", known as never)).toBe(false);
    expect(getPageAccess).toHaveBeenCalledTimes(1);
  });
});

describe("requirePageShareManager", () => {
  const row = (over: Record<string, unknown> = {}) => ({
    id: "p1",
    title: "Plan",
    kind: "Doc",
    workspaceType: "Lab",
    workspaceId: null,
    createdById: "creator",
    archivedAt: null,
    profileVisible: false,
    labListing: "Listed",
    partnerVisible: false,
    publicVisible: false,
    studentEditable: false,
    linkAccess: "Restricted",
    linkPermission: "View",
    scopeKind: null,
    ...over,
  });

  beforeEach(() => {
    vi.mocked(sharePermissionFor).mockResolvedValue(null as never);
    vi.mocked(labDocAccess).mockResolvedValue({ canManageAccess: true } as never);
    m.user.findUnique.mockResolvedValue({ id: "creator", firstName: "Ada", lastName: "Lovelace" });
  });

  it("refuses a workspace manager a limited folder shuts out", async () => {
    m.page.findUnique.mockResolvedValue(row({ workspaceType: "Project", workspaceId: "proj" }));
    vi.mocked(isProjectMember).mockResolvedValue(true);
    vi.mocked(getPageAccess).mockResolvedValue({ canView: false, canEdit: false, canComment: false, sources: [], limited: true } as never);
    await expect(requirePageShareManager("p1", "u1")).rejects.toBeInstanceOf(PageShareForbiddenError);
  });

  it("404s for a missing page and for an archived page", async () => {
    m.page.findUnique.mockResolvedValue(null);
    await expect(requirePageShareManager("p1", "u1")).rejects.toBeInstanceOf(PageShareNotFoundError);
    m.page.findUnique.mockResolvedValue(row({ archivedAt: new Date() }));
    await expect(requirePageShareManager("p1", "u1")).rejects.toBeInstanceOf(PageShareNotFoundError);
  });

  it("403s a user who cannot manage the page and loads no owner for them", async () => {
    m.page.findUnique.mockResolvedValue(row());
    vi.mocked(labDocAccess).mockResolvedValue({ canManageAccess: false } as never);
    await expect(requirePageShareManager("p1", "u1")).rejects.toBeInstanceOf(PageShareForbiddenError);
    expect(m.user.findUnique).not.toHaveBeenCalled();
  });

  it("returns the dialog context with the creator as owner", async () => {
    m.page.findUnique.mockResolvedValue(row({ linkAccess: "LabMembers", linkPermission: "Comment" }));
    const ctx = await requirePageShareManager("p1", "creator");
    expect(ctx).toMatchObject({
      page: { id: "p1", title: "Plan", kind: "Doc", workspaceType: "Lab", workspaceId: null },
      owner: { id: "creator", name: "Ada Lovelace", isYou: true },
      linkAccess: "LabMembers",
      linkPermission: "Comment",
      hasActivePartner: false,
    });
    expect(m.user.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "creator" } }));
  });

  it("reports whether a folder is limited and how many items sit inside it", async () => {
    m.page.findUnique.mockResolvedValue(row({ kind: "Folder", scopeKind: "Private" }));
    vi.mocked(collectSubtree).mockResolvedValue({ ids: ["a", "b"], height: 1 });
    m.projectFile.count.mockResolvedValue(1);
    expect(await requirePageShareManager("p1", "creator")).toMatchObject({ limited: true, containedItems: 3 });
    m.page.findUnique.mockResolvedValue(row({ kind: "Folder", scopeKind: null }));
    expect((await requirePageShareManager("p1", "creator")).limited).toBe(false);
  });

  it("counts nothing for a page that is not a folder", async () => {
    m.page.findUnique.mockResolvedValue(row());
    expect(await requirePageShareManager("p1", "creator")).toMatchObject({ limited: false, containedItems: 0 });
    expect(collectSubtree).not.toHaveBeenCalled();
  });

  it("marks the owner as not-you for another manager", async () => {
    m.page.findUnique.mockResolvedValue(row());
    expect((await requirePageShareManager("p1", "someone-else")).owner?.isYou).toBe(false);
  });

  it("names a Member note's owner by the workspace id, not the creator", async () => {
    m.page.findUnique.mockResolvedValue(row({ workspaceType: "Member", workspaceId: "owner-1" }));
    vi.mocked(noteAccess).mockResolvedValue({ isOwner: true } as never);
    m.user.findUnique.mockResolvedValue({ id: "owner-1", firstName: "Grace", lastName: "" });
    const ctx = await requirePageShareManager("p1", "owner-1");
    expect(m.user.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "owner-1" } }));
    expect(ctx.owner).toEqual({ id: "owner-1", name: "Grace", isYou: true });
  });

  it("has no owner when the creator is gone", async () => {
    m.page.findUnique.mockResolvedValue(row({ createdById: null }));
    expect((await requirePageShareManager("p1", "u1")).owner).toBeNull();
    expect(m.user.findUnique).not.toHaveBeenCalled();
  });

  it("reports an active partner only for a Project doc whose project has one", async () => {
    m.page.findUnique.mockResolvedValue(row({ workspaceType: "Project", workspaceId: "proj" }));
    vi.mocked(isCore).mockResolvedValue(true);
    m.projectPartner.findFirst.mockResolvedValue({ id: "pp" });
    expect((await requirePageShareManager("p1", "u1")).hasActivePartner).toBe(true);
    expect(m.projectPartner.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { projectId: "proj", status: "Active" } }),
    );
    m.projectPartner.findFirst.mockResolvedValue(null);
    expect((await requirePageShareManager("p1", "u1")).hasActivePartner).toBe(false);
  });
});

describe("notifyDocumentShared", () => {
  it("notifies only the recipient, attributed to the actor, linking to the document", async () => {
    await notifyDocumentShared({ pageId: "p1", pageTitle: "Plan", recipientUserId: "u2", actorId: "u1" });
    expect(notify).toHaveBeenCalledWith({
      eventType: "document.shared_with_you",
      createdByUserId: "u1",
      message: { vars: { itemTitle: "Plan" }, link: "/documents/p1" },
      recipients: [{ userId: "u2" }],
    });
  });
});
