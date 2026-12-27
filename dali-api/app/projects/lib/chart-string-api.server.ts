import { requireAuth } from "~/lib/auth";
import { getUserRoles } from "~/lib/roles";

/** Core only. Returns the user id, or the response to send. */
export async function requireLedgerCore(request: Request): Promise<{ userId: string } | Response> {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;
  const roles = await getUserRoles(auth.user.sub, request);
  if (!roles.isCore) return Response.json({ error: "Forbidden" }, { status: 403 });
  return { userId: auth.user.sub };
}
