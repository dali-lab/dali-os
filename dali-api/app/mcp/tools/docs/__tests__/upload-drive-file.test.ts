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
    page: { findUnique: vi.fn() },
    $transaction: vi.fn(),
  },
}));

vi.mock("~/lib/roles", () => ({
  isLabMember: vi.fn(),
  isCore: vi.fn(),
}));

vi.mock("~/lib/pageAccess.server", () => ({
  getPageAccess: vi.fn(),
}));

vi.mock("~/drive/lib/file-lifecycle.server", () => ({
  createFileWithVersion: vi.fn(),
}));

import { isLabMember, isCore } from "~/lib/roles";
import { prisma } from "~/lib/db.server";
import { getPageAccess } from "~/lib/pageAccess.server";
import { createFileWithVersion } from "~/drive/lib/file-lifecycle.server";
import {
  UPLOAD_DRIVE_FILE_TOOL,
  runUploadDriveFile,
  UploadDriveFileError,
} from "~/mcp/tools/docs/upload-drive-file";

const BASE_INPUT = {
  s3Key: "uploads/drive-files/0b0e8a52-3c1e-4d0c-9d6e-0d3c2f6f7a11-u_u1_test.pdf",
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

  it.each([
    ["a key outside uploads", "bad/path.pdf"],
    ["a key that was never issued", "uploads/test.pdf"],
    ["a key issued to someone else", "uploads/drive-files/0b0e8a52-3c1e-4d0c-9d6e-0d3c2f6f7a11-u_u2_test.pdf"],
    ["a reserved key", "uploads/resumes/u2/0b0e8a52-3c1e-4d0c-9d6e-0d3c2f6f7a11.pdf"],
    ["a payroll import", "uploads/payroll-imports/0b0e8a52-3c1e-4d0c-9d6e-0d3c2f6f7a11-timesheet.csv"],
    ["another feature's object", "uploads/avatars/u2/0b0e8a52-3c1e-4d0c-9d6e-0d3c2f6f7a11.webp"],
    ["a project upload", "uploads/project-files/p1/0b0e8a52-3c1e-4d0c-9d6e-0d3c2f6f7a11-deck.pdf"],
  ])("rejects %s for every scope, writing nothing", async (_label, s3Key) => {
    for (const scope of ["Lab", "Member"] as const) {
      await expect(runUploadDriveFile("u1", { ...BASE_INPUT, s3Key, scope })).rejects.toMatchObject({ status: 400 });
    }
    expect(createFileWithVersion).not.toHaveBeenCalled();
  });

  it("rejects non-integer sizeBytes", async () => {
    await expect(
      runUploadDriveFile("u1", { ...BASE_INPUT, sizeBytes: 1.5, scope: "Lab" }),
    ).rejects.toMatchObject({ name: "UploadDriveFileError", status: 400 });
  });

  it("rejects Lab scope when caller is not a lab member", async () => {
    vi.mocked(isLabMember).mockResolvedValue(false);
    vi.mocked(getPageAccess).mockResolvedValue({ canView: true, canComment: true, canEdit: true } as never);
    await expect(
      runUploadDriveFile("u1", { ...BASE_INPUT, scope: "Lab" }),
    ).rejects.toMatchObject({ name: "UploadDriveFileError", status: 403 });
  });

  it("creates a Lab-scope file for a lab member", async () => {
    vi.mocked(isLabMember).mockResolvedValue(true);
    const out = await runUploadDriveFile("u1", { ...BASE_INPUT, scope: "Lab" });
    expect(out).toEqual({ id: "file1" });
    expect(createFileWithVersion).toHaveBeenCalledWith({
      actorId: "u1",
      via: "mcp",
      file: { title: "Test File", workspaceType: "Lab", workspaceId: null, folderPageId: null },
      version: {
        s3Key: "uploads/drive-files/0b0e8a52-3c1e-4d0c-9d6e-0d3c2f6f7a11-u_u1_test.pdf",
        fileName: "test.pdf",
        contentType: "application/pdf",
        sizeBytes: 1024,
      },
    });
  });

  it("creates a Member-scope file for any authenticated caller", async () => {
    // No isLabMember call needed for Member scope
    const out = await runUploadDriveFile("u1", { ...BASE_INPUT, scope: "Member" });
    expect(out).toEqual({ id: "file1" });
    expect(isLabMember).not.toHaveBeenCalled();
    expect(createFileWithVersion).toHaveBeenCalledWith(
      expect.objectContaining({
        file: expect.objectContaining({ workspaceType: "Member", workspaceId: "u1" }),
      }),
    );
  });

  it("rejects folder placement when caller lacks edit access to folder", async () => {
    vi.mocked(isLabMember).mockResolvedValue(true);
    vi.mocked(getPageAccess).mockResolvedValue({ canView: true, canComment: false, canEdit: false } as never);
    await expect(
      runUploadDriveFile("u1", { ...BASE_INPUT, scope: "Lab", folderPageId: "folder1" }),
    ).rejects.toMatchObject({ name: "UploadDriveFileError", status: 403 });
  });

  it("allows Lab file with valid folder placement", async () => {
    vi.mocked(isLabMember).mockResolvedValue(true);
    vi.mocked(getPageAccess).mockResolvedValue({ canView: true, canComment: true, canEdit: true } as never);
    vi.mocked(prisma.page.findUnique).mockResolvedValue({ workspaceType: "Lab" } as never);
    const out = await runUploadDriveFile("u1", { ...BASE_INPUT, scope: "Lab", folderPageId: "folder1" });
    expect(out).toEqual({ id: "file1" });
    expect(createFileWithVersion).toHaveBeenCalledWith(
      expect.objectContaining({ file: expect.objectContaining({ folderPageId: "folder1" }) }),
    );
  });

  describe("Core scope", () => {
    beforeEach(() => {
      vi.mocked(getPageAccess).mockResolvedValue({ canView: true, canComment: true, canEdit: true } as never);
      vi.mocked(prisma.page.findUnique).mockResolvedValue({ workspaceType: "Core" } as never);
    });

    it("files a Core file in the Core workspace for a Core caller", async () => {
      vi.mocked(isCore).mockResolvedValue(true);
      const out = await runUploadDriveFile("u1", { ...BASE_INPUT, scope: "Core", folderPageId: "hiring" });
      expect(out).toEqual({ id: "file1" });
      expect(createFileWithVersion).toHaveBeenCalledWith(
        expect.objectContaining({ file: expect.objectContaining({ workspaceType: "Core", workspaceId: null, folderPageId: "hiring" }) }),
      );
    });

    it("refuses a caller who is not Core, writing nothing", async () => {
      vi.mocked(isCore).mockResolvedValue(false);
      await expect(runUploadDriveFile("u1", { ...BASE_INPUT, scope: "Core", folderPageId: "hiring" })).rejects.toMatchObject({ status: 403 });
      expect(createFileWithVersion).not.toHaveBeenCalled();
    });

    it("refuses a Lab upload into a Core folder and a Core upload into a Lab folder", async () => {
      vi.mocked(isCore).mockResolvedValue(true);
      vi.mocked(isLabMember).mockResolvedValue(true);
      await expect(runUploadDriveFile("u1", { ...BASE_INPUT, scope: "Lab", folderPageId: "hiring" })).rejects.toMatchObject({ status: 400 });
      vi.mocked(prisma.page.findUnique).mockResolvedValue({ workspaceType: "Lab" } as never);
      await expect(runUploadDriveFile("u1", { ...BASE_INPUT, scope: "Core", folderPageId: "lab-folder" })).rejects.toMatchObject({ status: 400 });
      expect(createFileWithVersion).not.toHaveBeenCalled();
    });
  });
});

__txBefore(() => {
  (__txDb as any).$transaction = vi.fn((arg: any) => (typeof arg === "function" ? arg(__txDb) : Promise.all(arg)));
});
