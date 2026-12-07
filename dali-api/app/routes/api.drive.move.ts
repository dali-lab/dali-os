import type { Route } from "./+types/api.drive.move";
import { z } from "zod";
import { requireAuth } from "~/lib/auth";
import { withCors, handlePreflight } from "~/lib/cors";
import { parseJson } from "~/lib/validate";
import { moveItem, failureResponse, type DriveItemType } from "~/drive/lib/drive-items.server";

const BodySchema = z.object({
  itemType: z.enum(["page", "file", "form", "rubric", "agreement"]),
  itemId: z.string().min(1),
  destFolderPageId: z.string().min(1).nullable(),
  destDrive: z
    .object({
      workspaceType: z.enum(["Lab", "Project", "EducationOffering"]),
      workspaceId: z.string().min(1).nullable(),
    })
    .optional(),
  beforeId: z.string().min(1).nullable().optional(),
});

export async function action({ request }: Route.ActionArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;
  if (request.method !== "POST") {
    return withCors(request, Response.json({ error: "Method not allowed" }, { status: 405 }));
  }

  const auth = await requireAuth(request);
  if (!auth.ok) return withCors(request, auth.response);

  const body = await parseJson(request, BodySchema);
  if (body instanceof Response) return withCors(request, body);

  const result = await moveItem({
    item: { type: body.itemType as DriveItemType, id: body.itemId },
    userId: auth.user.sub,
    request,
    target: {
      folderId: body.destFolderPageId,
      beforeId: body.beforeId,
      drive: body.destDrive
        ? {
            workspaceType: body.destDrive.workspaceType,
            workspaceId: body.destDrive.workspaceType === "Lab" ? null : (body.destDrive.workspaceId ?? null),
          }
        : null,
    },
  });
  if (!result.ok) return withCors(request, failureResponse(result));
  const { ok: _ok, ...moved } = result;
  return withCors(request, Response.json({ ok: true, moved }));
}
