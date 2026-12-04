import { describe, it, expect, beforeEach, vi } from "vitest";
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
import { prisma as __txDb } from "~/lib/db.server";
import { beforeEach as __txBefore } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    projectFile: {
      create: vi.fn(),
      update: vi.fn(),
    },
    projectFileVersion: {
      create: vi.fn(),
    },
    $transaction: vi.fn(),
  },
}));

vi.mock("~/lib/roles", () => ({
  isLabMemberOrAlum: vi.fn(),
}));

vi.mock("~/lib/pageAccess.server", () => ({
  getPageAccess: vi.fn(),
}));

vi.mock("~/drive/lib/file-lifecycle.server", () => ({
  createFileWithVersion: vi.fn(),
}));

import { isLabMemberOrAlum } from "~/lib/roles";
import { getPageAccess } from "~/lib/pageAccess.server";
import { createFileWithVersion } from "~/drive/lib/file-lifecycle.server";
import {
  UPLOAD_DRIVE_FILE_TOOL,
  runUploadDriveFile,
  UploadDriveFileError,
} from "~/mcp/tools/docs/upload-drive-file";

const BASE_INPUT = {
  s3Key: "uploads/test.pdf",
  title: "Test File",
  fileName: "test.pdf",
  contentType: "application/pdf",
  sizeBytes: 1024,
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(createFileWithVersion).mockResolvedValue({ id: "file1", versionId: "v1" });
});

describe("upload_drive_file", () => {
  it("requires the mcp:write scope", () => {
    expect(UPLOAD_DRIVE_FILE_TOOL.requiredScope).toBe("mcp:write");
  });

  it("rejects s3Key not starting with uploads/", async () => {
    await expect(
      runUploadDriveFile("u1", { ...BASE_INPUT, s3Key: "bad/path.pdf", scope: "Lab" }),
    ).rejects.toMatchObject({ name: "UploadDriveFileError", status: 400 });
  });

  it("rejects non-integer sizeBytes", async () => {
    await expect(
      runUploadDriveFile("u1", { ...BASE_INPUT, sizeBytes: 1.5, scope: "Lab" }),
    ).rejects.toMatchObject({ name: "UploadDriveFileError", status: 400 });
  });

  it("rejects Lab scope when caller is not a lab member", async () => {
    vi.mocked(isLabMemberOrAlum).mockResolvedValue(false);
    vi.mocked(getPageAccess).mockResolvedValue({ canView: true, canComment: true, canEdit: true } as never);
    await expect(
      runUploadDriveFile("u1", { ...BASE_INPUT, scope: "Lab" }),
    ).rejects.toMatchObject({ name: "UploadDriveFileError", status: 403 });
  });

  it("creates a Lab-scope file for a lab member", async () => {
    vi.mocked(isLabMemberOrAlum).mockResolvedValue(true);
    const out = await runUploadDriveFile("u1", { ...BASE_INPUT, scope: "Lab" });
    expect(out).toEqual({ id: "file1" });
    expect(createFileWithVersion).toHaveBeenCalledWith({
      actorId: "u1",
      via: "mcp",
      file: { title: "Test File", workspaceType: "Lab", workspaceId: null, folderPageId: null },
      version: {
        s3Key: "uploads/test.pdf",
        fileName: "test.pdf",
        contentType: "application/pdf",
        sizeBytes: 1024,
      },
    });
  });

  it("creates a Member-scope file for any authenticated caller", async () => {
    // No isLabMemberOrAlum call needed for Member scope
    const out = await runUploadDriveFile("u1", { ...BASE_INPUT, scope: "Member" });
    expect(out).toEqual({ id: "file1" });
    expect(isLabMemberOrAlum).not.toHaveBeenCalled();
    expect(createFileWithVersion).toHaveBeenCalledWith(
      expect.objectContaining({
        file: expect.objectContaining({ workspaceType: "Member", workspaceId: "u1" }),
      }),
    );
  });

  it("rejects folder placement when caller lacks edit access to folder", async () => {
    vi.mocked(isLabMemberOrAlum).mockResolvedValue(true);
    vi.mocked(getPageAccess).mockResolvedValue({ canView: true, canComment: false, canEdit: false } as never);
    await expect(
      runUploadDriveFile("u1", { ...BASE_INPUT, scope: "Lab", folderPageId: "folder1" }),
    ).rejects.toMatchObject({ name: "UploadDriveFileError", status: 403 });
  });

  it("allows Lab file with valid folder placement", async () => {
    vi.mocked(isLabMemberOrAlum).mockResolvedValue(true);
    vi.mocked(getPageAccess).mockResolvedValue({ canView: true, canComment: true, canEdit: true } as never);
    const out = await runUploadDriveFile("u1", { ...BASE_INPUT, scope: "Lab", folderPageId: "folder1" });
    expect(out).toEqual({ id: "file1" });
    expect(createFileWithVersion).toHaveBeenCalledWith(
      expect.objectContaining({ file: expect.objectContaining({ folderPageId: "folder1" }) }),
    );
  });
});

__txBefore(() => {
  (__txDb as any).$transaction = vi.fn((arg: any) => (typeof arg === "function" ? arg(__txDb) : Promise.all(arg)));
});
