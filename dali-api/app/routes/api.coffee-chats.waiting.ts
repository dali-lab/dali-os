import type { Route } from "./+types/api.coffee-chats.waiting";
import { isImpersonating, requireAuth } from "~/lib/auth";
import { getUserRoles } from "~/lib/roles";
import { loadWaitingRequests, popupSessionKey } from "~/members/lib/coffee-chat.server";

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;
  const sessionKey = popupSessionKey(auth.sessionId);
  const roles = await getUserRoles(auth.user.sub, request);
  if (!roles.hasAlumniView || isImpersonating(auth)) return { sessionKey, requests: [] };
  return { sessionKey, requests: await loadWaitingRequests(auth.user.sub) };
}
