import { beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ userId: "" }));
vi.mock("~/lib/auth", () => ({
  requireAuth: async () => ({ ok: true, user: { sub: session.userId } }),
}));
vi.mock("~/lib/notify.server", () => ({ notify: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { moveItem, renameItem, restoreItem, trashItem } from "~/drive/lib/drive-items.server";
import { listTrash, purgeTrashed } from "~/drive/lib/drive-trash.server";
import { getPageAccess } from "~/lib/pageAccess.server";
import { action as shareAction } from "~/routes/api.pages.$id.share";
import { makePage, makeProject, makeUser } from "~/lib/__tests__/integration-fixtures.docs";

type Setup = Awaited<ReturnType<typeof setup>>;

async function labMember(first: string) {
  const u = await makeUser(first);
  await prisma.dALIMember.create({ data: { userId: u.id } });
  return u;
}

async function setup() {
  const term = await prisma.term.create({
    data: {
      code: "99F",
      year: 2099,
      season: "F",
      sortKey: 20994,
      startDate: new Date("2020-01-01T00:00:00Z"),
      endDate: new Date("2099-12-01T00:00:00Z"),
    },
  });
  const domain = await prisma.domain.create({ data: { name: "Engineering", code: "eng", displayName: "Engineering" } });
  const project = await makeProject();
  const onProject = async (first: string) => {
    const u = await labMember(first);
    await prisma.projectAssignment.create({
      data: { userId: u.id, projectId: project.id, termId: term.id, domainId: domain.id, level: "P2" },
    });
    return u;
  };
  const [lead, outsider, editor, manager] = await Promise.all([
    onProject("Lead"),
    onProject("Outsider"),
    onProject("Editor"),
    onProject("Manager"),
  ]);
  const space = { workspaceType: "Project" as const, workspaceId: project.id };
  const limited = await makePage(lead.id, { ...space, kind: "Folder", title: "Performance notes", scopeKind: "Private" });
  const secret = await makePage(lead.id, { ...space, parentPageId: limited.id, title: "Secret" });
  const open = await makePage(lead.id, { ...space, kind: "Folder", title: "Open" });
  const plain = await makePage(lead.id, { ...space, parentPageId: open.id, title: "Plain" });
  await prisma.pageShare.createMany({
    data: [
      { pageId: limited.id, principalType: "User", principalId: editor.id, permission: "Edit", createdById: lead.id },
      { pageId: limited.id, principalType: "User", principalId: manager.id, permission: "FullAccess", createdById: lead.id },
    ],
  });
  return { project, space, lead, outsider, editor, manager, limited, secret, open, plain };
}

async function share(userId: string, pageId: string, fields: Record<string, string>) {
  session.userId = userId;
  const body = new FormData();
  for (const [k, v] of Object.entries(fields)) body.set(k, v);
  const request = new Request(`http://localhost/api/pages/${pageId}/share`, { method: "POST", body });
  return shareAction({ request, params: { id: pageId }, context: {} } as never) as Promise<Response>;
}

const parentOf = async (id: string) => (await prisma.page.findUniqueOrThrow({ where: { id } })).parentPageId;

let s: Setup;
beforeEach(async () => {
  s = await setup();
});

describe("a project member a limited folder does not name", () => {
  it("cannot open the page inside it", async () => {
    expect(await getPageAccess(s.outsider.id, s.secret.id)).toMatchObject({ canView: false, canEdit: false });
  });

  it("cannot move a page out of it to the top of the drive", async () => {
    const result = await moveItem({
      item: { type: "page", id: s.secret.id },
      userId: s.outsider.id,
      target: { folderId: null },
    });
    expect(result).toMatchObject({ ok: false, status: 403 });
    expect(await parentOf(s.secret.id)).toBe(s.limited.id);
    expect(await getPageAccess(s.outsider.id, s.secret.id)).toMatchObject({ canView: false });
  });

  it("cannot move a page out of it into another folder, or move the folder itself", async () => {
    expect(
      await moveItem({ item: { type: "page", id: s.secret.id }, userId: s.outsider.id, target: { folderId: s.open.id } }),
    ).toMatchObject({ ok: false, status: 403 });
    expect(
      await moveItem({ item: { type: "page", id: s.limited.id }, userId: s.outsider.id, target: { folderId: s.open.id } }),
    ).toMatchObject({ ok: false, status: 403 });
    expect(await parentOf(s.secret.id)).toBe(s.limited.id);
    expect(await parentOf(s.limited.id)).toBeNull();
  });

  it("cannot move a page into it", async () => {
    expect(
      await moveItem({ item: { type: "page", id: s.plain.id }, userId: s.outsider.id, target: { folderId: s.limited.id } }),
    ).toMatchObject({ ok: false, status: 403 });
    expect(await parentOf(s.plain.id)).toBe(s.open.id);
  });

  it("cannot rename or trash the page or the folder", async () => {
    for (const id of [s.secret.id, s.limited.id]) {
      expect(await renameItem({ item: { type: "page", id }, userId: s.outsider.id, title: "Mine now" })).toMatchObject({
        ok: false,
        status: 404,
      });
      expect(await trashItem({ item: { type: "page", id }, userId: s.outsider.id })).toMatchObject({ ok: false, status: 404 });
    }
    expect(await prisma.page.findUniqueOrThrow({ where: { id: s.secret.id } })).toMatchObject({
      title: "Secret",
      archivedAt: null,
    });
  });

  it("cannot list, restore or delete for good a trashed page from it", async () => {
    await prisma.page.update({ where: { id: s.secret.id }, data: { archivedAt: new Date() } });
    expect((await listTrash({ userId: s.outsider.id })).items.map((i) => i.id)).not.toContain(s.secret.id);
    expect(await restoreItem({ item: { type: "page", id: s.secret.id }, userId: s.outsider.id })).toMatchObject({
      ok: false,
      status: 403,
    });
    expect(await purgeTrashed({ userId: s.outsider.id, type: "doc", id: s.secret.id })).toMatchObject({
      ok: false,
      status: 403,
    });
    expect(await prisma.page.findUnique({ where: { id: s.secret.id } })).not.toBeNull();
  });

  it("cannot move a file out of it", async () => {
    const file = await prisma.projectFile.create({
      data: { title: "review.pdf", projectId: s.project.id, workspaceType: "Project", workspaceId: s.project.id, folderPageId: s.limited.id },
    });
    expect(
      await moveItem({ item: { type: "file", id: file.id }, userId: s.outsider.id, target: { folderId: null } }),
    ).toMatchObject({ ok: false, status: 403 });
    expect((await prisma.projectFile.findUniqueOrThrow({ where: { id: file.id } })).folderPageId).toBe(s.limited.id);
  });

  it.each([
    ["state", {}],
    ["share-add", { principalType: "User", principalId: "SELF", permission: "FullAccess" }],
    ["share-change", { principalType: "User", principalId: "SELF", permission: "Edit" }],
    ["share-remove", { shareId: "any" }],
    ["general-access", { linkAccess: "Public", linkPermission: "View" }],
    ["folder-limit", { limited: "false" }],
  ])("is refused the %s sharing intent on the folder and on the page inside", async (intent, fields) => {
    const filled = Object.fromEntries(
      Object.entries(fields as Record<string, string>).map(([k, v]) => [k, v === "SELF" ? s.outsider.id : v]),
    );
    for (const id of [s.limited.id, s.secret.id]) {
      const res = await share(s.outsider.id, id, { intent, ...filled });
      expect(res.status).toBe(403);
    }
    expect(await prisma.pageShare.count({ where: { principalId: s.outsider.id } })).toBe(0);
    expect(await prisma.page.findUniqueOrThrow({ where: { id: s.limited.id } })).toMatchObject({ scopeKind: "Private" });
    expect(await prisma.page.findUniqueOrThrow({ where: { id: s.secret.id } })).toMatchObject({ linkAccess: s.secret.linkAccess });
    expect(await getPageAccess(s.outsider.id, s.secret.id)).toMatchObject({ canView: false });
  });
});

describe("a project member named on a limited folder with edit", () => {
  it("edits and reorganizes inside it but cannot take a page out or change who has access", async () => {
    const inner = await makePage(s.lead.id, { ...s.space, kind: "Folder", parentPageId: s.limited.id, title: "Inner" });
    expect(await renameItem({ item: { type: "page", id: s.secret.id }, userId: s.editor.id, title: "Renamed" })).toMatchObject({
      ok: true,
    });
    expect(
      await moveItem({ item: { type: "page", id: s.secret.id }, userId: s.editor.id, target: { folderId: inner.id } }),
    ).toMatchObject({ ok: true });
    expect(
      await moveItem({ item: { type: "page", id: s.secret.id }, userId: s.editor.id, target: { folderId: null } }),
    ).toMatchObject({ ok: false, status: 403 });
    expect(await parentOf(s.secret.id)).toBe(inner.id);
    const res = await share(s.editor.id, s.limited.id, { intent: "folder-limit", limited: "false" });
    expect(res.status).toBe(403);
  });
});

describe("someone with manage rights in the limited folder", () => {
  it("lets a full-access grantee share the page inside and move it out", async () => {
    const added = await share(s.manager.id, s.secret.id, {
      intent: "share-add",
      principalType: "User",
      principalId: s.outsider.id,
      permission: "View",
    });
    expect(added.status).toBe(200);
    expect(await getPageAccess(s.outsider.id, s.secret.id)).toMatchObject({ canView: true, canEdit: false });

    expect(
      await moveItem({ item: { type: "page", id: s.secret.id }, userId: s.manager.id, target: { folderId: s.open.id } }),
    ).toMatchObject({ ok: true });
    expect(await parentOf(s.secret.id)).toBe(s.open.id);
  });

  it("lets the folder's creator move a page in, widen general access and lift the limit", async () => {
    expect(
      await moveItem({ item: { type: "page", id: s.plain.id }, userId: s.lead.id, target: { folderId: s.limited.id } }),
    ).toMatchObject({ ok: true });
    expect((await share(s.lead.id, s.secret.id, { intent: "general-access", linkAccess: "LabMembers", linkPermission: "View" })).status).toBe(200);
    expect((await share(s.lead.id, s.limited.id, { intent: "folder-limit", limited: "false" })).status).toBe(200);
    expect((await prisma.page.findUniqueOrThrow({ where: { id: s.limited.id } })).scopeKind).toBeNull();
  });
});

describe("folders with no limit", () => {
  it("lets any project member move, rename, trash, restore and share as before", async () => {
    const other = await makePage(s.lead.id, { ...s.space, kind: "Folder", title: "Other" });
    const u = s.outsider.id;
    expect(await moveItem({ item: { type: "page", id: s.plain.id }, userId: u, target: { folderId: other.id } })).toMatchObject({ ok: true });
    expect(await moveItem({ item: { type: "page", id: s.plain.id }, userId: u, target: { folderId: null } })).toMatchObject({ ok: true });
    expect(await renameItem({ item: { type: "page", id: s.plain.id }, userId: u, title: "Plainer" })).toMatchObject({ ok: true });
    expect(await trashItem({ item: { type: "page", id: s.plain.id }, userId: u })).toMatchObject({ ok: true });
    expect((await listTrash({ userId: u })).items.map((i) => i.id)).toContain(s.plain.id);
    expect(await restoreItem({ item: { type: "page", id: s.plain.id }, userId: u })).toMatchObject({ ok: true });
    const added = await share(u, s.plain.id, {
      intent: "share-add",
      principalType: "User",
      principalId: s.editor.id,
      permission: "View",
    });
    expect(added.status).toBe(200);
    expect((await share(u, other.id, { intent: "folder-limit", limited: "true" })).status).toBe(200);
  });
});

describe("a trashed limited folder in the Lab drive", () => {
  it("keeps a lab member it does not name from restoring or deleting a file inside", async () => {
    const owner = await labMember("Owner");
    const stranger = await labMember("Stranger");
    const at = new Date();
    const folder = await makePage(owner.id, { kind: "Folder", title: "Private", scopeKind: "Private", archivedAt: at });
    const file = await prisma.projectFile.create({
      data: { title: "notes.pdf", workspaceType: "Lab", folderPageId: folder.id, archivedAt: at, linkAccess: "Inherit" },
    });
    expect(await restoreItem({ item: { type: "file", id: file.id }, userId: stranger.id })).toMatchObject({ ok: false, status: 403 });
    expect(await purgeTrashed({ userId: stranger.id, type: "file", id: file.id })).toMatchObject({ ok: false, status: 403 });
    expect((await prisma.projectFile.findUniqueOrThrow({ where: { id: file.id } })).archivedAt).not.toBeNull();
  });
});
