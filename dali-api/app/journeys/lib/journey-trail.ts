import type { Crumb } from "~/components/Breadcrumbs";
import { journeyTitle } from "~/journeys/lib/journey";
import { domainPath, journeyPath } from "~/journeys/lib/paths";
import { LISTS } from "~/lib/page-trails";

type JourneyPlace = {
  domain?: { slug: string };
  journey?: { id: string; title: string };
};

/** Journeys (back to the domain it came from), the journey, then whatever page of it is open. */
export function journeyTrail({ domain, journey }: JourneyPlace, leaf?: string): Crumb[] {
  return [
    { ...LISTS.journeys, ...(domain ? { to: domainPath(domain.slug) } : {}) },
    ...(domain && journey ? [{ label: journeyTitle(journey), to: journeyPath(domain.slug, journey.id) }] : []),
    ...(leaf ? [{ label: leaf }] : []),
  ];
}
