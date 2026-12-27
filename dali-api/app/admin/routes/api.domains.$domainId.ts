import type { Route } from "./+types/api.domains.$domainId";
import { requireAuth, forbidden } from "~/lib/auth";
import { isAdmin } from "~/lib/roles";
import { withCors, handlePreflight } from "~/lib/cors";
import { deleteDomain } from "~/admin/lib/domains.server";

export async function action({ request, params }: Route.ActionArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;

  const auth = await requireAuth(request);
  if (!auth.ok) return withCors(request, auth.response);
  if (!(await isAdmin(auth.user.sub)))
    return forbidden(request);

  if (request.method !== "DELETE") {
    return withCors(request, Response.json({ error: "Method not allowed" }, { status: 405 }));
  }

  const domainId = params.domainId!;

  const result = await deleteDomain({ domainId, actorId: auth.user.sub, request });

  if (result.kind === "not-found") {
    return withCors(request, Response.json({ error: "Domain not found" }, { status: 404 }));
  }
  if (result.kind === "in-use") {
    return withCors(
          request,
          Response.json(
            { error: `Cannot delete: domain is in use by ${result.blocking.join(", ")}.` },
            { status: 409 },
          ),
        );
  }
  return withCors(request, Response.json({ ok: true }));
}
