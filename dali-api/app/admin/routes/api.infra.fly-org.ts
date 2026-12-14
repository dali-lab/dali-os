import type { Route } from "./+types/api.infra.fly-org";
import { z } from "zod";
import { requireAuth, forbidden } from "~/lib/auth";
import { getUserRoles } from "~/lib/roles";
import { isFeatureEnabled } from "~/lib/feature-flags.server";
import { parseJson } from "~/lib/validate";
import { logAuditEvent } from "~/lib/audit";
import { prisma } from "~/lib/db.server";
import { refreshProjectInfra } from "~/jobs/infra-snapshot.server";
import { infraCryptoConfigured } from "~/lib/infra/crypto.server";
import { saveFlyOrgToken, verifyFlyOrgToken } from "~/lib/infra/fly-org.server";

const Body = z.object({
  orgSlug: z.string().trim().regex(/^[a-z0-9][a-z0-9-]{0,62}$/),
  token: z.string().trim().min(1),
  projectId: z.string().min(1).optional(),
});

export async function action({ request }: Route.ActionArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;
  const roles = await getUserRoles(auth.user.sub, request);
  if (!roles.isAdmin) return forbidden(request);
  if (!(await isFeatureEnabled("infra-dashboard", auth.user.sub, roles, request))) return forbidden(request);

  const parsed = await parseJson(request, Body);
  if (parsed instanceof Response) return parsed;
  const { orgSlug, token, projectId } = parsed;

  if (!infraCryptoConfigured()) {
    return Response.json({ error: "INFRA_SECRET_KEY is not set, so Fly tokens can't be stored." }, { status: 503 });
  }

  const project = projectId
    ? await prisma.project.findUnique({ where: { id: projectId }, select: { id: true, name: true, flyOrgSlug: true } })
    : null;
  if (projectId && !project) return Response.json({ error: "Unknown project" }, { status: 404 });
  if (project?.flyOrgSlug && project.flyOrgSlug !== orgSlug) {
    return Response.json(
      { error: `${project.name} is already linked to the Fly org ${project.flyOrgSlug}.` },
      { status: 409 },
    );
  }

  const check = await verifyFlyOrgToken(token, orgSlug);
  if (!check.ok) return Response.json({ error: check.error }, { status: check.status });
  const apps = { length: check.apps };

  const { replaced } = await saveFlyOrgToken(orgSlug, token, auth.user.sub);

  let wholeOrg: boolean | null = null;
  if (project && project.flyOrgSlug !== orgSlug) {
    const shared = await prisma.project.count({ where: { flyOrgSlug: orgSlug, id: { not: project.id } } });
    wholeOrg = shared === 0;
    await prisma.project.update({ where: { id: project.id }, data: { flyOrgSlug: orgSlug, flyWholeOrg: wholeOrg } });
  }

  await logAuditEvent({
    action: "infra.fly.org.link",
    userId: auth.user.sub,
    targetId: orgSlug,
    metadata: { projectId: project?.id ?? null, apps: apps.length, wholeOrg, replacedToken: replaced },
    request,
  });

  const inOrg = await prisma.project.findMany({ where: { flyOrgSlug: orgSlug }, select: { id: true } });
  for (const p of inOrg) await refreshProjectInfra(p.id);

  return Response.json({ ok: true, apps: apps.length, wholeOrg });
}
