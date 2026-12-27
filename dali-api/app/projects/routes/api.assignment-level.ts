import type { Route } from "./+types/api.assignment-level";
import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { isCore } from "~/lib/roles";
import { withCors, handlePreflight } from "~/lib/cors";
import { changeProjectAssignmentLevels } from "../lib/project-assignments.server";
import { isDemotion, levelChangeBlock } from "../lib/level-rules";
import type { Level } from "~/lib/level";

type Body = { level: "P1" | "P2" | "P3" };

function isBody(x: unknown): x is Body {
  if (!x || typeof x !== "object") return false;
  const o = x as Record<string, unknown>;
  return o.level === "P1" || o.level === "P2" || o.level === "P3";
}

export async function action({ request, params }: Route.ActionArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;

  const auth = await requireAuth(request);
  if (!auth.ok) return withCors(request, auth.response);

  if (request.method !== "POST") {
    return withCors(request, Response.json({ error: "Method not allowed" }, { status: 405 }));
  }

  if (!(await isCore(auth.user.sub))) {
    return withCors(request, Response.json({ error: "Forbidden" }, { status: 403 }));
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return withCors(request, Response.json({ error: "Invalid JSON" }, { status: 400 }));
  }
  if (!isBody(body)) {
    return withCors(request, Response.json({ error: "Invalid body" }, { status: 400 }));
  }

  const assignment = await prisma.projectAssignment.findUnique({
    where: { id: params.id },
    select: {
      id: true,
      userId: true,
      projectId: true,
      termId: true,
      domainId: true,
      level: true,
      domain: { select: { displayName: true } },
    },
  });
  if (!assignment) {
    return withCors(request, Response.json({ error: "Assignment not found" }, { status: 404 }));
  }

  if (assignment.level === body.level) {
    return withCors(request, Response.json({ ok: true, unchanged: true }));
  }

  const eligibility = await prisma.domainEligibility.findUnique({
    where: {
      userId_domainId: { userId: assignment.userId, domainId: assignment.domainId },
    },
    select: { level: true },
  });
  const fromLevel = assignment.level as Level;
  const menteeCount = isDemotion(fromLevel, body.level)
    ? await prisma.mentorshipPair.count({
        where: {
          mentorUserId: assignment.userId,
          projectId: assignment.projectId,
          termId: assignment.termId,
          domainId: assignment.domainId,
        },
      })
    : 0;
  const block = levelChangeBlock({
    from: fromLevel,
    to: body.level,
    ceiling: eligibility?.level as Level | undefined,
    activeMenteeCount: menteeCount,
  });
  if (block === "ceiling") {
    return withCors(
      request,
      Response.json(
        {
          error: `Member is not eligible for ${body.level} in ${assignment.domain.displayName}. Promote them in the eligibility editor first.`,
        },
        { status: 400 },
      ),
    );
  }
  if (block === "mentees") {
    return withCors(
      request,
      Response.json(
        {
          error: `Cannot demote: member is mentoring ${menteeCount} mentee${menteeCount === 1 ? "" : "s"} in ${assignment.domain.displayName}. Reassign mentees first.`,
        },
        { status: 409 },
      ),
    );
  }

  await changeProjectAssignmentLevels({ id: assignment.id }, body.level, {
    actorId: auth.user.sub,
    request,
  });

  return withCors(request, Response.json({ ok: true, level: body.level }));
}
