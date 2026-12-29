import type { Route } from "./+types/api.drive.home";
import { requireLabMemberSession } from "~/lib/auth";
import { loadHome } from "~/drive/lib/home-data.server";

export async function loader({ request }: Route.LoaderArgs) {
  const gate = await requireLabMemberSession(request);
  if (!gate.ok) return gate.response;
  return Response.json(await loadHome(gate.auth.user.sub, request), { headers: { "Cache-Control": "private, no-store" } });
}
