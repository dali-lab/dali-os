import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("~/lib/db.server");
vi.mock("~/lib/s3.server", () => ({ deleteObjects: vi.fn().mockResolvedValue(undefined) }));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));

import { prisma } from "~/lib/db.server";
import { emit } from "~/lib/events/emit.server";
import { deleteObjects } from "~/lib/s3.server";
import {
  addFileVersion,
  createFileWithVersion,
  moveFile,
  updateFile,
  purgeFile,
  restoreFile,
  trashFile,
} from "../file-lifecycle.server";

const db = prisma as any;
const request = new Request("http://x");
const VERSION = { s3Key: "uploads/a", fileName: "a.pdf", contentType: "application/pdf", sizeBytes: 10 };
const PLACE = { title: "Plan", workspaceType: "Project", workspaceId: "p1", projectId: "p1" };

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(db));
  db.projectFile.create.mockResolvedValue({ id: "f1" });
  db.projectFileVersion.create.mockResolvedValue({ id: "v1" });
  db.projectFile.findUnique.mockResolvedValue(PLACE);
  db.projectFile.updateMany.mockResolvedValue({ count: 1 });
  db.projectFile.update.mockResolvedValue({});
  db.projectFileVersion.findMany.mockResolvedValue([]);
});

describe("stored content type", () => {
  const typeWritten = () => db.projectFileVersion.create.mock.calls[0][0].data.contentType;

  it("stores the type the file name implies when the upload sent a generic one", async () => {
    await createFileWithVersion({
      actorId: "u1",
      file: { title: "Notes" },
      version: { ...VERSION, fileName: "notes.md", contentType: "application/octet-stream" },
    });
    expect(typeWritten()).toBe("text/markdown");
  });

  it("does the same for a new version", async () => {
    await addFileVersion({ actorId: "u1", fileId: "f1", version: { ...VERSION, fileName: "data.csv", contentType: "application/vnd.ms-excel" } });
    expect(typeWritten()).toBe("text/csv");
  });

  it("falls back to octet-stream when neither the type nor the name says anything", async () => {
    await addFileVersion({ actorId: "u1", fileId: "f1", version: { ...VERSION, fileName: "blob", contentType: "" } });
    expect(typeWritten()).toBe("application/octet-stream");
  });
});

describe("createFileWithVersion", () => {
  it("creates the file, its first version and the current-version pointer, then emits file.uploaded", async () => {
    const out = await createFileWithVersion({
      actorId: "u1",
      request,
      file: { title: "Plan", projectId: "p1", folderPageId: null },
      version: VERSION,
    });
    expect(out).toEqual({ id: "f1", versionId: "v1" });
    expect(db.projectFile.create).toHaveBeenCalledWith({
      data: { title: "Plan", projectId: "p1", folderPageId: null },
      select: { id: true },
    });
    expect(db.projectFileVersion.create).toHaveBeenCalledWith({
      data: { fileId: "f1", ...VERSION, uploadedById: "u1" },
      select: { id: true },
    });
    expect(db.projectFile.update).toHaveBeenCalledWith({ where: { id: "f1" }, data: { currentVersionId: "v1" } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "file.uploaded",
      entityId: "f1",
      actor: { kind: "member", userId: "u1" },
      data: { workspaceType: null, workspaceId: null, projectId: "p1", folderPageId: null, versionId: "v1" },
      request,
      auditMetadata: { title: "Plan" },
    });
  });

  it("starts a file placed in a folder as Inherit, and leaves a top-level file at the default", async () => {
    await createFileWithVersion({
      actorId: "u1",
      file: { title: "In folder", projectId: "p1", folderPageId: "fo1" },
      version: VERSION,
    });
    await createFileWithVersion({
      actorId: "u1",
      file: { title: "Top", projectId: "p1", folderPageId: null },
      version: VERSION,
    });
    expect(db.projectFile.create.mock.calls[0][0].data.linkAccess).toBe("Inherit");
    expect(db.projectFile.create.mock.calls[1][0].data).not.toHaveProperty("linkAccess");
  });

  it("carries the workspace and the MCP tag", async () => {
    await createFileWithVersion({
      actorId: "u1",
      via: "mcp",
      file: { title: "Notes", workspaceType: "Member", workspaceId: "u1", folderPageId: "fo1" },
      version: VERSION,
    });
    expect(db.projectFile.create.mock.calls[0][0].data).toEqual({
      title: "Notes",
      workspaceType: "Member",
      workspaceId: "u1",
      folderPageId: "fo1",
      linkAccess: "Inherit",
    });
    expect(emit).toHaveBeenCalledWith(
      db,
      expect.objectContaining({
        data: expect.objectContaining({ workspaceType: "Member", workspaceId: "u1", folderPageId: "fo1" }),
        auditMetadata: { title: "Notes", via: "mcp" },
      }),
    );
  });

  it("stores the offering session when given", async () => {
    await createFileWithVersion({
      actorId: "u1",
      file: { title: "Syllabus", workspaceType: "EducationOffering", workspaceId: "o1", sessionId: "s1" },
      version: VERSION,
    });
    expect(db.projectFile.create.mock.calls[0][0].data.sessionId).toBe("s1");
  });

  it("emits nothing when a write throws", async () => {
    db.projectFileVersion.create.mockRejectedValueOnce(new Error("boom"));
    await expect(
      createFileWithVersion({ actorId: "u1", file: { title: "Plan", projectId: "p1" }, version: VERSION }),
    ).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });

  it("uses a passed transaction instead of opening one", async () => {
    const tx = {
      projectFile: { create: vi.fn().mockResolvedValue({ id: "f9" }), update: vi.fn() },
      projectFileVersion: { create: vi.fn().mockResolvedValue({ id: "v9" }) },
    } as any;
    const out = await createFileWithVersion(
      { actorId: "u1", file: { title: "Plan", projectId: "p1" }, version: VERSION },
      tx,
    );
    expect(out).toEqual({ id: "f9", versionId: "v9" });
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith(tx, expect.objectContaining({ entityId: "f9" }));
  });
});

describe("addFileVersion", () => {
  it("appends a version, makes it current and emits file.version_added", async () => {
    const out = await addFileVersion({ fileId: "f1", actorId: "u1", request, via: "mcp", version: VERSION });
    expect(out).toEqual({ versionId: "v1" });
    expect(db.projectFileVersion.create).toHaveBeenCalledWith({
      data: { fileId: "f1", ...VERSION, uploadedById: "u1" },
      select: { id: true },
    });
    expect(db.projectFile.update).toHaveBeenCalledWith({ where: { id: "f1" }, data: { currentVersionId: "v1" } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "file.version_added",
      entityId: "f1",
      actor: { kind: "member", userId: "u1" },
      data: { versionId: "v1" },
      request,
      auditMetadata: { via: "mcp" },
    });
  });

  it("emits nothing when the pointer update throws", async () => {
    db.projectFile.update.mockRejectedValueOnce(new Error("boom"));
    await expect(addFileVersion({ fileId: "f1", actorId: "u1", version: VERSION })).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("trashFile", () => {
  it("archives only a live file, applies extra fields and emits file.trashed", async () => {
    expect(await trashFile({ fileId: "f1", actorId: "u1", request, extra: { partnerVisible: false } })).toBe(true);
    const call = db.projectFile.updateMany.mock.calls[0][0];
    expect(call.where).toEqual({ id: "f1", archivedAt: null });
    expect(call.data).toMatchObject({ partnerVisible: false });
    expect(call.data.archivedAt).toBeInstanceOf(Date);
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "file.trashed",
      entityId: "f1",
      actor: { kind: "member", userId: "u1" },
      data: { workspaceType: "Project", workspaceId: "p1", projectId: "p1" },
      request,
      auditMetadata: { title: "Plan" },
    });
  });

  it("does nothing when the file is already in the trash", async () => {
    db.projectFile.updateMany.mockResolvedValue({ count: 0 });
    expect(await trashFile({ fileId: "f1", actorId: "u1" })).toBe(false);
    expect(emit).not.toHaveBeenCalled();
  });

  it("does nothing for a missing file", async () => {
    db.projectFile.findUnique.mockResolvedValue(null);
    expect(await trashFile({ fileId: "gone", actorId: "u1" })).toBe(false);
    expect(db.projectFile.updateMany).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("tags the audit entry with the caller's extra metadata", async () => {
    await trashFile({ fileId: "f1", actorId: "u1", auditMetadata: { soft: true } });
    expect(emit).toHaveBeenCalledWith(db, expect.objectContaining({ auditMetadata: { title: "Plan", soft: true } }));
  });
});

describe("restoreFile", () => {
  it("clears archivedAt and emits file.restored", async () => {
    await restoreFile({ fileId: "f1", actorId: "u1", request });
    expect(db.projectFile.update).toHaveBeenCalledWith({ where: { id: "f1" }, data: { archivedAt: null } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "file.restored",
      entityId: "f1",
      actor: { kind: "member", userId: "u1" },
      data: {},
      request,
      auditMetadata: { type: "file", title: "Plan" },
    });
  });

  it("detaches the file from its trashed folder when re-homing it", async () => {
    await restoreFile({ fileId: "f1", actorId: "u1", rehome: true });
    expect(db.projectFile.update).toHaveBeenCalledWith({
      where: { id: "f1" },
      data: { archivedAt: null, folderPageId: null },
    });
  });

  it("emits nothing when the update throws", async () => {
    db.projectFile.update.mockRejectedValueOnce(new Error("boom"));
    await expect(restoreFile({ fileId: "f1", actorId: "u1" })).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("purgeFile", () => {
  it("deletes the row and emits file.purged with the place it lived", async () => {
    await purgeFile({ fileId: "f1", actorId: "u1", request, via: "mcp" });
    expect(db.projectFile.delete).toHaveBeenCalledWith({ where: { id: "f1" } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "file.purged",
      entityId: "f1",
      actor: { kind: "member", userId: "u1" },
      data: { workspaceType: "Project", workspaceId: "p1", projectId: "p1" },
      request,
      auditMetadata: { type: "file", title: "Plan", via: "mcp" },
    });
  });

  it("records the system as the actor when no member purges it", async () => {
    await purgeFile({ fileId: "f1", actorId: null });
    expect(vi.mocked(emit).mock.calls[0][1]).toMatchObject({ actor: { kind: "system" } });
  });

  it("emits nothing when the delete throws", async () => {
    db.projectFile.delete.mockRejectedValueOnce(new Error("boom"));
    await expect(purgeFile({ fileId: "f1", actorId: "u1" })).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });

  describe("stored objects", () => {
    const versions = (...keys: string[]) => keys.map((s3Key) => ({ s3Key }));

    it("deletes the object of every version once the row is gone", async () => {
      db.projectFileVersion.findMany
        .mockResolvedValueOnce(versions("uploads/drive-files/a", "uploads/drive-files/b"))
        .mockResolvedValueOnce([]);
      await purgeFile({ fileId: "f1", actorId: "u1" });
      expect(deleteObjects).toHaveBeenCalledExactlyOnceWith(["uploads/drive-files/a", "uploads/drive-files/b"]);
      expect(db.projectFile.delete.mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(deleteObjects).mock.invocationCallOrder[0]);
    });

    it("leaves objects that belong to other features, whatever the file row points at", async () => {
      db.projectFileVersion.findMany
        .mockResolvedValueOnce(
          versions(
            "uploads/drive-files/a",
            "uploads/avatars/u2/photo.webp",
            "uploads/doc-images/figure.png",
            "uploads/resumes/u2/cv.pdf",
            "uploads/expense-receipts/u2/r1",
            "recordings/r1/mic/0/0000.pcm",
          ),
        )
        .mockResolvedValueOnce([]);
      const result = await purgeFile({ fileId: "f1", actorId: "u1" });
      expect(deleteObjects).toHaveBeenCalledExactlyOnceWith(["uploads/drive-files/a"]);
      expect(result.objectKeys).toEqual(["uploads/drive-files/a"]);
    });

    it("keeps an object another version row still points at", async () => {
      db.projectFileVersion.findMany
        .mockResolvedValueOnce(versions("uploads/drive-files/a", "uploads/drive-files/b"))
        .mockResolvedValueOnce(versions("uploads/drive-files/b"));
      await purgeFile({ fileId: "f1", actorId: "u1" });
      expect(deleteObjects).toHaveBeenCalledExactlyOnceWith(["uploads/drive-files/a"]);
    });

    it("deletes nothing when the file has no versions or every key is still used", async () => {
      await purgeFile({ fileId: "f1", actorId: "u1" });
      db.projectFileVersion.findMany.mockResolvedValueOnce(versions("uploads/drive-files/a")).mockResolvedValueOnce(versions("uploads/drive-files/a"));
      await purgeFile({ fileId: "f1", actorId: "u1" });
      expect(deleteObjects).not.toHaveBeenCalled();
    });

    it("does not touch storage when the row delete fails", async () => {
      db.projectFileVersion.findMany.mockResolvedValueOnce(versions("uploads/drive-files/a"));
      db.projectFile.delete.mockRejectedValueOnce(new Error("boom"));
      await expect(purgeFile({ fileId: "f1", actorId: "u1" })).rejects.toThrow("boom");
      expect(deleteObjects).not.toHaveBeenCalled();
    });

    it("logs a storage failure without undoing the purge", async () => {
      const log = vi.spyOn(console, "error").mockImplementation(() => {});
      db.projectFileVersion.findMany.mockResolvedValueOnce(versions("uploads/drive-files/a")).mockResolvedValueOnce([]);
      vi.mocked(deleteObjects).mockRejectedValueOnce(new Error("s3 down"));
      const out = await purgeFile({ fileId: "f1", actorId: "u1" });
      await expect(out.storageDeleted).resolves.toBe(false);
      expect(out.objectKeys).toEqual(["uploads/drive-files/a"]);
      expect(emit).toHaveBeenCalled();
      expect(log).toHaveBeenCalledWith(expect.stringContaining("could not delete"), "f1", ["uploads/drive-files/a"], "s3 down");
      log.mockRestore();
    });

    it("reports the stored objects as deleted once storage confirms it", async () => {
      db.projectFileVersion.findMany.mockResolvedValueOnce(versions("uploads/drive-files/a")).mockResolvedValueOnce([]);
      vi.mocked(deleteObjects).mockResolvedValueOnce(undefined);
      const out = await purgeFile({ fileId: "f1", actorId: "u1" });
      await expect(out.storageDeleted).resolves.toBe(true);
    });

    it("reports storage as done when there was nothing to delete", async () => {
      const out = await purgeFile({ fileId: "f1", actorId: "u1" });
      await expect(out.storageDeleted).resolves.toBe(true);
    });
  });
});

describe("moveFile", () => {
  it("sets the folder and emits file.moved with the folder it left", async () => {
    db.projectFile.findUnique.mockResolvedValue({ folderPageId: "old" });
    await moveFile({ fileId: "f1", folderPageId: "new", actorId: "u1", request });
    expect(db.projectFile.update).toHaveBeenCalledWith({ where: { id: "f1" }, data: { folderPageId: "new" } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "file.moved",
      entityId: "f1",
      actor: { kind: "member", userId: "u1" },
      data: { fromFolderPageId: "old", toFolderPageId: "new" },
      request,
    });
  });

  it("writes the scope columns and title it is given in the same update as the folder", async () => {
    db.projectFile.findUnique.mockResolvedValue({ folderPageId: "old" });
    await moveFile({
      fileId: "f1",
      folderPageId: "new",
      actorId: "u1",
      data: { projectId: null, workspaceType: "Lab", workspaceId: null, title: "Plan (2)" },
    });
    expect(db.projectFile.update).toHaveBeenCalledWith({
      where: { id: "f1" },
      data: { projectId: null, workspaceType: "Lab", workspaceId: null, title: "Plan (2)", folderPageId: "new" },
    });
  });

  it("emits nothing when the write throws", async () => {
    db.projectFile.findUnique.mockResolvedValue({ folderPageId: null });
    db.projectFile.update.mockRejectedValue(new Error("boom"));
    await expect(moveFile({ fileId: "f1", folderPageId: "new", actorId: "u1" })).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });

  it("uses a passed transaction instead of opening one", async () => {
    db.projectFile.findUnique.mockResolvedValue({ folderPageId: null });
    const tx = { projectFile: { update: vi.fn() } } as any;
    await moveFile({ fileId: "f1", folderPageId: null, actorId: "u1" }, tx);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(tx.projectFile.update).toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith(tx, expect.objectContaining({ type: "file.moved" }));
  });
});

describe("updateFile", () => {
  it("emits file.updated naming only the tracked fields written", async () => {
    await updateFile({ fileId: "f1", actorId: "u1", request, data: { title: "New", sessionId: null } });
    expect(db.projectFile.update).toHaveBeenCalledWith({ where: { id: "f1" }, data: { title: "New", sessionId: null } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
      type: "file.updated",
      entityId: "f1",
      actor: { kind: "member", userId: "u1" },
      data: { fields: ["title", "sessionId"] },
      request,
    });
  });

  it("emits nothing when no tracked field changes", async () => {
    await updateFile({ fileId: "f1", actorId: "u1", data: { currentVersionId: "v2" } });
    expect(db.projectFile.update).toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("hands the partner visibility audit metadata to the event", async () => {
    await updateFile({ fileId: "f1", actorId: "u1", request, via: "mcp", data: { partnerVisible: true }, auditMetadata: { projectId: "p1" } });
    expect(emit).toHaveBeenCalledWith(
      db,
      expect.objectContaining({
        data: { fields: ["partnerVisible"] },
        auditMetadata: { partnerVisible: true, via: "mcp", projectId: "p1" },
      }),
    );
  });

  it("does not emit when the write throws", async () => {
    db.projectFile.update.mockRejectedValue(new Error("boom"));
    await expect(updateFile({ fileId: "f1", actorId: "u1", data: { partnerVisible: true } })).rejects.toThrow("boom");
    expect(emit).not.toHaveBeenCalled();
  });
});
