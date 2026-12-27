import type { Route } from "./+types/journeys.decks";
import { requireJourneyViewer } from "~/journeys/lib/journeys.server";
import { searchDecks } from "~/journeys/lib/journey-decks.server";

export async function loader({ request }: Route.LoaderArgs) {
  const viewer = await requireJourneyViewer(request);
  const q = new URL(request.url).searchParams.get("q") ?? "";
  return Response.json({ decks: await searchDecks(viewer.id, q, request) });
}
