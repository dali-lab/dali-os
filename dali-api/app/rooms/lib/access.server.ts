import { requireAuth, forbidden, type AuthUser, isLabMemberSession } from "~/lib/auth";
import { withCors } from "~/lib/cors";
import { getUserRoles } from "~/lib/roles";

/** Session gate for the member-facing room routes: any signed-in lab member who is not an alum. */
export async function requireRoomBookingUser(
  request: Request,
): Promise<{ ok: true; user: AuthUser } | { ok: false; response: Response }> {
  const auth = await requireAuth(request);
  if (!auth.ok) return { ok: false, response: withCors(request, auth.response) };
  if (!(await isLabMemberSession(auth, request))) return { ok: false, response: forbidden(request) };
  if ((await getUserRoles(auth.user.sub, request)).hasAlumniView) return { ok: false, response: forbidden(request) };
  return { ok: true, user: auth.user };
}

export async function canUseRooms(userId: string): Promise<boolean> {
  const roles = await getUserRoles(userId);
  return roles.isLabMember && !roles.hasAlumniView;
}
