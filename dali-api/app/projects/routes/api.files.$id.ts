import type { Route } from "./+types/api.files.$id";
import { z } from "zod";
import { prisma } from "~/lib/db.server";
import { requireAuth, requireLabMemberSession, isLabMemberSession, redirectPartnerToPortal } from "~/lib/auth";
import { canViewFile, canEditFile } from "~/lib/fileAccess.server";
import { UNKNOWN_LABEL } from "~/lib/display";
import { withCors, handlePreflight } from "~/lib/cors";
import { addFileVersion } from "~/drive/lib/file-lifecycle.server";
import { renameItem, trashItem, failureResponse } from "~/drive/lib/drive-items.server";
import { getDownloadUrl } from "~/lib/s3.server";
import { downloadFileName } from "~/lib/file-download-name";
import { hydrateAuthors } from "~/lib/collabAuth.server";
import { isUploadKeyIssuedTo } from "~/lib/upload-keys";
import { notifyFileNewVersion } from "../lib/file-notifications.server";

// GET    /api/files/:id           — version list (newest first) + signed download URLs
// POST   /api/files/:id           — rename: { intent: "rename", title }
//                                    new version: { intent: "version", s3Key, fileName, contentType, sizeBytes }
// DELETE /api/files/:id           — soft delete (archivedAt)
//
// Project files gate on project edit (isCore === Admin || Core); Lab-scoped
// drive files gate on lab membership. Re-uploading appends a ProjectFileVersion
// and advances currentVersionId; old versions stay downloadable.

const RenameSchema = z.object({
  intent: z.literal("rename"),
  title: z.string().trim().min(1).max(200),
});

const VersionSchema = z.object({
  intent: z.literal("version"),
  s3Key: z.string().trim().min(1),
  fileName: z.string().trim().min(1).max(255),
  contentType: z.string().trim().min(1).max(200),
  sizeBytes: z.number().int().nonnegative(),
});

const BodySchema = z.discriminatedUnion("intent", [RenameSchema, VersionSchema]);

export async function loader({ request, params }: Route.LoaderArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;

  const auth = await requireAuth(request);
  if (!auth.ok) return withCors(request, auth.response);
  if (!(await isLabMemberSession(auth, request)) || (await redirectPartnerToPortal(auth))) {
    return withCors(request, Response.json({ error: "File not found" }, { status: 404 }));
  }

  const file = await prisma.projectFile.findUnique({
    where: { id: params.id },
    select: {
      id: true,
      title: true,
      currentVersionId: true,
      archivedAt: true,
      projectId: true,
      workspaceType: true,
      workspaceId: true,
      folderPageId: true,
      linkAccess: true,
      linkPermission: true,
      versions: {
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          fileName: true,
          contentType: true,
          sizeBytes: true,
          uploadedById: true,
          createdAt: true,
          s3Key: true,
        },
      },
    },
  });
  if (!file || file.archivedAt !== null) {
    return withCors(request, Response.json({ error: "File not found" }, { status: 404 }));
  }
  // 404 (not 403) so a private file's existence is hidden.
  if (!(await canViewFile(auth.user.sub, file, request))) {
    return withCors(request, Response.json({ error: "File not found" }, { status: 404 }));
  }

  const uploaderNames = await hydrateAuthors(file.versions.map((v) => v.uploadedById));
  const nameById = new Map(uploaderNames.map((u) => [u.id, u.name]));

  // Sign a short-lived download URL per version. N is small (one row per
  // re-upload) so this stays cheap.
  const versions = await Promise.all(
    file.versions.map(async (v) => ({
      id: v.id,
      fileName: v.fileName,
      contentType: v.contentType,
      sizeBytes: v.sizeBytes,
      uploadedBy: nameById.get(v.uploadedById) ?? UNKNOWN_LABEL,
      createdAt: v.createdAt.toISOString(),
      isCurrent: v.id === file.currentVersionId,
      downloadUrl: await getDownloadUrl(v.s3Key, { fileName: downloadFileName(file.title, v.fileName) }),
    })),
  );

  return withCors(request, Response.json({ id: file.id, title: file.title, versions }));
}

export async function action({ request, params }: Route.ActionArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;

  if (request.method !== "POST" && request.method !== "DELETE") {
    return withCors(request, Response.json({ error: "Method not allowed" }, { status: 405 }));
  }
  const gate = await requireLabMemberSession(request);
  if (!gate.ok) return withCors(request, gate.response);
  const auth = gate.auth;
  const file = await prisma.projectFile.findUnique({
    where: { id: params.id },
    select: {
      id: true,
      archivedAt: true,
      projectId: true,
      workspaceType: true,
      workspaceId: true,
      folderPageId: true,
      linkAccess: true,
      linkPermission: true,
    },
  });
  if (!file || file.archivedAt !== null) {
    return withCors(request, Response.json({ error: "File not found" }, { status: 404 }));
  }
  if (!(await canEditFile(auth.user.sub, file, request))) {
    return withCors(request, Response.json({ error: "You can't edit this file" }, { status: 403 }));
  }

  if (request.method === "DELETE") {
    const trashed = await trashItem({ item: { type: "file", id: file.id }, userId: auth.user.sub, request });
    if (!trashed.ok) return withCors(request, failureResponse(trashed));
    return withCors(request, Response.json({ ok: true }));
  }

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return withCors(request, Response.json({ error: "Invalid JSON" }, { status: 400 }));
  }
  const parsed = BodySchema.safeParse(raw);
  if (!parsed.success) {
    return withCors(request, Response.json({ error: "Invalid body" }, { status: 400 }));
  }
  const body = parsed.data;

  if (body.intent === "rename") {
    const renamed = await renameItem({ item: { type: "file", id: file.id }, userId: auth.user.sub, request, title: body.title });
    if (!renamed.ok) return withCors(request, failureResponse(renamed));
    return withCors(request, Response.json({ ok: true, title: renamed.title }));
  }

  // intent === "version" — append a new version and make it current.
  const versionDirs = ["lab-files", ...(file.projectId ? [`project-files/${file.projectId}`] : [])];
  if (!isUploadKeyIssuedTo(body.s3Key, auth.user.sub, versionDirs)) {
    return withCors(request, Response.json({ error: "Invalid file key" }, { status: 400 }));
  }
  const version = await addFileVersion({
    fileId: file.id,
    actorId: auth.user.sub,
    request,
    version: {
      s3Key: body.s3Key,
      fileName: body.fileName,
      contentType: body.contentType,
      sizeBytes: body.sizeBytes,
    },
  });
  // Close the feedback loop: whoever commented on the previous iteration
  // hears that a new one landed.
  void notifyFileNewVersion({ fileId: file.id, uploadedById: auth.user.sub }).catch(
    (err) => console.error(`file ${file.id}: new version notify failed`, err),
  );
  return withCors(request, Response.json({ ok: true, versionId: version.versionId }));
}
