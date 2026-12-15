import type { Route } from "./+types/api.ems.sources.$kind.$id";
import { requireEmsSource } from "~/ems/access.server";

export async function loader({ request, params }: Route.LoaderArgs) {
  const gate = await requireEmsSource(request, params.kind);
  if (!gate.ok) return gate.response;

  const bookable = await gate.source.get(params.id!);
  if (!bookable) return Response.json({ error: "Not found" }, { status: 404 });
  return Response.json(bookable);
}
