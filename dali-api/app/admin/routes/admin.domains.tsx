import { redirect } from "react-router";
import type { Route } from "./+types/admin.domains";
import { adminHandle } from "~/admin/adminNav";
import { requireAuth, forbidden } from "~/lib/auth";
import { isAdmin, isCore, currentTerm } from "~/lib/roles";
import { createDomain, deleteDomain } from "~/admin/lib/domains.server";
import { addDomainLead, removeDomainLead } from "~/admin/lib/domain-leads.server";
import { canGrantRoles, isRoleGrantTarget, ROLE_GRANT_TARGET_ERROR } from "~/admin/lib/role-grants.server";
import { parseLevel } from "~/admin/lib/eligibility";
import {
  NOT_A_LEVELED_DOMAIN,
  applyEligibilityWithNotify,
  isLeveledDomain,
  removeEligibility,
} from "~/admin/lib/eligibility.server";

export const handle = adminHandle("domains");

export const meta: Route.MetaFunction = () => [{ title: "Domains · Admin · DALI OS" }];

// The page itself is Core › Roles & domains (/core/access). This route keeps
// the domain and eligibility action that page forwards to.
export function loader({ request }: Route.LoaderArgs) {
  return redirect(`/core/access${new URL(request.url).search}`);
}

export async function action({ request }: Route.ActionArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;
  if (!(await isCore(auth.user.sub)))
    return forbidden(request);

  const formData = await request.formData();
  const intent = formData.get("intent") as string;

  const adminOnly = intent === "create-domain" || intent === "delete-domain";
  if (adminOnly && !(await isAdmin(auth.user.sub)))
    return forbidden(request);
  const leadChange = intent === "add-domain-lead" || intent === "remove-domain-lead";
  if (leadChange && !(await canGrantRoles(auth.user.sub)))
    return forbidden(request);

  if (intent === "create-domain") {
    const name = String(formData.get("name") ?? "").trim();
    if (!name) return Response.json({ error: "Name is required" }, { status: 400 });
    await createDomain({ name, actorId: auth.user.sub, request });
    return null;
  }

  if (intent === "delete-domain") {
    const domainId = String(formData.get("domainId") ?? "");
    if (!domainId) return Response.json({ error: "domainId is required" }, { status: 400 });

    const result = await deleteDomain({ domainId, actorId: auth.user.sub, request });

    if (result.kind === "not-found") {
      return Response.json({ error: "Domain not found" }, { status: 404 });
    }
    if (result.kind === "in-use") {
      return Response.json(
        { error: `Cannot delete: domain is in use by ${result.blocking.join(", ")}.` },
        { status: 409 },
      );
    }
    return null;
  }

  if (intent === "add-domain-lead") {
    const userId = formData.get("userId") as string;
    const domainId = formData.get("domainId") as string;
    if (!(await isRoleGrantTarget(userId))) {
      return Response.json({ error: ROLE_GRANT_TARGET_ERROR }, { status: 400 });
    }
    const term = await currentTerm();
    if (!term) {
      return Response.json(
        { error: "No current Term — run npm run db:seed:v0-reference" },
        { status: 500 },
      );
    }
    await addDomainLead({ userId, domainId, termId: term.id, actorId: auth.user.sub, request });
    return null;
  }

  if (intent === "remove-domain-lead") {
    const assignmentId = formData.get("assignmentId") as string;
    await removeDomainLead({ assignmentId, actorId: auth.user.sub, request });
    return null;
  }

  if (intent === "add-eligibility" || intent === "set-eligibility-level") {
    const userId = String(formData.get("userId") ?? "");
    const domainId = String(formData.get("domainId") ?? "");
    const level = parseLevel(formData.get("level"));
    if (!userId || !domainId || !level) {
      return Response.json({ error: "userId, domainId, and level are required" }, { status: 400 });
    }
    if (!(await isLeveledDomain(domainId))) {
      return Response.json({ error: NOT_A_LEVELED_DOMAIN }, { status: 400 });
    }
    await applyEligibilityWithNotify({ userId, domainId, level, actorId: auth.user.sub, request });
    return null;
  }

  if (intent === "remove-eligibility") {
    const id = String(formData.get("eligibilityId") ?? "");
    if (!id) return Response.json({ error: "eligibilityId is required" }, { status: 400 });
    await removeEligibility({ id, actorId: auth.user.sub, request });
    return null;
  }

  return null;
}
