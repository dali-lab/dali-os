import { forbidden, requireAuth } from "~/lib/auth";
import { getUserRoles } from "~/lib/roles";

export async function requireSetupAccess(request: Request): Promise<{ userId: string } | Response> {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;
  const roles = await getUserRoles(auth.user.sub, request);
  if (!roles.isCore) return forbidden(request);
  return { userId: auth.user.sub };
}
