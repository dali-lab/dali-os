import { PageTitle } from "~/components/PageTitle";
import { Link } from "react-router";
import type { NavCluster } from "~/lib/cluster-nav";
import { useOsChrome } from "~/components/os-chrome";
import { cn } from "~/lib/cn";
import { useFeatureFlags } from "~/components/FeatureFlags";

// Shared cluster-hub body: a screen-reader heading + a card per section. Used by the Admin
// and Core cluster landing routes, which are otherwise identical. The cards
// carry their destination's name and nothing else — a hub is a set of doors,
// and a sentence under each one restates the label it sits below.
export function ClusterHub({ cluster }: { cluster: NavCluster | undefined }) {
  const { card, cardPad, heading, headingIcon } = useOsChrome();
  const flags = useFeatureFlags();
  if (!cluster) return null;
  return (
    <div className={cn("flex flex-col", "gap-6")}>
      <PageTitle hidden>{cluster.label}</PageTitle>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {cluster.sections
          .filter((s) => !s.flag || flags[s.flag])
          .map((s) => (
          <Link
            key={s.key}
            to={s.to}
            className={cn(
              card,
              cardPad,
              "transition-colors hover:bg-os-card-hover",
            )}
          >
            <div className="flex items-center gap-2">
              <s.icon className={cn("shrink-0", headingIcon)} aria-hidden />
              <h2 className={heading}>{s.label}</h2>
            </div>
          </Link>
          ))}
      </div>
    </div>
  );
}
