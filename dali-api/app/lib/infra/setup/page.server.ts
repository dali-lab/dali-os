import { isFeatureEnabled } from "~/lib/feature-flags.server";
import { getUserRoles } from "~/lib/roles";
import { getRunView } from "./run.server";
import type { SetupRunView } from "./types";

export type PageSetup = { run: SetupRunView | null };

export async function loadPageSetup(projectId: string, userId: string, request: Request): Promise<PageSetup | null> {
  const roles = await getUserRoles(userId, request);
  if (!roles.isCore) return null;
  if (!(await isFeatureEnabled("infra-setup", userId, roles, request))) return null;
  return { run: await getRunView({ projectId }) };
}
