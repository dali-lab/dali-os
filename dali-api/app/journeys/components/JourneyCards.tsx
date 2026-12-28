import type { ReactNode } from "react";
import { Link } from "react-router";
import { ArrowRight } from "lucide-react";
import { buttonClasses } from "~/components/ui/Button";
import { StatusTag } from "~/components/ui/Pill";
import { ProgressBar } from "~/components/ui/ProgressBar";
import { cn } from "~/lib/cn";
import {
  describeJourney,
  getJourneyProgress,
  journeyTitle,
  nextAvailableModule,
  startModule,
} from "~/journeys/lib/journey";
import type { JourneyCreator } from "~/journeys/lib/journeys.server";
import type { Journey } from "~/journeys/lib/types";

type JourneyMeta = { creator?: JourneyCreator | null };

/** Who made it, then its size and length. */
function JourneyFacts({ journey, creator, className }: { journey: Journey; className?: string } & JourneyMeta) {
  return (
    <p className={cn("min-w-0 truncate", className)}>
      {creator ? `Created by ${creator.name}. ` : ""}
      {describeJourney(journey)}
    </p>
  );
}

export function JourneyProgressBar({ journey, completed, className }: { journey: Journey; completed: ReadonlySet<string>; className?: string }) {
  const { done, total } = getJourneyProgress(journey, completed);
  return <ProgressBar pct={total ? (done / total) * 100 : 0} label={`${journeyTitle(journey)} progress`} className={className} />;
}

const PREVIEW_COUNT = 5;

/** The recommended journey, shown large while the learner hasn't started it. */
export function JourneyFeatureCard({ journey, href, creator, quiet = false }: { journey: Journey; href: string; /** Another card already has the main button. */ quiet?: boolean } & JourneyMeta) {
  const preview = journey.modules.slice(0, PREVIEW_COUNT);
  const first = startModule(journey);
  return (
    <article className="@container border border-border bg-card rounded-os-card p-5 lg:p-8">
      <div className="grid grid-cols-1 gap-8 @2xl:grid-cols-[minmax(0,1fr)_280px] @2xl:gap-12">
        <div className="flex flex-col">
          <p className="text-sm font-medium text-os-accent-ink">Recommended for new members</p>
          <h2 className="mt-1 text-2xl font-semibold">{journeyTitle(journey)}</h2>
          {journey.description && <p className="mt-2 max-w-xl leading-7 text-muted-foreground">{journey.description}</p>}
          <JourneyFacts journey={journey} creator={creator} className="mt-3 text-sm text-os-muted" />
          <div className="mt-auto flex flex-wrap items-center gap-2 pt-8">
            <Link to={first ? `${href}/${first.id}` : href} className={buttonClasses(quiet ? "secondary" : "primary")}>
              Start
              <ArrowRight className="size-icon" aria-hidden />
            </Link>
            <Link to={href} className={buttonClasses("secondary")} aria-label={`Open the ${journeyTitle(journey)} map`}>
              Open map
            </Link>
          </div>
        </div>
        <div className="@2xl:border-l @2xl:border-border @2xl:pl-8">
          <p className="text-xs font-medium text-os-muted">What you'll cover</p>
          <ol className="mt-3 space-y-3">
            {preview.map((m, i) => (
              <li key={m.id} className="flex items-start gap-3 text-sm">
                <span className="w-4 shrink-0 tabular-nums text-os-muted">{i + 1}</span>
                <span className="text-foreground/85">{m.title}</span>
              </li>
            ))}
          </ol>
          {journey.modules.length > PREVIEW_COUNT && (
            <p className="mt-3 pl-7 text-xs text-os-muted">+{journey.modules.length - PREVIEW_COUNT} more</p>
          )}
        </div>
      </div>
    </article>
  );
}

export function JourneyInProgressCard({
  journey,
  href,
  completed,
  creator,
}: {
  journey: Journey;
  href: string;
  completed: ReadonlySet<string>;
} & JourneyMeta) {
  const { done, total } = getJourneyProgress(journey, completed);
  const next = nextAvailableModule(journey, completed);
  return (
    <article className="flex flex-col rounded-os-card border border-border bg-card p-5">
      <div className="flex items-start justify-between gap-3">
        <h3 className="min-w-0 text-base font-semibold">
          <Link to={href} className="transition-colors hover:text-os-accent-ink">
            {journeyTitle(journey)}
          </Link>
        </h3>
        <StatusTag word="In progress" />
      </div>
      {journey.description && <p className="mt-1 line-clamp-2 text-sm leading-6 text-muted-foreground">{journey.description}</p>}
      {creator && <p className="mt-0.5 truncate text-xs text-muted-foreground">Created by {creator.name}</p>}
      <div className="mt-auto pt-4">
        <JourneyProgressBar journey={journey} completed={completed} />
        <p className="mt-2 text-xs text-muted-foreground">
          {done} of {total} modules complete
        </p>
        <div className="mt-4 flex flex-wrap items-end justify-between gap-3">
          <p className="min-w-0 text-sm">
            <span className="block text-xs text-muted-foreground">Up next</span>
            <span className="block truncate font-medium text-foreground">{next?.title ?? "Pick any open module"}</span>
          </p>
          <div className="flex items-center gap-2">
            <Link to={href} className={buttonClasses("secondary")} aria-label={`Open the ${journeyTitle(journey)} map`}>
              Open map
            </Link>
            <Link to={next ? `${href}/${next.id}` : href} className={buttonClasses("primary")}>
              Continue
            </Link>
          </div>
        </div>
      </div>
    </article>
  );
}

const ROW_STATUS = { new: "Not started", completed: "Done", draft: "Draft" } as const;

/** One card holding a row for each journey. */
export function JourneyRows({ children }: { children: ReactNode }) {
  return <ul className="overflow-hidden rounded-os-card border border-border bg-card">{children}</ul>;
}

export function JourneyRow({
  journey,
  href,
  variant,
  creator,
  actions,
}: JourneyMeta & {
  journey: Journey;
  /** The map, or the editor for a draft (a draft has no learner page yet). */
  href: string;
  variant: keyof typeof ROW_STATUS;
  actions?: ReactNode;
}) {
  return (
    <li className="relative flex items-center gap-3 border-b border-border px-5 py-3.5 transition-colors last:border-b-0 hover:bg-os-hover">
      <div className="min-w-0 flex-1">
        <h3 className="text-sm font-semibold">
          <Link to={href} className="after:absolute after:inset-0 after:content-['']">
            {journeyTitle(journey)}
          </Link>
        </h3>
        {journey.description && (
          <p title={journey.description} className="mt-0.5 line-clamp-2 text-sm leading-6 text-muted-foreground">
            {journey.description}
          </p>
        )}
        <JourneyFacts journey={journey} creator={creator} className="mt-0.5 text-xs text-muted-foreground" />
      </div>
      <StatusTag word={ROW_STATUS[variant]} />
      <div className="relative z-10 flex w-8 justify-end">{actions}</div>
    </li>
  );
}
