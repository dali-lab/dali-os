/** The one module that may talk to the storage SDK and sign anything. */
export const SIGNER_MODULE = "lib/s3.server.ts";

/**
 * Files that ask `SIGNER_MODULE` for a signed upload or download URL today. Each one decides who gets
 * the URL, so a new caller is a new place that can hand out stored files. Sorted; shrink it when a
 * caller goes away.
 */
export const SIGNED_URL_CALLERS = [
  "blog/lib/story-cover.server.ts",
  "community/lib/gallery-base.server.ts",
  "community/lib/gallery.server.ts",
  "components/slides/pptx/export-images.server.ts",
  "drive/lib/drive-download.server.ts",
  "education/lib/certificate-templates.server.ts",
  "expenses/lib/expenses.server.ts",
  "expenses/lib/export.server.ts",
  "expenses/lib/receipts.server.ts",
  "expenses/lib/statement-upload.server.ts",
  "forms/lib/form-upload.server.ts",
  "hiring/lib/presign.ts",
  "lib/photo.ts",
  "lib/reactions.server.ts",
  "lib/transcription/chunks.server.ts",
  "mcp/tools/admin/payroll-import.ts",
  "mcp/tools/community/gallery.ts",
  "mcp/tools/docs/upload-drive-file.ts",
  "mcp/tools/expenses/export.ts",
  "mcp/tools/projects-extra/get-project-file.ts",
  "mcp/tools/projects-extra/project-file-upload.ts",
  "partners/lib/partner-project-view.server.ts",
  "projects/lib/project-cover.server.ts",
  "projects/routes/api.files.$id.download.ts",
  "projects/routes/api.files.$id.ts",
  "public-api/routes/api.v1.public.media.ts",
  "routes/api.drive.preview.ts",
  "routes/api.members.$id.resume.ts",
  "routes/api.upload.presign.ts",
  "routes/api.upload.raw.ts",
  "routes/api.upload.url.ts",
  "routes/documents.file.$fileId.tsx",
  "routes/portal.education.$offeringId.file.$fileId.tsx",
];

/**
 * Upload signers that build the object key themselves instead of calling `mintUploadKey`.
 * Each builds the key on the server from a fresh uuid, and reads no key from the client.
 */
export const SERVER_BUILT_UPLOAD_KEYS: Record<string, string> = {
  "expenses/lib/receipts.server.ts": "mintReceiptKey: the uploader's id plus a server uuid, checked again when the receipt is filed.",
  "expenses/lib/statement-upload.server.ts": "mintStatementKey: the uploader's id plus a server uuid, checked again on import.",
  "mcp/tools/admin/payroll-import.ts": "Fixed payroll prefix plus a server uuid. Admin-only tool.",
  "mcp/tools/community/gallery.ts": "Gallery prefix plus a server uuid and a cleaned file name.",
  "mcp/tools/projects-extra/project-file-upload.ts": "The project's own prefix plus a server uuid, after the project edit check.",
};
