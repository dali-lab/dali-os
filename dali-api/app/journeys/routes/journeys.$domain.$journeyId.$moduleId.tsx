import { journeyTrail } from "~/journeys/lib/journey-trail";
import { redirect } from "react-router";
import type { Route } from "./+types/journeys.$domain.$journeyId.$moduleId";
import { findDomain, loadLearnerJourney, requireJourneyViewer, toDomain } from "~/journeys/lib/journeys.server";
import { progressAction } from "~/journeys/lib/progress-action.server";
import { loadMyLabSite } from "~/journeys/lib/lab-site.server";
import { loadMySubmission } from "~/journeys/lib/studio.server";
import { getModule, moduleTitle } from "~/journeys/lib/journey";
import { domainPath, editPath, journeyPath, JOURNEYS_HOME, previewPath } from "~/journeys/lib/paths";
import { JourneyModuleView } from "~/journeys/components/JourneyModuleView";
import { labSafeClientAction } from "~/journeys/lib/lab-save-client";

export const meta: Route.MetaFunction = ({ data }) => [
  { title: `${data ? moduleTitle(data.module) : "Module"} · DALI OS` },
];

export const handle = {
  fitViewport: true,
  breadcrumbTrail: (data: unknown) =>
    journeyTrail(data as Parameters<typeof journeyTrail>[0], moduleTitle((data as { module: { title: string } }).module)),
};

export async function loader({ request, params }: Route.LoaderArgs) {
  const viewer = await requireJourneyViewer(request);
  const domain = await findDomain(params.domain);
  if (!domain) throw redirect(JOURNEYS_HOME);
  const slug = toDomain(domain).slug;
  const found = await loadLearnerJourney(viewer, domain.id, params.journeyId);
  if (!found) throw redirect(domainPath(slug));
  const mod = getModule(found.journey, params.moduleId);
  if (!mod) throw redirect(journeyPath(slug, found.journey.id));
  const submission = mod.studio ? await loadMySubmission(viewer, found.journey.id, mod.id) : null;
  const labSite = mod.lab ? await loadMyLabSite(viewer, found.journey.id, mod.id) : null;
  return { domain: toDomain(domain), ...found, module: mod, submission, labSite };
}

export async function action({ request, params }: Route.ActionArgs) {
  const viewer = await requireJourneyViewer(request);
  return progressAction(request, viewer, params.journeyId);
}

export async function clientAction(args: Route.ClientActionArgs) {
  return labSafeClientAction(args);
}

export default function ModuleDetail({ loaderData }: Route.ComponentProps) {
  const { domain, journey, preview } = loaderData;
  return (
    <JourneyModuleView
      data={loaderData}
      links={{
        base: preview ? previewPath(domain.slug, journey.id) : journeyPath(domain.slug, journey.id),
        edit: editPath(domain.slug, journey.id),
      }}
    />
  );
}
