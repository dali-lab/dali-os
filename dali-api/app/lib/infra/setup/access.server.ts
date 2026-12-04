import { forbidden, requireAuth } from "~/lib/auth";
import { isFeatureEnabled } from "~/lib/feature-flags.server";
import { getUserRoles } from "~/lib/roles";

/** Core and Admin, with both `infra-dashboard` and `infra-setup` on. */
export async function requireSetupAccess(request: Request): Promise<{ userId: string } | Response> {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;
  const roles = await getUserRoles(auth.user.sub, request);
  if (!roles.isCore) return forbidden(request);
  const [dashboard, setup] = await Promise.all([
    isFeatureEnabled("infra-dashboard", auth.user.sub, roles, request),
    isFeatureEnabled("infra-setup", auth.user.sub, roles, request),
  ]);
  if (!dashboard || !setup) return forbidden(request);
  return { userId: auth.user.sub };
}
