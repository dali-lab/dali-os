import type { Route } from "./+types/api.page-templates";
import { z } from "zod";
import { requireAuth } from "~/lib/auth";
import { withCors, handlePreflight } from "~/lib/cors";
import { isHttpError } from "~/lib/http-error";
import { parseJson } from "~/lib/validate";
import { listPageTemplates } from "~/drive/lib/page-templates.server";
import { duplicatePage } from "~/drive/lib/page-copy.server";
import type { WorkspaceType } from "~/generated/prisma/client";

// GET  /api/page-templates?workspaceType=Lab&workspaceId=<id>
//   List template pages the viewer can access in the given workspace scope.
//   workspaceType=Member lists the viewer's own private templates.
//   Returns { templates: Array<{ id, title, iconEmoji }> }.
//
// POST /api/page-templates
//   Body: { templatePageId, targetWorkspaceType, targetWorkspaceId?,
//           targetParentPageId?, title? }
//   Create a new page by duplicating the template content. Returns { id }.

const PostBodySchema = z.object({
  templatePageId: z.string().min(1),
  targetWorkspaceType: z.enum(["Lab", "Core", "Project", "EducationOffering", "Member"]),
  targetWorkspaceId: z.string().optional(),
  targetParentPageId: z.string().optional(),
  // Optional title override; if omitted the template title is used as-is.
  title: z.string().trim().min(1).max(200).optional(),
});

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) {
    return withCors(request, Response.json({ error: "Unauthorized" }, { status: 401 }));
  }

  const url = new URL(request.url);
  const workspaceType = url.searchParams.get("workspaceType") as WorkspaceType | null;
  const workspaceId = url.searchParams.get("workspaceId") ?? null;

  if (!workspaceType) {
    return withCors(request, Response.json({ error: "workspaceType required" }, { status: 400 }));
  }

  const templates = await listPageTemplates(auth.user.sub, workspaceType, workspaceId);
  return withCors(request, Response.json({ templates }));
}

export async function action({ request }: Route.ActionArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;

  if (request.method !== "POST") {
    return withCors(request, Response.json({ error: "Method not allowed" }, { status: 405 }));
  }
  const auth = await requireAuth(request);
  if (!auth.ok) {
    return withCors(request, Response.json({ error: "Unauthorized" }, { status: 401 }));
  }

  const body = await parseJson(request, PostBodySchema);
  if (body instanceof Response) return withCors(request, body);

  try {
    const result = await duplicatePage({
      sourcePageId: body.templatePageId,
      createdById: auth.user.sub,
      titleOverride: body.title ?? undefined,
      workspaceTypeOverride: body.targetWorkspaceType as WorkspaceType,
      workspaceIdOverride: body.targetWorkspaceId ?? null,
      parentPageIdOverride: body.targetParentPageId ?? null,
      request,
    });
    return withCors(request, Response.json({ id: result.id }));
  } catch (err) {
    if (isHttpError(err)) return withCors(request, Response.json({ error: err.message }, { status: err.status }));
    console.error("[page-templates] create failed:", err);
    return withCors(request, Response.json({ error: "Couldn't create the document" }, { status: 500 }));
  }
}
