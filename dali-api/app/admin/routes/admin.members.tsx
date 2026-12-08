import { redirect } from "react-router";
import type { Route } from "./+types/admin.members";
import { adminHandle } from "~/admin/adminNav";
import { prisma } from "~/lib/db.server";
import { requireAuth, forbidden } from "~/lib/auth";
import { isAdmin, isCore, currentTerm } from "~/lib/roles";
import { coreCycleTermIds } from "~/lib/core-cycle.server";
import {
  grantCoreTitle,
  revokeCoreTitle,
  setAdminAccess,
  setStaffAccess,
} from "~/admin/lib/member-roles.server";
import { addDomainLead, removeDomainLead } from "~/admin/lib/domain-leads.server";
import { notifyAdminsOfPromotion } from "~/lib/promotion-notify.server";

export const meta: Route.MetaFunction = () => [{ title: "Roles & Permissions · Admin · DALI OS" }];

export const handle = adminHandle("members");

// Role state lives in AdminMembership / CoreAssignment / DomainLeadAssignment.
// Any Core member or Admin may assign Core titles and domain leads; granting
// Admin or Staff is admin-only (enforced inside the action).

// The page itself is Core › Roles & domains (/core/access). This route keeps
// the role-change action that page forwards to.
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

  if (intent === "set-admin") {
    if (!(await isAdmin(auth.user.sub)))
      return forbidden(request);
    const userId = formData.get("userId") as string;
    const value = formData.get("value") === "true";
    await setAdminAccess({ userId, value, actorId: auth.user.sub, request });
    return null;
  }

  // Staff implies Admin: marking Staff also grants Admin; un-marking keeps Admin.
  if (intent === "set-staff") {
    if (!(await isAdmin(auth.user.sub)))
      return forbidden(request);
    const userId = formData.get("userId") as string;
    const value = formData.get("value") === "true";
    await setStaffAccess({ userId, value, actorId: auth.user.sub, request });
    return null;
  }

  // Free-text Core title for the current Core cycle. A member can hold
  // multiple titles in the same term (schema-side: no unique on
  // (userId, termId, leadTitle)). App-level guard: ignore exact-title
  // duplicates rather than 409.
  //
  // The Core "cycle" runs Spring → following Winter (4 terms). We materialize
  // one CoreAssignment row per term in the cycle so every reader (payroll,
  // search, isCore) can query by termId and get the same answer without
  // re-deriving cycle math. See lib/core-cycle.ts.
  if (intent === "add-core-title") {
    const userId = formData.get("userId") as string;
    const rawTitle = String(formData.get("leadTitle") ?? "").trim();
    const leadTitle = rawTitle === "" ? null : rawTitle.slice(0, 80);
    const term = await currentTerm();
    if (!term) {
      return Response.json(
        { error: "No current Term — run npm run db:seed:v0-reference" },
        { status: 500 },
      );
    }
    const cycleTermIds = await coreCycleTermIds(term.id);
    const { coveredTermIds } = await grantCoreTitle({
      userId,
      leadTitle,
      termIds: cycleTermIds,
      actorId: auth.user.sub,
      request,
    });
    // A new Core title for the current term is a pay-affecting promotion — tell
    // admins (issue #1001). Skip when they already held this title this term.
    if (!coveredTermIds.includes(term.id)) {
      void notifyAdminsOfPromotion({
        userId,
        actorId: auth.user.sub,
        summary: leadTitle ? `joined Core as ${leadTitle}` : "joined Core",
      }).catch((err) => console.error("promotion notify (core) failed", err));
    }
    return null;
  }

  // Remove this Core title for the entire cycle the assignment belongs to —
  // not just the single term the row was indexed by. (Multiple CoreAssignment
  // rows fan out across the cycle on add; clearing all of them keeps the
  // data consistent across surfaces.)
  if (intent === "remove-core-title") {
    const assignmentId = formData.get("assignmentId") as string;
    const target = await prisma.coreAssignment.findUnique({
      where: { id: assignmentId },
      select: { userId: true, termId: true, leadTitle: true },
    });
    if (!target) return null;
    const cycleTermIds = await coreCycleTermIds(target.termId);
    await revokeCoreTitle({
      userId: target.userId,
      leadTitle: target.leadTitle,
      termIds: cycleTermIds,
      actorId: auth.user.sub,
      request,
    });
    return null;
  }

  if (intent === "add-domain-lead") {
    const userId = formData.get("userId") as string;
    const domainId = formData.get("domainId") as string;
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

  return null;
}
