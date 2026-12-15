import { isCore, isLabMember } from "~/lib/roles";
import { prisma } from "~/lib/db.server";
import { getPageAccess } from "~/lib/pageAccess.server";
import { createFileWithVersion } from "~/drive/lib/file-lifecycle.server";
import { isUploadKeyIssuedTo, mintUploadKey } from "~/lib/upload-keys";
import { getUploadPost, isS3Configured } from "~/lib/s3.server";
import { isBlockedUpload, uploadCapForUploader } from "~/lib/file-validation";
import { curlCommand } from "../presigned-upload";

const DRIVE_UPLOAD_DIRS = ["drive-files", "lab-files"];

export const UPLOAD_DRIVE_FILE_TOOL = {
  name: "upload_drive_file",
  description:
    "Register an already-uploaded S3 file in the Lab, Core or Member (My Drive) scope. Upload the bytes first with create_drive_file_upload and pass the key it returned. Lab scope requires lab membership; Core scope is for Core members and takes folders in the Core drive; Member scope creates a private file owned by the caller. Optional folderPageId places the file in a Drive folder (requires edit access to that folder). Project-scope files use upload_project_file instead.",
  inputSchema: {
    type: "object" as const,
    properties: {
      s3Key: {
        type: "string",
        minLength: 1,
        description: "The key create_drive_file_upload returned (or the upload endpoint issued to the caller for a Drive file).",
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

export const CREATE_DRIVE_FILE_UPLOAD_TOOL = {
  name: "create_drive_file_upload",
  description:
    "Start uploading a file for upload_drive_file. Returns a presigned S3 POST (uploadUrl + fields), a ready curl command for a POSIX shell and the key. Run the command with the local file path, expect HTTP 204, then call upload_drive_file with the key. Lab members can upload up to 100 MB, everyone else up to 10 MB. The link expires with expiresAt.",
  inputSchema: {
    type: "object" as const,
    properties: {
      fileName: {
        type: "string",
        minLength: 1,
        maxLength: 255,
        description: "File name including extension, e.g. 'budget.xlsx'.",
      },
      contentType: {
        type: "string",
        minLength: 1,
        maxLength: 200,
        description: "MIME type. It is signed into the upload, so the Content-Type form field must match it exactly (the curl command sends it).",
      },
      sizeBytes: {
        type: "number",
        description: "Optional file size in bytes; a file over your limit is refused here instead of after the upload.",
      },
    },
    required: ["fileName", "contentType"],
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

export async function runCreateDriveFileUpload(
  callerId: string,
  input: { fileName: string; contentType: string; sizeBytes?: number },
) {
  const fileName = input.fileName.trim();
  const contentType = input.contentType.trim().toLowerCase();
  if (!fileName) throw new UploadDriveFileError("fileName is required", 400);
  if (isBlockedUpload(fileName, contentType)) throw new UploadDriveFileError("File type not allowed", 400);

  const key = mintUploadKey("drive-files", fileName, callerId);
  const cap = await uploadCapForUploader(key, () => isLabMember(callerId));
  if (input.sizeBytes !== undefined) {
    if (!Number.isInteger(input.sizeBytes) || input.sizeBytes < 0) {
      throw new UploadDriveFileError("sizeBytes must be a non-negative integer", 400);
    }
    if (input.sizeBytes > cap.maxBytes) throw new UploadDriveFileError(`File too large (max ${cap.label})`, 400);
  }
  if (!isS3Configured()) throw new UploadDriveFileError("File storage is not configured in this environment", 400);

  const { url, fields } = await getUploadPost(key, contentType, { maxBytes: cap.maxBytes, expiresIn: cap.expiresIn });
  return {
    key,
    uploadUrl: url,
    fields,
    maxBytes: cap.maxBytes,
    expiresAt: new Date(Date.now() + cap.expiresIn * 1000).toISOString(),
    curl: curlCommand(url, fields, fileName.replace(/[^A-Za-z0-9._-]/g, "_")),
    next: "Replace /path/to/… with the local file path and run the curl command; a final line of HTTP 204 means stored. Then call upload_drive_file with this key.",
  };
}

export async function runUploadDriveFile(callerId: string, input: Input) {
  if (!isUploadKeyIssuedTo(input.s3Key, callerId, DRIVE_UPLOAD_DIRS)) {
    throw new UploadDriveFileError(
      "Invalid file key. Pass the key create_drive_file_upload returned to you.",
      400,
    );
  }
  if (!Number.isInteger(input.sizeBytes) || input.sizeBytes < 0) {
    throw new UploadDriveFileError("sizeBytes must be a non-negative integer", 400);
  }

  const { scope, folderPageId } = input;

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
