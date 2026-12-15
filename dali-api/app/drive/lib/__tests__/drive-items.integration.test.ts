import { describe, expect, it } from "vitest";
import { prisma } from "~/lib/db.server";
import { moveItem, restoreItem, trashItem, renameItem, createItem } from "~/drive/lib/drive-items.server";
import { makePage, makeUser } from "~/lib/__tests__/integration-fixtures.docs";

async function member() {
  const u = await makeUser();
  await prisma.dALIMember.create({ data: { userId: u.id } });
  return u;
}

async function file(over: Record<string, unknown>) {
  return prisma.projectFile.create({ data: { title: "report.pdf", ...over } as never });
}

const myDrive = (userId: string) => ({ workspaceType: "Member" as const, workspaceId: userId });
const LAB = { workspaceType: "Lab" as const, workspaceId: null };

describe("moving a folder across drives", () => {
  it("rewrites live and trashed pages and files, and a later restore stays in the new drive", async () => {
    const u = await member();
    const folder = await makePage(u.id, { ...myDrive(u.id), kind: "Folder", title: "Plans" });
    const live = await makePage(u.id, { ...myDrive(u.id), parentPageId: folder.id, title: "Live" });
    const trashed = await makePage(u.id, {
      ...myDrive(u.id),
      parentPageId: folder.id,
      title: "Trashed",
      archivedAt: new Date("2026-12-01T00:00:00Z"),
    });
    const liveFile = await file({ ...myDrive(u.id), folderPageId: folder.id, title: "live.pdf" });
    const trashedFile = await file({
      ...myDrive(u.id),
      folderPageId: folder.id,
      title: "trashed.pdf",
      archivedAt: new Date("2026-12-01T00:00:00Z"),
    });

    const result = await moveItem({
      item: { type: "page", id: folder.id },
      userId: u.id,
      target: { folderId: null, drive: LAB },
    });

    expect(result).toMatchObject({ ok: true, workspaceChanged: true, descendants: 2, files: 2 });
    for (const id of [folder.id, live.id, trashed.id]) {
      expect(await prisma.page.findUniqueOrThrow({ where: { id } })).toMatchObject(LAB);
    }
    for (const id of [liveFile.id, trashedFile.id]) {
      expect(await prisma.projectFile.findUniqueOrThrow({ where: { id } })).toMatchObject({
        projectId: null,
        workspaceType: "Lab",
        workspaceId: null,
        folderPageId: folder.id,
      });
    }

    const restored = await restoreItem({ item: { type: "page", id: trashed.id }, userId: u.id });
    expect(restored).toMatchObject({ ok: true, restoredFolders: 0, rehomedTo: null });
    expect(await prisma.page.findUniqueOrThrow({ where: { id: trashed.id } })).toMatchObject({
      archivedAt: null,
      parentPageId: folder.id,
      ...LAB,
    });
  });

  it("numbers the folder when the destination already holds the name", async () => {
    const u = await member();
    await makePage(u.id, { ...LAB, kind: "Folder", title: "Plans" });
    const mine = await makePage(u.id, { ...myDrive(u.id), kind: "Folder", title: "Plans" });

    const result = await moveItem({ item: { type: "page", id: mine.id }, userId: u.id, target: { folderId: null, drive: LAB } });

    expect(result).toMatchObject({ ok: true, renamedTo: "Plans 2" });
    expect((await prisma.page.findUniqueOrThrow({ where: { id: mine.id } })).title).toBe("Plans 2");
  });

  it("moves a My Drive file into a Lab folder and the Lab lists it by scope", async () => {
    const u = await member();
    const labFolder = await makePage(u.id, { ...LAB, kind: "Folder", title: "Shared" });
    const f = await file({ ...myDrive(u.id), title: "notes.pdf" });

    const result = await moveItem({ item: { type: "file", id: f.id }, userId: u.id, target: { folderId: labFolder.id } });

    expect(result).toMatchObject({ ok: true, workspaceChanged: true });
    expect(await prisma.projectFile.findUniqueOrThrow({ where: { id: f.id } })).toMatchObject({
      workspaceType: "Lab",
      workspaceId: null,
      projectId: null,
      folderPageId: labFolder.id,
    });
  });

  it("keeps a form at the top of My Drive in My Drive", async () => {
    const u = await member();
    const sub = await makePage(u.id, { ...myDrive(u.id), kind: "Folder", title: "Forms" });
    const form = await prisma.form.create({
      data: {
        name: "Intake",
        createdBy: { connect: { id: u.id } },
        folderPageId: sub.id,
        page: {
          create: { ...myDrive(u.id), kind: "Form", title: "Intake", createdById: u.id, parentPageId: sub.id },
        },
      },
    });

    const result = await moveItem({ item: { type: "form", id: form.id }, userId: u.id, target: { folderId: null } });

    expect(result).toMatchObject({ ok: true, workspaceChanged: false });
    expect(await prisma.page.findUniqueOrThrow({ where: { id: form.id } })).toMatchObject({
      ...myDrive(u.id),
      parentPageId: null,
    });
    expect((await prisma.form.findUniqueOrThrow({ where: { id: form.id } })).folderPageId).toBeNull();
  });
});

describe("trashing a folder and restoring its contents", () => {
  it("trashes a non-empty folder with its pages and files together", async () => {
    const u = await member();
    const folder = await makePage(u.id, { ...myDrive(u.id), kind: "Folder" });
    const child = await makePage(u.id, { ...myDrive(u.id), parentPageId: folder.id });
    const f = await file({ ...myDrive(u.id), folderPageId: folder.id });

    const result = await trashItem({ item: { type: "page", id: folder.id }, userId: u.id });

    expect(result).toMatchObject({ ok: true, archivedDescendants: 1, archivedFiles: 1 });
    const [pageRows, fileRow] = await Promise.all([
      prisma.page.findMany({ where: { id: { in: [folder.id, child.id] } } }),
      prisma.projectFile.findUniqueOrThrow({ where: { id: f.id } }),
    ]);
    expect(pageRows.every((p) => p.archivedAt !== null)).toBe(true);
    expect(fileRow.archivedAt).not.toBeNull();
  });

  it("restoring a child brings the trashed folder back, not its other contents", async () => {
    const u = await member();
    const folder = await makePage(u.id, { ...myDrive(u.id), kind: "Folder" });
    const child = await makePage(u.id, { ...myDrive(u.id), parentPageId: folder.id });
    const sibling = await makePage(u.id, { ...myDrive(u.id), parentPageId: folder.id });
    await trashItem({ item: { type: "page", id: folder.id }, userId: u.id });

    const result = await restoreItem({ item: { type: "page", id: child.id }, userId: u.id });

    expect(result).toMatchObject({ ok: true, restoredFolders: 1, rehomedTo: null });
    const rows = await prisma.page.findMany({ where: { id: { in: [folder.id, child.id, sibling.id] } } });
    const byId = new Map(rows.map((r) => [r.id, r]));
    expect(byId.get(folder.id)!.archivedAt).toBeNull();
    expect(byId.get(child.id)!.archivedAt).toBeNull();
    expect(byId.get(child.id)!.parentPageId).toBe(folder.id);
    expect(byId.get(sibling.id)!.archivedAt).not.toBeNull();
  });

  it("restoring a folder brings back the files trashed with it", async () => {
    const u = await member();
    const folder = await makePage(u.id, { ...myDrive(u.id), kind: "Folder" });
    const together = await file({ ...myDrive(u.id), folderPageId: folder.id, title: "together.pdf" });
    const earlier = await file({
      ...myDrive(u.id),
      folderPageId: folder.id,
      title: "earlier.pdf",
      archivedAt: new Date("2026-01-01T00:00:00Z"),
    });
    await trashItem({ item: { type: "page", id: folder.id }, userId: u.id });

    await restoreItem({ item: { type: "page", id: folder.id }, userId: u.id });

    expect((await prisma.projectFile.findUniqueOrThrow({ where: { id: together.id } })).archivedAt).toBeNull();
    expect((await prisma.projectFile.findUniqueOrThrow({ where: { id: earlier.id } })).archivedAt).not.toBeNull();
  });

  it("re-homes a child to the top of its own drive when its folder sits in another drive", async () => {
    const u = await member();
    const strayFolder = await makePage(u.id, { ...myDrive(u.id), kind: "Folder" });
    const child = await makePage(u.id, {
      ...LAB,
      parentPageId: strayFolder.id,
      archivedAt: new Date("2026-12-01T00:00:00Z"),
    });

    const result = await restoreItem({ item: { type: "page", id: child.id }, userId: u.id });

    expect(result).toMatchObject({ ok: true, restoredFolders: 0, rehomedTo: LAB });
    expect(await prisma.page.findUniqueOrThrow({ where: { id: child.id } })).toMatchObject({
      archivedAt: null,
      parentPageId: null,
      ...LAB,
    });
  });
});

describe("names", () => {
  it("numbers a new page and a rename instead of refusing", async () => {
    const u = await member();
    const first = await createItem({ userId: u.id, kind: "FreeForm", title: "Untitled", folderId: null, drive: myDrive(u.id) });
    const second = await createItem({ userId: u.id, kind: "FreeForm", title: "Untitled", folderId: null, drive: myDrive(u.id) });
    expect(first).toMatchObject({ ok: true, title: "Untitled" });
    expect(second).toMatchObject({ ok: true, title: "Untitled 2" });

    const other = await makePage(u.id, { ...myDrive(u.id), title: "Other" });
    const renamed = await renameItem({ item: { type: "page", id: other.id }, userId: u.id, title: "untitled" });
    expect(renamed).toEqual({ ok: true, title: "untitled 3" });
  });

  it("numbers a file keeping its extension", async () => {
    const u = await member();
    await file({ ...LAB, title: "report.pdf" });
    const mine = await file({ ...myDrive(u.id), title: "report.pdf" });
    const folder = await makePage(u.id, { ...LAB, kind: "Folder" });
    await file({ ...LAB, folderPageId: folder.id, title: "report.pdf" });

    const result = await moveItem({ item: { type: "file", id: mine.id }, userId: u.id, target: { folderId: folder.id } });

    expect(result).toMatchObject({ ok: true, renamedTo: "report (2).pdf" });
  });
});
