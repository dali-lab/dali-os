import { getUserRoles } from "~/lib/roles";
import { isFeatureEnabled } from "~/lib/feature-flags.server";

export async function termFormsEnabled(request: Request | undefined, userId: string): Promise<boolean> {
  const roles = await getUserRoles(userId, request);
  return isFeatureEnabled("core-term-forms", userId, roles, request);
}

/** The old board address with the same query, for viewers the flag doesn't reach. */
export function withQuery(path: string, request: Request): string {
  const qs = new URL(request.url).searchParams.toString();
  return qs ? `${path}?${qs}` : path;
}
