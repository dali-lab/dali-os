import { withCors } from "~/lib/cors";
import { elevatedRolesWithheld } from "~/lib/elevated-roles.server";
import { getUserRoles, isCoreCycle, isCycleAdmin, isLeadOfDomain } from "~/lib/roles";

/**
 * Who may run a cycle's roster, deliberations and decisions: the cycle admin
 * (Admin, or Core on a cycle that is not a Lab members cycle), or, when
 * `domainId` is given, a current lead of that domain on a cycle that is not a
 * Lab members cycle. Without `domainId` only the cycle admin passes.
 */
export async function canManageCycle(userId: string, cycleId: string, domainId?: string | null): Promise<boolean> {
  if (elevatedRolesWithheld()) return false;
  if (await isCycleAdmin(userId, cycleId)) return true;
  if (!domainId || (await isCoreCycle(cycleId))) return false;
  return isLeadOfDomain(userId, domainId);
}

export async function requireCycleAccess(
  request: Request,
  userId: string,
  cycleId: string,
  domainId?: string | null,
): Promise<Response | null> {
  if (await canManageCycle(userId, cycleId, domainId)) return null;
  return withCors(request, Response.json({ error: "Forbidden" }, { status: 403 }));
}

/** Reads every domain of a cycle. Anyone else with cycle access reads only the domains they review. */
export async function seesAllCycleDomains(userId: string, cycleId: string, request?: Request): Promise<boolean> {
  if (elevatedRolesWithheld()) return false;
  const roles = await getUserRoles(userId, request);
  if (roles.isAdmin) return true;
  if (await isCoreCycle(cycleId)) return false;
  return roles.isCore || roles.isDomainLead;
}
