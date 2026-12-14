// MCP `upload_drive_file` — register an already-uploaded S3 file in the Lab
// Core or Member (My Drive) scope. Project-scope files are handled by the existing
// upload_project_file tool.
//
// The S3 upload itself must be done separately (e.g. via presign); this tool
// only records the metadata row and wires the version.
//
// ACCESS MODEL:
//   Lab scope    — caller must be a lab member; if folderPageId given, must
//                  have edit access to that folder page.
//   Member scope — any authenticated caller (the file is owned by the caller).
//                  If folderPageId given, must have edit access to it.

import { isCore, isLabMember } from "~/lib/roles";
import { prisma } from "~/lib/db.server";
import { getPageAccess } from "~/lib/pageAccess.server";
import { createFileWithVersion } from "~/drive/lib/file-lifecycle.server";
import { isUploadKeyIssuedTo } from "~/lib/upload-keys";

const DRIVE_UPLOAD_DIRS = ["drive-files", "lab-files"];

export const UPLOAD_DRIVE_FILE_TOOL = {
  name: "upload_drive_file",
  description:
    "Register an already-uploaded S3 file in the Lab, Core or Member (My Drive) scope. The S3 object must exist at the given key (from the presign endpoint). Lab scope requires lab membership; Core scope is for Core members and takes folders in the Core drive; Member scope creates a private file owned by the caller. Optional folderPageId places the file in a Drive folder (requires edit access to that folder). Project-scope files use upload_project_file instead.",
  inputSchema: {
    type: "object" as const,
    properties: {
      s3Key: {
        type: "string",
        minLength: 1,
        description: "S3 object key the upload endpoint issued to the caller for a Drive file (under 'uploads/drive-files/').",
      },
      title: { type: "string", minLength: 1, maxLength: 200, description: "Human-facing file name." },
      fileName: {
        type: "string",
        minLength: 1,
        maxLength: 255,
        description: "Original client filename shown on download.",
      },
      contentType: { type: "string", minLength: 1, maxLength: 200, description: "MIME type." },
      sizeBytes: { type: "number", description: "File size in bytes (non-negative integer)." },
      scope: {
        type: "string",
        enum: ["Lab", "Core", "Member"],
        description: "'Lab' for lab-wide files; 'Core' for the Core drive (Core members); 'Member' for personal My Drive files.",
      },
      folderPageId: {
        type: "string",
        description: "Optional Drive folder page id to place the file in.",
      },
    },
    required: ["s3Key", "title", "fileName", "contentType", "sizeBytes", "scope"],
    additionalProperties: false,
  },
  requiredScope: "mcp:write" as const,
};

export class UploadDriveFileError extends Error {
  constructor(message: string, public status: number) {
    super(message);
    this.name = "UploadDriveFileError";
  }
}

type Input = {
  s3Key: string;
  title: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  scope: "Lab" | "Core" | "Member";
  folderPageId?: string;
};

export async function runUploadDriveFile(callerId: string, input: Input) {
  if (!isUploadKeyIssuedTo(input.s3Key, callerId, DRIVE_UPLOAD_DIRS)) {
    throw new UploadDriveFileError(
      "Invalid file key. Pass a key the upload endpoint issued to you for a Drive file.",
      400,
    );
  }
  if (!Number.isInteger(input.sizeBytes) || input.sizeBytes < 0) {
    throw new UploadDriveFileError("sizeBytes must be a non-negative integer", 400);
  }

  const { scope, folderPageId } = input;

  // Validate destination folder access if given.
  if (folderPageId) {
    const folderAccess = await getPageAccess(callerId, folderPageId);
    if (!folderAccess.canEdit) {
      throw new UploadDriveFileError("No edit access to the target folder", 403);
    }
    const folder = await prisma.page.findUnique({ where: { id: folderPageId }, select: { workspaceType: true } });
    if ((folder?.workspaceType === "Core") !== (scope === "Core")) {
      throw new UploadDriveFileError(
        scope === "Core" ? "That folder isn't in the Core drive" : "That folder is in the Core drive. Use scope 'Core'.",
        400,
      );
    }
  }

  if (scope === "Core" && !(await isCore(callerId))) {
    throw new UploadDriveFileError("Forbidden", 403);
  }

  if (scope === "Lab") {
    if (!(await isLabMember(callerId))) {
      throw new UploadDriveFileError("Forbidden", 403);
    }
  }
  // Member scope: any authenticated caller; the file becomes theirs.

  const file = await createFileWithVersion({
    actorId: callerId,
    via: "mcp",
    file: {
      title: input.title,
      workspaceType: scope,
      workspaceId: scope === "Member" ? callerId : null,
      folderPageId: folderPageId ?? null,
    },
    version: {
      s3Key: input.s3Key,
      fileName: input.fileName,
      contentType: input.contentType,
      sizeBytes: input.sizeBytes,
    },
  });

  return { id: file.id };
}
