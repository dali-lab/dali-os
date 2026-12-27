import type { Route } from "./+types/api.pages.$id.duplicate";
import { requireAuth } from "~/lib/auth";
import { withCors, handlePreflight } from "~/lib/cors";
import { isHttpError } from "~/lib/http-error";
import { duplicatePage } from "~/drive/lib/page-copy.server";

// POST /api/pages/:id/duplicate
//
// Copies the Page row (title + " (copy)") and byte-copies the CollabDocument
// state to the new page's room. Returns { id, inMyDrive }.

export async function action({ request, params }: Route.ActionArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;

  if (request.method !== "POST") {
    return withCors(request, Response.json({ error: "Method not allowed" }, { status: 405 }));
  }
  const auth = await requireAuth(request);
  if (!auth.ok) {
    return withCors(request, Response.json({ error: "Unauthorized" }, { status: 401 }));
  }

  try {
    const result = await duplicatePage({
      sourcePageId: params.id!,
      createdById: auth.user.sub,
      request,
    });
    return withCors(request, Response.json(result));
  } catch (err) {
    if (isHttpError(err)) return withCors(request, Response.json({ error: err.message }, { status: err.status }));
    console.error("Couldn't duplicate a page", err);
    return withCors(request, Response.json({ error: "Couldn't duplicate" }, { status: 500 }));
  }
}
