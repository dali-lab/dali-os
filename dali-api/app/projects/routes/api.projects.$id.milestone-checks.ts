import type { Route } from "./+types/api.projects.$id.milestone-checks";
import { requireProjectEditAccess } from "~/lib/auth";
import { withCors, handlePreflight } from "~/lib/cors";
import { MilestoneError, setChecklistCheck } from "~/core/lib/milestones.server";

type Body = { itemId: string; done: boolean };

function isBody(x: unknown): x is Body {
  if (!x || typeof x !== "object") return false;
  const o = x as Record<string, unknown>;
  return typeof o.itemId === "string" && o.itemId.length > 0 && typeof o.done === "boolean";
}

export async function action({ request, params }: Route.ActionArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;
  if (request.method !== "POST") {
    return withCors(request, Response.json({ error: "Method not allowed" }, { status: 405 }));
  }
  const gate = await requireProjectEditAccess(request, params.id!);
  if (!gate.ok) return gate.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return withCors(request, Response.json({ error: "Invalid JSON" }, { status: 400 }));
  }
  if (!isBody(body)) return withCors(request, Response.json({ error: "Invalid body" }, { status: 400 }));

  try {
    await setChecklistCheck({ itemId: body.itemId, projectId: params.id!, done: body.done });
  } catch (err) {
    if (err instanceof MilestoneError) {
      return withCors(request, Response.json({ error: err.message }, { status: err.status }));
    }
    throw err;
  }
  return withCors(request, Response.json({ ok: true }));
}
