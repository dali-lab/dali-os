import type { Route } from "./+types/api.drive.move";
import { z } from "zod";
import { requireAuth } from "~/lib/auth";
import { withCors, handlePreflight } from "~/lib/cors";
import { parseJson } from "~/lib/validate";
import { moveItem, failureResponse, type DriveItemType } from "~/drive/lib/drive-items.server";
import { previewMoveAccess } from "~/drive/lib/access-change.server";

const Ref = z.object({
  itemType: z.enum(["page", "file", "form", "rubric", "agreement"]),
  itemId: z.string().min(1),
});

const BodySchema = z.object({
  itemType: z.enum(["page", "file", "form", "rubric", "agreement"]),
  itemId: z.string().min(1),
  /** With `preview`, more items to include in the same preview. */
  alsoItems: z.array(Ref).max(200).optional(),
  preview: z.boolean().optional(),
  destFolderPageId: z.string().min(1).nullable(),
  destDrive: z
    .object({
      workspaceType: z.enum(["Lab", "Core", "Project", "EducationOffering"]),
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

  const target = {
    folderId: body.destFolderPageId,
    beforeId: body.beforeId,
    drive: body.destDrive
      ? {
          workspaceType: body.destDrive.workspaceType,
          workspaceId: body.destDrive.workspaceType === "Lab" || body.destDrive.workspaceType === "Core" ? null : (body.destDrive.workspaceId ?? null),
        }
      : null,
  };
  if (body.preview) {
    const refs = [{ itemType: body.itemType, itemId: body.itemId }, ...(body.alsoItems ?? [])].map((r) => ({
      type: r.itemType as DriveItemType,
      id: r.itemId,
    }));
    const change = await previewMoveAccess({ items: refs, target, userId: auth.user.sub, request });
    if ("ok" in change) return withCors(request, failureResponse(change));
    return withCors(request, Response.json({ ok: true, ...change }));
  }

  const result = await moveItem({
    item: { type: body.itemType as DriveItemType, id: body.itemId },
    userId: auth.user.sub,
    request,
    target,
  });
  if (!result.ok) return withCors(request, failureResponse(result));
  const { ok: _ok, ...moved } = result;
  return withCors(request, Response.json({ ok: true, moved }));
}
