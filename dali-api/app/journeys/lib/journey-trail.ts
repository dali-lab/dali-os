import type { Crumb } from "~/components/Breadcrumbs";
import { journeyTitle } from "~/journeys/lib/journey";
import { domainPath, journeyPath } from "~/journeys/lib/paths";
import { LISTS } from "~/lib/page-trails";

type JourneyPlace = {
  domain?: { slug: string; name: string };
  journey?: { id: string; title: string };
};

/** Journeys, the domain, the journey, then whatever page of it is open. */
export function journeyTrail({ domain, journey }: JourneyPlace, leaf?: string): Crumb[] {
  return [
    LISTS.journeys,
    ...(domain ? [{ label: domain.name, to: domainPath(domain.slug) }] : []),
    ...(domain && journey ? [{ label: journeyTitle(journey), to: journeyPath(domain.slug, journey.id) }] : []),
    ...(leaf ? [{ label: leaf }] : []),
  ];
}
