import { LISTS } from "~/lib/page-trails";
import { PageTitle } from "~/components/PageTitle";
import { redirect } from "react-router";
import type { Route } from "./+types/journeys";
import { NoJourneysState } from "~/journeys/components/JourneyEmptyStates";
import { loadJourneyTabs, requireJourneyViewer, toDomain } from "~/journeys/lib/journeys.server";
import { domainPath } from "~/journeys/lib/paths";

export const meta: Route.MetaFunction = () => [{ title: "Journeys · DALI OS" }];

export const handle = { breadcrumbTrail: [LISTS.journeys] };

export async function loader({ request }: Route.LoaderArgs) {
  const viewer = await requireJourneyViewer(request);
  const { defaultDomain } = await loadJourneyTabs(viewer);
  if (defaultDomain) throw redirect(domainPath(toDomain(defaultDomain).slug));
  return null;
}

export default function JourneysIndex() {
  return (
    <div className="flex flex-col gap-6">
      <PageTitle hidden>Journeys</PageTitle>
      <NoJourneysState />
    </div>
  );
}
