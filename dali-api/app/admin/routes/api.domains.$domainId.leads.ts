import type { Route } from "./+types/api.domains.$domainId.leads";
import { z } from "zod";
import { prisma } from "~/lib/db.server";
import { requireAuth, forbidden } from "~/lib/auth";
import { isAdmin, currentTerm } from "~/lib/roles";
import { withCors, handlePreflight } from "~/lib/cors";
import { canGrantRoles, isRoleGrantTarget, ROLE_GRANT_TARGET_ERROR } from "~/admin/lib/role-grants.server";
import { parseJson } from "~/lib/validate";
import { addDomainLead, removeDomainLead } from "~/admin/lib/domain-leads.server";
import { DOMAIN_LEAD_INCLUDE } from "~/admin/lib/domain-lead-shape";

const AddLeadSchema = z.object({
  userId: z.string().min(1).max(100),
});

const RemoveLeadSchema = z.object({
  assignmentId: z.string().min(1).max(100),
});

export async function loader({ request, params }: Route.LoaderArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;

  const auth = await requireAuth(request);
  if (!auth.ok) return withCors(request, auth.response);
  if (!(await isAdmin(auth.user.sub))) return forbidden(request);

  const leads = await prisma.domainLeadAssignment.findMany({
    where: { domainId: params.domainId },
    include: DOMAIN_LEAD_INCLUDE,
  });

  return withCors(request, Response.json(leads));
}

export async function action({ request, params }: Route.ActionArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;

  const auth = await requireAuth(request);
  if (!auth.ok) return withCors(request, auth.response);
  if (!(await canGrantRoles(auth.user.sub))) return forbidden(request);

  if (request.method === "POST") {
    const postBody = await parseJson(request, AddLeadSchema);
    if (postBody instanceof Response) return withCors(request, postBody);
    const { userId } = postBody;
    if (!(await isRoleGrantTarget(userId))) {
      return withCors(request, Response.json({ error: ROLE_GRANT_TARGET_ERROR }, { status: 400 }));
    }

    const term = await currentTerm();
    if (!term) {
      return withCors(
        request,
        Response.json(
          { error: "No current Term — run npm run db:seed:v0-reference" },
          { status: 500 },
        ),
      );
    }

    const assignment = await addDomainLead({
      userId,
      domainId: params.domainId!,
      termId: term.id,
      actorId: auth.user.sub,
      request,
    });
    return withCors(request, Response.json(assignment, { status: 201 }));
  }

  if (request.method === "DELETE") {
    const delBody = await parseJson(request, RemoveLeadSchema);
    if (delBody instanceof Response) return withCors(request, delBody);
    const { assignmentId } = delBody;
    await removeDomainLead({ assignmentId, actorId: auth.user.sub, request });
    return withCors(request, Response.json({ ok: true }));
  }

  return withCors(request, Response.json({ error: "Method not allowed" }, { status: 405 }));
}
