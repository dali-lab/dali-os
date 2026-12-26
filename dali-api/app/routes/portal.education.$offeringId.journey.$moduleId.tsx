import { portalCourseTrail } from "~/lib/page-trails";
import type { Route } from "./+types/portal.education.$offeringId.journey.$moduleId";
import { JourneyModuleView } from "~/journeys/components/JourneyModuleView";
import { journeyTitle, moduleTitle } from "~/journeys/lib/journey";
import { portalJourneyPath } from "~/journeys/lib/paths";
import { loadPortalJourneyModule, portalProgressAction } from "~/education/lib/portal-journey.server";
import { PORTAL_SURFACE, surfaceTitle } from "~/education/lib/offering-surface";
import { labSafeClientAction } from "~/journeys/lib/lab-save-client";

export const meta: Route.MetaFunction = ({ data }) => [
  { title: surfaceTitle(PORTAL_SURFACE, data ? moduleTitle(data.module) : "Module") },
];

export const handle = {
  fitViewport: true,
  breadcrumbTrail: (data: unknown) => {
    const d = data as { offering?: { id: string; title: string }; journey: { title: string }; module: { title: string } };
    return portalCourseTrail(d.offering, { label: journeyTitle(d.journey), to: d.offering && portalJourneyPath(d.offering.id) }, { label: moduleTitle(d.module) });
  },
};

export const loader = ({ request, params }: Route.LoaderArgs) =>
  loadPortalJourneyModule(request, params.offeringId, params.moduleId);

export const action = ({ request, params }: Route.ActionArgs) => portalProgressAction(request, params.offeringId);

export async function clientAction(args: Route.ClientActionArgs) {
  return labSafeClientAction(args);
}

export default function PortalJourneyModule({ loaderData }: Route.ComponentProps) {
  return (
    <div className="flex min-h-0 w-full flex-1 flex-col px-4 py-6 sm:px-6">
      <JourneyModuleView data={loaderData} links={{ base: portalJourneyPath(loaderData.offering.id), edit: null }} />
    </div>
  );
}
