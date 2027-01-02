import { resolvePhotoUrl } from "~/lib/photo";
import type { Route } from "./+types/api.mentorship.pairs";
import { prisma } from "~/lib/db.server";
import { isLabMemberSession, requireAuth } from "~/lib/auth";
import { isCore } from "~/lib/roles";
import { withCors, handlePreflight } from "~/lib/cors";
import {
  deleteMentorshipPairs,
  reassignMentorshipPair,
  upsertMentorshipPair,
} from "../lib/pairs.server";
import { canViewMentorship, mentorNoteWhere, mentorshipPairWhere } from "../lib/visibility";
import { buildGrid, type MentorGridResult } from "../lib/mentor-grid.server";
import { loadTermForms } from "../lib/term-forms.server";
import type { TermForms } from "../lib/term-forms";

export type ProjectGridResponse = { grid: MentorGridResult; termForms: TermForms | null };

// GET    /api/mentorship/pairs — list pairs. Every lab mentor (and Core/Admin)
//        sees all pairs lab-wide.
//        Filters: projectId, termId, mentorUserId, menteeUserId.
//        `view=grid` with a projectId and termId returns the weekly notes grid
//        instead, with check-in forms for Core only.
// POST   /api/mentorship/pairs — assign a mentee's mentor. Core only.
//        Body: { menteeUserId, mentorUserId, projectId, termId, domainId }.
//        One mentor per mentee per (project, term, domain): if the mentee is
//        already paired in that domain the existing row is reassigned (and any
//        stray extra rows collapsed) rather than a second mentor added.
// PATCH  /api/mentorship/pairs — reassign a pair's mentor. Core only.
//        Body: { id, mentorUserId }. Marks the pair manual so it survives a
//        staffing re-finalize.
// DELETE /api/mentorship/pairs?id=...&id=... — delete by id. Core only.
//        Supports one or more id query params for batch removal.
//
// Manual writes (create / reassign) set `manual: true`; derivePairings only
// clears manual:false rows, so hand-edits persist across re-finalize.

type CreateBody = {
  menteeUserId: string;
  mentorUserId: string;
  projectId: string;
  termId: string;
  domainId: string;
};

function isCreateBody(x: unknown): x is CreateBody {
  if (!x || typeof x !== "object") return false;
  const o = x as Record<string, unknown>;
  return (
    typeof o.menteeUserId === "string" &&
    typeof o.mentorUserId === "string" &&
    typeof o.projectId === "string" &&
    typeof o.termId === "string" &&
    typeof o.domainId === "string"
  );
}

type PatchBody = { id: string; mentorUserId: string };

function isPatchBody(x: unknown): x is PatchBody {
  if (!x || typeof x !== "object") return false;
  const o = x as Record<string, unknown>;
  return typeof o.id === "string" && typeof o.mentorUserId === "string";
}

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return withCors(request, auth.response);
  if (!(await canViewMentorship(auth.user.sub))) {
    return withCors(request, Response.json({ error: "Forbidden" }, { status: 403 }));
  }
  const url = new URL(request.url);
  const filters: Record<string, unknown> = {};
  const projectId = url.searchParams.get("projectId");
  const termId = url.searchParams.get("termId");
  const mentorUserId = url.searchParams.get("mentorUserId");
  const menteeUserId = url.searchParams.get("menteeUserId");
  if (projectId) filters.projectId = projectId;
  if (termId) filters.termId = termId;
  if (mentorUserId) filters.mentorUserId = mentorUserId;
  if (menteeUserId) filters.menteeUserId = menteeUserId;

  const scope = await mentorshipPairWhere(auth.user.sub);

  if (url.searchParams.get("view") === "grid") {
    const fail = (error: string, status: number) => withCors(request, Response.json({ error }, { status }));
    if (!(await isLabMemberSession(auth, request))) return fail("Forbidden", 403);
    if (!projectId || !termId) return fail("projectId and termId are required", 400);
    const term = await prisma.term.findUnique({
      where: { id: termId },
      select: { id: true, startDate: true, endDate: true },
    });
    if (!term) return fail("Term not found", 404);
    const viewerId = auth.user.sub;
    const [core, noteScope] = await Promise.all([isCore(viewerId), mentorNoteWhere(viewerId)]);
    const grid = await buildGrid({ term, viewerId, pairScope: scope, noteScope, filters: { projectId } });
    const people = new Set(grid.mentors.flatMap((g) => [g.mentor.id, ...g.rows.map((r) => r.menteeId)]));
    const termForms = core ? await loadTermForms(term, [...people]) : null;
    return withCors(request, Response.json({ grid, termForms } satisfies ProjectGridResponse));
  }

  const pairs = await prisma.mentorshipPair.findMany({
    where: { AND: [scope, filters] },
    take: 500,
    select: {
      id: true,
      projectId: true,
      termId: true,
      domainId: true,
      manual: true,
      mentor: { select: { id: true, firstName: true, lastName: true, photoUrl: true } },
      mentee: { select: { id: true, firstName: true, lastName: true } },
    },
  });

  const projectIds = [...new Set(pairs.map((p) => p.projectId))];
  const termIds = [...new Set(pairs.map((p) => p.termId))];
  const domainIds = [...new Set(pairs.map((p) => p.domainId))];
  const [projects, terms, domains] = await Promise.all([
    prisma.project.findMany({
      where: { id: { in: projectIds } },
      select: { id: true, name: true },
    }),
    prisma.term.findMany({
      where: { id: { in: termIds } },
      select: { id: true, code: true },
    }),
    prisma.domain.findMany({
      where: { id: { in: domainIds } },
      select: { id: true, code: true, displayName: true },
    }),
  ]);
  const projectMap = new Map(projects.map((p) => [p.id, p]));
  const termMap = new Map(terms.map((t) => [t.id, t]));
  const domainMap = new Map(domains.map((d) => [d.id, d]));

  return withCors(
    request,
    Response.json({
      pairs: await Promise.all(pairs.map(async (p) => ({
        id: p.id,
        manual: p.manual,
        mentor: { ...p.mentor, photoUrl: await resolvePhotoUrl(p.mentor.photoUrl) },
        mentee: p.mentee,
        project: projectMap.get(p.projectId) ?? { id: p.projectId, name: "Unknown" },
        term: termMap.get(p.termId) ?? { id: p.termId, code: "?" },
        domain: domainMap.get(p.domainId) ?? { id: p.domainId, code: "?", displayName: "Unknown" },
      }))),
    }),
  );
}

export async function action({ request }: Route.ActionArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;

  const auth = await requireAuth(request);
  if (!auth.ok) return withCors(request, auth.response);
  const actorId = auth.user.sub;
  if (!(await isCore(actorId))) {
    return withCors(request, Response.json({ error: "Forbidden" }, { status: 403 }));
  }

  if (request.method === "DELETE") {
    const url = new URL(request.url);
    const ids = url.searchParams.getAll("id").filter(Boolean);
    if (ids.length === 0) {
      return withCors(request, Response.json({ error: "No ids provided" }, { status: 400 }));
    }
    const result = await deleteMentorshipPairs({ ids, actorId, request });
    return withCors(request, Response.json({ deleted: result.deleted }));
  }

  if (request.method === "PATCH") {
    let patch: unknown;
    try {
      patch = await request.json();
    } catch {
      return withCors(request, Response.json({ error: "Invalid JSON" }, { status: 400 }));
    }
    if (!isPatchBody(patch)) {
      return withCors(request, Response.json({ error: "Invalid body" }, { status: 400 }));
    }
    const result = await reassignMentorshipPair({
      id: patch.id,
      mentorUserId: patch.mentorUserId,
      actorId,
      request,
    });
    if (!result) {
      return withCors(request, Response.json({ error: "Not found" }, { status: 404 }));
    }
    return withCors(request, Response.json(result));
  }

  if (request.method !== "POST") {
    return withCors(request, Response.json({ error: "Method not allowed" }, { status: 405 }));
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return withCors(request, Response.json({ error: "Invalid JSON" }, { status: 400 }));
  }
  if (!isCreateBody(body)) {
    return withCors(request, Response.json({ error: "Invalid body" }, { status: 400 }));
  }

  const result = await upsertMentorshipPair({
    menteeUserId: body.menteeUserId,
    mentorUserId: body.mentorUserId,
    projectId: body.projectId,
    termId: body.termId,
    domainId: body.domainId,
    actorId,
    request,
  });
  return withCors(request, Response.json(result));
}
