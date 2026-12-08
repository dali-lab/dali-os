import type { Route } from "./+types/api.lab-documents";
import { z } from "zod";
import { requireMemberSession } from "~/lib/auth";
import { withCors, handlePreflight } from "~/lib/cors";
import { parseJson } from "~/lib/validate";
import { createItem, failureResponse } from "~/drive/lib/drive-items.server";

// POST /api/lab-documents: add a lab-wide document or folder. Body: { title, kind?, parentPageId? }.

const BodySchema = z.object({
  title: z.string().trim().min(1).max(200),
  kind: z.enum(["FreeForm", "Folder", "Whiteboard", "Slides"]).optional().default("FreeForm"),
  parentPageId: z.string().min(1).optional(),
  space: z.enum(["Lab", "Core"]).optional().default("Lab"),
});

export async function action({ request }: Route.ActionArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;

  if (request.method !== "POST") {
    return withCors(request, Response.json({ error: "Method not allowed" }, { status: 405 }));
  }
  const gate = await requireMemberSession(request);
  if (!gate.ok) return withCors(request, gate.response);

  const body = await parseJson(request, BodySchema);
  if (body instanceof Response) return withCors(request, body);

  const created = await createItem({
    kind: body.kind,
    title: body.title,
    folderId: body.parentPageId ?? null,
    drive: body.parentPageId ? null : { workspaceType: body.space, workspaceId: null },
    userId: gate.auth.user.sub,
    request,
  });
  if (!created.ok) return withCors(request, failureResponse(created));
  return withCors(request, Response.json({ id: created.id, title: created.title }));
}
