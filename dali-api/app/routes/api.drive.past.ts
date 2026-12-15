import type { Route } from "./+types/api.drive.past";
import { requireLabMemberSession } from "~/lib/auth";
import { getUserRoles } from "~/lib/roles";
import { loadPastSpaces } from "~/drive/lib/space-data.server";

export async function loader({ request }: Route.LoaderArgs) {
  const gate = await requireLabMemberSession(request);
  if (!gate.ok) return gate.response;
  const userId = gate.auth.user.sub;
  const roles = await getUserRoles(userId, request);
  return Response.json({ spaces: await loadPastSpaces({ userId, isCore: roles.isCore }) });
}
