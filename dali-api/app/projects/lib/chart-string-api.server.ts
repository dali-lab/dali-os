import { requireAuth } from "~/lib/auth";
import { getUserRoles } from "~/lib/roles";
import { isFeatureEnabled } from "~/lib/feature-flags.server";
import { LEDGER_FLAG } from "~/lib/chart-string-ledger.server";

/** Core only, behind the ledger flag. Returns the user id, or the response to send. */
export async function requireLedgerCore(request: Request): Promise<{ userId: string } | Response> {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;
  const roles = await getUserRoles(auth.user.sub, request);
  if (!roles.isCore) return Response.json({ error: "Forbidden" }, { status: 403 });
  if (!(await isFeatureEnabled(LEDGER_FLAG, auth.user.sub, roles, request))) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }
  return { userId: auth.user.sub };
}
