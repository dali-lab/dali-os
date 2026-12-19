import type { Route } from "./+types/portal.education.$offeringId.journey";
import { JourneyMapView } from "~/journeys/components/JourneyMapView";
import { journeyTitle } from "~/journeys/lib/journey";
import { portalJourneyPath } from "~/journeys/lib/paths";
import { loadPortalJourney, portalProgressAction } from "~/education/lib/portal-journey.server";
import { PORTAL_SURFACE, surfaceTitle } from "~/education/lib/offering-surface";

export const meta: Route.MetaFunction = ({ data }) => [
  { title: surfaceTitle(PORTAL_SURFACE, data ? journeyTitle(data.journey) : "Journey") },
];

export const loader = ({ request, params }: Route.LoaderArgs) => loadPortalJourney(request, params.offeringId);

export const action = ({ request, params }: Route.ActionArgs) => portalProgressAction(request, params.offeringId);

export default function PortalJourneyMap({ loaderData }: Route.ComponentProps) {
  const { offering } = loaderData;
  return (
    <div className="os-glass-scope flex w-full flex-col px-4 py-8 sm:px-6">
      <JourneyMapView
        data={loaderData}
        links={{
          base: portalJourneyPath(offering.id),
          back: { to: `${PORTAL_SURFACE.base}/${offering.id}/hub`, label: offering.title },
          edit: null,
        }}
      />
    </div>
  );
}
