import { isFeatureEnabled } from "~/lib/feature-flags.server";
import { getUserRoles } from "~/lib/roles";

export async function simpleFilingEnabled(userId: string, request?: Request): Promise<boolean> {
  return isFeatureEnabled("meeting-notes-simple-filing", userId, await getUserRoles(userId, request), request);
}
