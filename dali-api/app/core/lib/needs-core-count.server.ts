import { requireAuth } from "~/lib/auth";
import { getUserRoles } from "~/lib/roles";

/** Shared body of the Core badge count routes: 401 signed out, zero for
 *  non-Core, else the number from `count`. */
export async function needsCoreCountResponse(
  request: Request,
  count: () => Promise<number>,
): Promise<Response> {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;
  const roles = await getUserRoles(auth.user.sub, request);
  if (!roles.canViewStaffing) return Response.json({ count: 0 });
  return Response.json({ count: await count() });
}
