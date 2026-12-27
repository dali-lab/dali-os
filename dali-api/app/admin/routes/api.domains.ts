import type { Route } from "./+types/api.domains";
import { z } from "zod";
import { prisma } from "~/lib/db.server";
import { DOMAIN_LEAD_USER_SELECT } from "~/admin/lib/domain-lead-shape";
import { requireAuth, forbidden } from "~/lib/auth";
import { isCore, isDomainLead, isAdmin } from "~/lib/roles";
import { withCors, handlePreflight } from "~/lib/cors";
import { parseJson } from "~/lib/validate";
import { createDomain } from "~/admin/lib/domains.server";

const CreateDomainSchema = z.object({
  name: z.string().trim().min(1).max(100),
});

export async function loader({ request }: Route.LoaderArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;

  const auth = await requireAuth(request);
  if (!auth.ok) return withCors(request, auth.response);

  const [hl, dl, admin] = await Promise.all([
    isCore(auth.user.sub),
    isDomainLead(auth.user.sub),
    isAdmin(auth.user.sub),
  ]);
  if (!hl && !dl && !admin)
    return forbidden(request);

  const domains = await prisma.domain.findMany({
    orderBy: { displayName: "asc" },
    include: {
      domainLeadAssignments: {
        include: { user: { select: DOMAIN_LEAD_USER_SELECT } },
      },
      _count: {
        select: {
          applicationCycles: true,
          domainLeadAssignments: true,
          cycleReviewers: true,
          cycleInterviewers: true,
          delibsSessions: true,
        },
      },
    },
  });

  return withCors(request, Response.json(domains));
}

export async function action({ request }: Route.ActionArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;

  const auth = await requireAuth(request);
  if (!auth.ok) return withCors(request, auth.response);
  if (!(await isAdmin(auth.user.sub))) return forbidden(request);

  if (request.method !== "POST") {
    return withCors(request, Response.json({ error: "Method not allowed" }, { status: 405 }));
  }

  const body = await parseJson(request, CreateDomainSchema);
  if (body instanceof Response) return withCors(request, body);
  const { name } = body;

  const domain = await createDomain({ name, actorId: auth.user.sub, request });
  return withCors(request, Response.json(domain, { status: 201 }));
}
