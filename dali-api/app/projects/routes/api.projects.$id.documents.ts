import type { Route } from "./+types/api.projects.$id.documents";
import { z } from "zod";
import { requireProjectEditAccess } from "~/lib/auth";
import { withCors, handlePreflight } from "~/lib/cors";
import { parseJson } from "~/lib/validate";
import { createItem, failureResponse } from "~/drive/lib/drive-items.server";

// POST /api/projects/:id/documents: add a project document or folder. Body: { title, kind?, parentPageId? }.

const BodySchema = z.object({
  title: z.string().trim().min(1).max(200),
  kind: z.enum(["FreeForm", "Folder", "Whiteboard", "Slides"]).optional().default("FreeForm"),
  parentPageId: z.string().min(1).optional(),
});

export async function action({ request, params }: Route.ActionArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;

  if (request.method !== "POST") {
    return withCors(request, Response.json({ error: "Method not allowed" }, { status: 405 }));
  }
  const gate = await requireProjectEditAccess(request, params.id!);
  if (!gate.ok) return gate.response;

  const body = await parseJson(request, BodySchema);
  if (body instanceof Response) return withCors(request, body);

  const created = await createItem({
    kind: body.kind,
    title: body.title,
    folderId: body.parentPageId ?? null,
    drive: { workspaceType: "Project", workspaceId: params.id! },
    userId: gate.auth.user.sub,
    request,
  });
  if (!created.ok) return withCors(request, failureResponse(created));
  return withCors(request, Response.json({ id: created.id, title: created.title }));
}
