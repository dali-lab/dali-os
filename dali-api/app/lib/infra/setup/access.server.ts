import { forbidden, requireAuth } from "~/lib/auth";
import { isFeatureEnabled } from "~/lib/feature-flags.server";
import { getUserRoles } from "~/lib/roles";

export async function requireSetupAccess(
  request: Request,
  need: "view" | "change" = "view",
): Promise<{ userId: string } | Response> {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;
  const roles = await getUserRoles(auth.user.sub, request);
  if (!(need === "change" ? roles.isAdmin : roles.isCore)) return forbidden(request);
  if (!(await isFeatureEnabled("infra-dashboard", auth.user.sub, roles, request))) return forbidden(request);
  return { userId: auth.user.sub };
}
