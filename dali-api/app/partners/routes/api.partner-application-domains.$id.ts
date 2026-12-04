import type { Route } from "./+types/api.partner-application-domains.$id";
import { Prisma } from "~/lib/db.server";
import { requireAuth, forbidden } from "~/lib/auth";
import { isCore } from "~/lib/roles";
import { withCors, handlePreflight } from "~/lib/cors";
import { isEmptyBlocks } from "~/lib/blocks";
import { removeApplicationDomain, updateApplicationDomain } from "~/partners/lib/partner-application-scope.server";

// POST   /api/partner-application-domains/:id — update expected scope.
//          Body: { expectedMembers: number, expectedChallenges?: Block[]|null }
//          (BlockNote block array; the column stores block JSON going forward)
// DELETE /api/partner-application-domains/:id — detach the domain from the
//          application (hard delete; the row is pure join+scope data, nothing
//          references it).
//
// Same permission model as partner-application edit (isCore === Admin ||
// Core).

type Body = {
  expectedMembers: number;
  // Optional so the planner can update expectedMembers alone without having
  // to round-trip the whole BlockNote scope doc. Omit to leave untouched.
  expectedChallenges?: unknown;
};

function isBody(x: unknown): x is Body {
  if (!x || typeof x !== "object") return false;
  const r = x as Record<string, unknown>;
  if (
    typeof r.expectedMembers !== "number" ||
    !Number.isFinite(r.expectedMembers) ||
    r.expectedMembers > 2_147_483_647
  ) return false;
  if (
    "expectedChallenges" in r &&
    r.expectedChallenges !== null &&
    !Array.isArray(r.expectedChallenges)
  )
    return false;
  return true;
}

export async function action({ request, params }: Route.ActionArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;

  const auth = await requireAuth(request);
  if (!auth.ok) return withCors(request, auth.response);

  if (request.method !== "POST" && request.method !== "DELETE") {
    return withCors(
      request,
      Response.json({ error: "Method not allowed" }, { status: 405 }),
    );
  }
  if (!(await isCore(auth.user.sub))) {
    return forbidden(request);
  }

  const id = params.id!;

  // P2025 = "record to delete/update does not exist" — let Prisma raise it
  // rather than pre-checking with a separate query.
  function notFound(e: unknown): Response | null {
    if ((e as { code?: string })?.code === "P2025") {
      return withCors(
        request,
        Response.json({ error: "Not found" }, { status: 404 }),
      );
    }
    return null;
  }

  if (request.method === "DELETE") {
    try {
      await removeApplicationDomain({ id, actorId: auth.user.sub, request });
    } catch (e) {
      const res = notFound(e);
      if (res) return res;
      throw e;
    }
    return withCors(request, Response.json({ ok: true }));
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return withCors(
      request,
      Response.json({ error: "Invalid JSON" }, { status: 400 }),
    );
  }
  if (!isBody(body)) {
    return withCors(
      request,
      Response.json({ error: "Invalid body" }, { status: 400 }),
    );
  }

  const expectedMembers = Math.max(0, Math.floor(body.expectedMembers));
  const data: {
    expectedMembers: number;
    expectedChallenges?: Prisma.InputJsonValue | typeof Prisma.JsonNull;
  } = { expectedMembers };
  if ("expectedChallenges" in body) {
    data.expectedChallenges = isEmptyBlocks(body.expectedChallenges)
      ? Prisma.JsonNull
      : (body.expectedChallenges as Prisma.InputJsonValue);
  }

  try {
    await updateApplicationDomain({ id, data, actorId: auth.user.sub, request });
  } catch (e) {
    const res = notFound(e);
    if (res) return res;
    throw e;
  }

  return withCors(request, Response.json({ ok: true }));
}
