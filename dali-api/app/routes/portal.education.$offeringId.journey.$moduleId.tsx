import type { Route } from "./+types/portal.education.$offeringId.journey.$moduleId";
import { JourneyModuleView } from "~/journeys/components/JourneyModuleView";
import { moduleTitle } from "~/journeys/lib/journey";
import { portalJourneyPath } from "~/journeys/lib/paths";
import { loadPortalJourneyModule, portalProgressAction } from "~/education/lib/portal-journey.server";
import { PORTAL_SURFACE, surfaceTitle } from "~/education/lib/offering-surface";
import { labSafeClientAction } from "~/journeys/lib/lab-save-client";

export const meta: Route.MetaFunction = ({ data }) => [
  { title: surfaceTitle(PORTAL_SURFACE, data ? moduleTitle(data.module) : "Module") },
];

export const handle = { fitViewport: true };

export const loader = ({ request, params }: Route.LoaderArgs) =>
  loadPortalJourneyModule(request, params.offeringId, params.moduleId);

export const action = ({ request, params }: Route.ActionArgs) => portalProgressAction(request, params.offeringId);

export async function clientAction(args: Route.ClientActionArgs) {
  return labSafeClientAction(args);
}

export default function PortalJourneyModule({ loaderData }: Route.ComponentProps) {
  return (
    <div className="os-glass-scope flex min-h-0 w-full flex-1 flex-col px-4 py-6 sm:px-6">
      <JourneyModuleView data={loaderData} links={{ base: portalJourneyPath(loaderData.offering.id), edit: null }} />
    </div>
  );
}
