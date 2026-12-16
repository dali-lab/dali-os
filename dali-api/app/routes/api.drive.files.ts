import { z } from "zod";
import { requireAuth } from "~/lib/auth";
import { withCors, handlePreflight } from "~/lib/cors";
import { parseJson } from "~/lib/validate";
import { isUploadKeyIssuedTo } from "~/lib/upload-keys";
import { createFileItem, reserveFileName, failureResponse, type Drive } from "~/drive/lib/drive-items.server";

// POST /api/drive/files
//
// Register an uploaded file (already in S3) under a drive: the lab-wide drive, Core, My Drive, a project or a
// course. With `reserve: true` and no S3 fields it only checks where the file would go and returns the
// name it would get, so a client can refuse or rename before sending any bytes.

const ScopeSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("Lab") }),
  z.object({ kind: z.literal("Core") }),
  z.object({ kind: z.literal("Member") }),
  z.object({ kind: z.literal("Project"), projectId: z.string().trim().min(1) }),
  z.object({ kind: z.literal("EducationOffering"), offeringId: z.string().trim().min(1) }),
]);

const Placement = {
  title: z.string().trim().min(1).max(200),
  scope: ScopeSchema,
  folderPageId: z.string().trim().min(1).optional(),
};

const ReserveSchema = z.object({ reserve: z.literal(true), ...Placement });

const CreateDriveFileSchema = z.object({
  s3Key: z.string().trim().min(1),
  fileName: z.string().trim().min(1).max(255),
  contentType: z.string().trim().min(1).max(200),
  sizeBytes: z.number().int().nonnegative(),
  ...Placement,
});

type Scope = z.infer<typeof ScopeSchema>;

function driveOfScope(scope: Scope, userId: string): Drive {
  switch (scope.kind) {
    case "Lab":
      return { workspaceType: "Lab", workspaceId: null };
    case "Core":
      return { workspaceType: "Core", workspaceId: null };
    case "Member":
      return { workspaceType: "Member", workspaceId: userId };
    case "Project":
      return { workspaceType: "Project", workspaceId: scope.projectId };
    case "EducationOffering":
      return { workspaceType: "EducationOffering", workspaceId: scope.offeringId };
  }
}

export async function action({ request }: { request: Request }) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;

  if (request.method !== "POST") {
    return withCors(request, Response.json({ error: "Method not allowed" }, { status: 405 }));
  }

  const auth = await requireAuth(request);
  if (!auth.ok) return withCors(request, auth.response);
  const userId = auth.user.sub;

  const raw = await parseJson(request, z.union([ReserveSchema, CreateDriveFileSchema]));
  if (raw instanceof Response) return withCors(request, raw);

  const placement = {
    userId,
    request,
    title: raw.title,
    folderId: raw.folderPageId ?? null,
    drive: driveOfScope(raw.scope, userId),
  };

  if ("reserve" in raw) {
    const reserved = await reserveFileName(placement);
    if (!reserved.ok) return withCors(request, failureResponse(reserved));
    return withCors(request, Response.json({ title: reserved.title }));
  }

  const uploadDirs = [
    "drive-files",
    "lab-files",
    ...(raw.scope.kind === "Project" ? [`project-files/${raw.scope.projectId}`] : []),
  ];
  if (!isUploadKeyIssuedTo(raw.s3Key, userId, uploadDirs)) {
    return withCors(request, Response.json({ error: "Invalid file key" }, { status: 400 }));
  }

  const created = await createFileItem({
    ...placement,
    version: { s3Key: raw.s3Key, fileName: raw.fileName, contentType: raw.contentType, sizeBytes: raw.sizeBytes },
  });
  if (!created.ok) return withCors(request, failureResponse(created));
  return withCors(request, Response.json({ id: created.id, title: created.title }, { status: 201 }));
}
