import { isFeatureEnabled } from "~/lib/feature-flags.server";
import type { UserRoles } from "~/lib/roles";

export async function canEnterPixelLab(userId: string, roles: UserRoles, request?: Request): Promise<boolean> {
  if (!roles.isLabMember) return false;
  return roles.hasAlumniView || isFeatureEnabled("pixel-lab-members", userId, roles, request);
}
