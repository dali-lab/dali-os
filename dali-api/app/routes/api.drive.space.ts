import type { Route } from "./+types/api.drive.space";
import { requireLabMemberSession } from "~/lib/auth";
import { getUserRoles } from "~/lib/roles";
import { loadSpaceFacts } from "~/drive/lib/space-data.server";

export async function loader({ request }: Route.LoaderArgs) {
  const gate = await requireLabMemberSession(request);
  if (!gate.ok) return gate.response;
  const params = new URL(request.url).searchParams;
  const kind = params.get("kind");
  if (kind !== "project" && kind !== "course" && kind !== "core") return Response.json({ error: "Unknown space" }, { status: 400 });
  if (kind === "core" && !(await getUserRoles(gate.auth.user.sub, request)).isCore) {
    return Response.json({ error: "Space not found" }, { status: 404 });
  }
  const facts = await loadSpaceFacts(kind, params.get("id"));
  if (!facts) return Response.json({ error: "Space not found" }, { status: 404 });
  return Response.json(facts);
}
