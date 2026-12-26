import { Pill } from "~/components/ui/Pill";
import { RECOMMENDATION_TONES, recommendationLabel } from "~/hiring/lib/labels";

/** What a reviewer or interviewer recommends, in its color. */
export function RecommendationPill({ value }: { value: string }) {
  return <Pill tone={RECOMMENDATION_TONES[value]}>{recommendationLabel(value)}</Pill>;
}
