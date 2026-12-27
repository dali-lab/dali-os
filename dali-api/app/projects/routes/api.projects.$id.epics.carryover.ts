import type { Route } from "./+types/api.projects.$id.epics.carryover";
import { prisma } from "~/lib/db.server";
import { requireProjectEditAccess } from "~/lib/auth";
import { withCors, handlePreflight } from "~/lib/cors";
import { boardPolicy } from "../lib/board-policy";
import { applyCarryover, CarryoverSelectionError, listCarryover } from "../lib/epic-carryover.server";

type Body = { epicIds: string[]; archiveRest: boolean };

function isBody(x: unknown): x is Body {
  if (!x || typeof x !== "object") return false;
  const o = x as Record<string, unknown>;
  return (
    Array.isArray(o.epicIds) &&
    o.epicIds.every((id) => typeof id === "string") &&
    typeof o.archiveRest === "boolean"
  );
}

function json(request: Request, body: unknown, status = 200) {
  return withCors(request, Response.json(body, { status }));
}

async function usesEpics(projectId: string): Promise<boolean> {
  const project = await prisma.project.findUnique({ where: { id: projectId }, select: { kind: true } });
  return !!project && boardPolicy(project.kind).epicManagement;
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;
  const gate = await requireProjectEditAccess(request, params.id!);
  if (!gate.ok) return gate.response;
  if (!(await usesEpics(params.id!))) return json(request, { error: "Project not found" }, 404);
  return json(request, await listCarryover(params.id!));
}

export async function action({ request, params }: Route.ActionArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;
  if (request.method !== "POST") return json(request, { error: "Method not allowed" }, 405);
  const gate = await requireProjectEditAccess(request, params.id!);
  if (!gate.ok) return gate.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json(request, { error: "Invalid JSON" }, 400);
  }
  if (!isBody(body)) return json(request, { error: "Invalid body" }, 400);
  if (!(await usesEpics(params.id!))) return json(request, { error: "Project not found" }, 404);

  try {
    const result = await applyCarryover({
      projectId: params.id!,
      epicIds: body.epicIds,
      archiveRest: body.archiveRest,
      actorId: gate.auth.user.sub,
      request,
    });
    return json(request, { ok: true, ...result });
  } catch (err) {
    if (err instanceof CarryoverSelectionError) return json(request, { error: err.message }, 400);
    throw err;
  }
}
