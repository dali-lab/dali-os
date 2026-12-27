import type { Route } from "./+types/api.projects.$id.epics";
import { prisma } from "~/lib/db.server";
import { requireProjectEditAccess } from "~/lib/auth";
import { withCors, handlePreflight } from "~/lib/cors";
import { createEpic } from "../lib/epics.server";
import { ownerIfOnTeam } from "../lib/project-team.server";
import { defaultEpicSpan, loadBoardSprintContext } from "../lib/task-sprint.server";

type Body = {
  title: string;
  description?: string | null;
  startsAt?: string | null;
  endsAt?: string | null;
};

function isBody(x: unknown): x is Body {
  if (!x || typeof x !== "object") return false;
  const o = x as Record<string, unknown>;
  if (typeof o.title !== "string") return false;
  if (o.description != null && typeof o.description !== "string") return false;
  if (o.startsAt != null && typeof o.startsAt !== "string") return false;
  if (o.endsAt != null && typeof o.endsAt !== "string") return false;
  return true;
}

// Parse an optional ISO date field. Returns undefined when absent/null,
// a Date when valid, or the string "invalid" when present but unparseable.
function parseOptionalDate(v: string | null | undefined): Date | undefined | "invalid" {
  if (v == null) return undefined;
  const d = new Date(v);
  return Number.isFinite(d.getTime()) ? d : "invalid";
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
  if (!isBody(body)) {
    return withCors(request, Response.json({ error: "Invalid body" }, { status: 400 }));
  }

  const title = body.title.trim();
  if (!title) {
    return withCors(request, Response.json({ error: "Title is required" }, { status: 400 }));
  }

  const startsAt = parseOptionalDate(body.startsAt);
  const endsAt = parseOptionalDate(body.endsAt);
  if (startsAt === "invalid" || endsAt === "invalid") {
    return withCors(request, Response.json({ error: "Invalid dates" }, { status: 400 }));
  }
  if (startsAt && endsAt && endsAt <= startsAt) {
    return withCors(
      request,
      Response.json({ error: "End date must be after start date" }, { status: 400 }),
    );
  }

  const project = await prisma.project.findUnique({
    where: { id: params.id },
    select: { id: true },
  });
  if (!project) {
    return withCors(request, Response.json({ error: "Project not found" }, { status: 404 }));
  }

  const explicitDates = "startsAt" in body || "endsAt" in body;
  const ctx = explicitDates ? null : await loadBoardSprintContext(params.id);
  const span = ctx ? defaultEpicSpan(ctx) : null;
  const ownerId = await ownerIfOnTeam(params.id, gate.auth.user.sub, { request });

  const epic = await createEpic({
    projectId: params.id,
    fields: {
      title,
      description: body.description?.trim() || null,
      startsAt: startsAt ?? span?.startsAt ?? null,
      endsAt: endsAt ?? span?.endsAt ?? null,
      ownerId,
    },
    actorId: gate.auth.user.sub,
    request,
  });

  return withCors(request, Response.json({ id: epic.id }));
}
