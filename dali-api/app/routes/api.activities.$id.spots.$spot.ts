import type { Route } from "./+types/api.activities.$id.spots.$spot";
import { isLabMemberSession, requireAuth } from "~/lib/auth";
import { getUserRoles } from "~/lib/roles";
import { getActivityForMember } from "~/lib/activities.server";
import { isHuntSpotKey } from "~/activities/hunt-spots";
import { resolveSpotCode } from "~/activities/mechanics/scavenger-hunt.server";

export async function loader({ request, params }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return Response.json({ code: null }, { status: 401 });
  if (!(await isLabMemberSession(auth, request))) return Response.json({ code: null }, { status: 403 });
  if (!isHuntSpotKey(params.spot)) return Response.json({ code: null }, { status: 404 });
  const userId = auth.user.sub;
  const found = await getActivityForMember(params.id, userId, await getUserRoles(userId, request));
  if (!found || !found.assigned || !found.active || found.activity.kind !== "scavenger_hunt") {
    return Response.json({ code: null }, { status: 404 });
  }
  return { code: await resolveSpotCode(found.activity, userId, params.spot) };
}
