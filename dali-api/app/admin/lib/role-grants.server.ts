import { elevatedRolesWithheld } from "~/lib/elevated-roles.server";
import { isAdmin, isLabMember } from "~/lib/roles";

export const ROLE_GRANT_TARGET_ERROR = "Only a lab member can be given this role.";

export async function canGrantRoles(actorId: string): Promise<boolean> {
  if (elevatedRolesWithheld()) return false;
  return isAdmin(actorId);
}

export async function isRoleGrantTarget(userId: unknown): Promise<boolean> {
  return typeof userId === "string" && userId !== "" && (await isLabMember(userId));
}
