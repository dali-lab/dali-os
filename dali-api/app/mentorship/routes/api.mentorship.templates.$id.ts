import type { Route } from "./+types/api.mentorship.templates.$id";
import { prisma } from "~/lib/db.server";
import { requireAuth } from "~/lib/auth";
import { isCore } from "~/lib/roles";
import { withCors, handlePreflight } from "~/lib/cors";
import { ensureBlocks } from "~/collab/legacy/pm-to-blocknote";
import { canViewMentorship } from "../lib/visibility";
import { deleteMentorNoteTemplate, updateMentorNoteTemplate } from "../lib/templates.server";

// GET    /api/mentorship/templates/:id  — read (any lab mentor / Core).
//                                        contentJson is normalized to block JSON.
// PATCH  /api/mentorship/templates/:id  — update name/isDefault. Core only.
//                                        Setting isDefault=true clears the flag on
//                                        any other template in the same call. The
//                                        body is a collaborative document
//                                        (Hocuspocus sync-back owns contentJson).
// DELETE /api/mentorship/templates/:id  — delete. Core only.

type PatchBody = {
  name?: string;
  isDefault?: boolean;
};

function isPatchBody(x: unknown): x is PatchBody {
  if (!x || typeof x !== "object") return false;
  const o = x as Record<string, unknown>;
  if (o.name !== undefined && typeof o.name !== "string") return false;
  if (o.isDefault !== undefined && typeof o.isDefault !== "boolean") return false;
  return true;
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return withCors(request, auth.response);
  if (!(await canViewMentorship(auth.user.sub))) {
    return withCors(request, Response.json({ error: "Forbidden" }, { status: 403 }));
  }
  const tpl = await prisma.mentorNoteTemplate.findUnique({
    where: { id: params.id! },
    select: {
      id: true,
      name: true,
      contentJson: true,
      isDefault: true,
      updatedAt: true,
      lastUpdatedBy: true,
    },
  });
  if (!tpl) {
    return withCors(request, Response.json({ error: "Not found" }, { status: 404 }));
  }
  return withCors(
    request,
    Response.json({ ...tpl, contentJson: ensureBlocks(tpl.contentJson) }),
  );
}

export async function action({ request, params }: Route.ActionArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;

  const auth = await requireAuth(request);
  if (!auth.ok) return withCors(request, auth.response);
  if (request.method !== "PATCH" && request.method !== "DELETE") {
    return withCors(request, Response.json({ error: "Method not allowed" }, { status: 405 }));
  }
  if (!(await isCore(auth.user.sub))) {
    return withCors(request, Response.json({ error: "Forbidden" }, { status: 403 }));
  }
  const tpl = await prisma.mentorNoteTemplate.findUnique({
    where: { id: params.id! },
    select: { id: true },
  });
  if (!tpl) {
    return withCors(request, Response.json({ error: "Not found" }, { status: 404 }));
  }

  if (request.method === "DELETE") {
    await deleteMentorNoteTemplate({ id: tpl.id, actorId: auth.user.sub, request });
    return withCors(request, Response.json({ ok: true }));
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return withCors(request, Response.json({ error: "Invalid JSON" }, { status: 400 }));
  }
  if (!isPatchBody(body)) {
    return withCors(request, Response.json({ error: "Invalid body" }, { status: 400 }));
  }

  let name: string | undefined;
  if (body.name !== undefined) {
    name = body.name.trim();
    if (!name) {
      return withCors(request, Response.json({ error: "Name is required" }, { status: 400 }));
    }
  }

  await updateMentorNoteTemplate({
    id: tpl.id,
    name,
    isDefault: body.isDefault,
    actorId: auth.user.sub,
    request,
  });
  return withCors(request, Response.json({ ok: true }));
}
