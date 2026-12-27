import type { Route } from "./+types/journeys.$domain.$journeyId.history";
import { listRevisions, requireJourneyViewer } from "~/journeys/lib/journeys.server";

export async function loader({ request, params }: Route.LoaderArgs) {
  const viewer = await requireJourneyViewer(request);
  const result = await listRevisions(viewer, params.journeyId);
  if (!result.ok) return Response.json({ error: result.error }, { status: result.status });
  return Response.json({ revisions: result.revisions });
}
