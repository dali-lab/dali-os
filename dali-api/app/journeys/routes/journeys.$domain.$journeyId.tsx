import { journeyTrail } from "~/journeys/lib/journey-trail";
import { redirect } from "react-router";
import type { Route } from "./+types/journeys.$domain.$journeyId";
import { findDomain, loadLearnerJourney, requireJourneyViewer, toDomain } from "~/journeys/lib/journeys.server";
import { progressAction } from "~/journeys/lib/progress-action.server";
import { journeyTitle } from "~/journeys/lib/journey";
import { domainPath, editPath, journeyPath, JOURNEYS_HOME, previewPath } from "~/journeys/lib/paths";
import { JourneyMapView } from "~/journeys/components/JourneyMapView";

export const meta: Route.MetaFunction = ({ data }) => [
  { title: `${data ? journeyTitle(data.journey) : "Journey"} · DALI OS` },
];

export const handle = { breadcrumbTrail: (data: unknown) => journeyTrail(data as Parameters<typeof journeyTrail>[0]) };

export async function loader({ request, params }: Route.LoaderArgs) {
  const viewer = await requireJourneyViewer(request);
  const domain = await findDomain(params.domain);
  if (!domain) throw redirect(JOURNEYS_HOME);
  const slug = toDomain(domain).slug;
  const found = await loadLearnerJourney(viewer, domain.id, params.journeyId);
  if (!found) throw redirect(domainPath(slug));
  return { domain: toDomain(domain), ...found };
}

export async function action({ request, params }: Route.ActionArgs) {
  const viewer = await requireJourneyViewer(request);
  return progressAction(request, viewer, params.journeyId);
}

export default function JourneyMap({ loaderData }: Route.ComponentProps) {
  const { domain, journey, preview } = loaderData;
  return (
    <JourneyMapView
      data={loaderData}
      links={{
        base: preview ? previewPath(domain.slug, journey.id) : journeyPath(domain.slug, journey.id),
        back: { to: domainPath(domain.slug), label: `${domain.name} journeys` },
        edit: editPath(domain.slug, journey.id),
      }}
    />
  );
}
