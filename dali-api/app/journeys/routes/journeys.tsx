import { redirect } from "react-router";
import type { Route } from "./+types/journeys";
import { useOsChrome } from "~/components/os-chrome";
import { NoJourneysState } from "~/journeys/components/JourneyEmptyStates";
import { loadJourneyTabs, requireJourneyViewer, toDomain } from "~/journeys/lib/journeys.server";
import { domainPath } from "~/journeys/lib/paths";

export const meta: Route.MetaFunction = () => [{ title: "Journeys · DALI OS" }];

export const handle = { hideBreadcrumbs: true };

export async function loader({ request }: Route.LoaderArgs) {
  const viewer = await requireJourneyViewer(request);
  const { defaultDomain } = await loadJourneyTabs(viewer);
  if (defaultDomain) throw redirect(domainPath(toDomain(defaultDomain).slug));
  return null;
}

export default function JourneysIndex() {
  const { pageTitle } = useOsChrome();
  return (
    <div className="flex flex-col gap-6">
      <h1 className={pageTitle}>Journeys</h1>
      <NoJourneysState />
    </div>
  );
}
