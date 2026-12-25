import { useMemo, useState } from "react";
import { Form, Link, useFetcher } from "react-router";
import { ExternalLink, Map } from "lucide-react";
import { Button, buttonClasses } from "~/components/ui/Button";
import { Segmented } from "~/components/ui/Segmented";
import { Select } from "~/components/ui/floating";
import { SearchInput } from "~/components/ui/SearchInput";
import { PagerButtons } from "~/components/ui/Pager";
import { useConfirmSubmit } from "~/components/ui/dialog";
import type { OfferingJourney, PairableJourney } from "~/education/lib/journey-link.server";

const ALL_DOMAINS = "";
export const JOURNEYS_PER_PAGE = 4;

const publishedLabel = (iso: string) =>
  `Published ${new Date(iso).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "America/New_York" })}`;

/**
 * The course's self-paced track: the paired journey with its visibility
 * control, or the pairing picker when none is paired yet.
 */
export function CurriculumJourneyPanel({
  journey,
  pairableJourneys,
}: {
  journey: OfferingJourney | null;
  pairableJourneys: PairableJourney[];
}) {
  const visibility = useFetcher();
  const confirmSubmit = useConfirmSubmit();

  return (
    <section>
      <h2 className="text-lg font-semibold">Journey</h2>
      <p className="mt-1 max-w-xl text-sm text-muted-foreground">
        The self-paced curriculum learners follow between sessions. It shows on the course hub with each student's
        progress.
      </p>

      {journey ? (
        <div className="mt-4 overflow-hidden rounded-os-card bg-card border border-border">
          <div className="flex flex-wrap items-center gap-3 px-4 py-4 sm:px-5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-os-item bg-os-accent-ink/15 text-os-accent-ink">
              <Map className="size-icon-lg" aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <div className="font-semibold text-foreground">{journey.title}</div>
              <div className="text-xs text-muted-foreground">
                {journey.domainName} · {journey.isPublished ? "Published" : "Not published"} · {journey.moduleCount}{" "}
                {journey.moduleCount === 1 ? "module" : "modules"}
              </div>
            </div>
            <Link to={`/journeys/${journey.domainSlug}/${journey.id}`} className={buttonClasses("secondary")}>
              <ExternalLink className="size-icon-sm" aria-hidden />
              Open in Journeys
            </Link>
            <Form
              method="post"
              onSubmit={confirmSubmit({
                title: `Unpair ${journey.title}?`,
                description: "The journey keeps existing on its own. It leaves the course hub and this checklist.",
                confirmLabel: "Unpair",
              })}
            >
              <input type="hidden" name="intent" value="unpair-journey" />
              <Button type="submit" variant="ghost">
                Unpair
              </Button>
            </Form>
          </div>
          <div className="flex flex-col gap-2.5 border-t border-border px-4 py-4 sm:px-5">
            <span className="text-xs font-semibold text-muted-foreground">Who can see it</span>
            <div className="max-w-sm">
              <Segmented
                ariaLabel="Journey visibility"
                activation="manual"
                fullWidth
                value={journey.publicized ? "listed" : "course"}
                onChange={(v) =>
                  visibility.submit(
                    { intent: "set-journey-publicized", publicized: v === "listed" ? "1" : "0" },
                    { method: "post" },
                  )
                }
                options={[
                  { value: "course", label: "This course only" },
                  { value: "listed", label: "Also in Journeys" },
                ]}
              />
            </div>
            <span className="text-xs text-os-muted">
              {journey.publicized
                ? `Anyone can take it under ${journey.domainName} in Journeys too.`
                : "Only enrolled learners, instructors and the journey's editors can open it."}
            </span>
          </div>
        </div>
      ) : pairableJourneys.length > 0 ? (
        <JourneyPairPicker journeys={pairableJourneys} />
      ) : (
        <p className="mt-4 rounded-os-card border border-dashed border-os-container-hi p-4 text-sm italic text-muted-foreground">
          No journeys you can pair yet. Create one in Journeys, or duplicate one to make your own copy.
        </p>
      )}
    </section>
  );
}

function JourneyPairPicker({ journeys }: { journeys: PairableJourney[] }) {
  const [domain, setDomain] = useState(ALL_DOMAINS);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);

  const domainOptions = useMemo(
    () => [
      { value: ALL_DOMAINS, label: "All domains" },
      ...[...new Set(journeys.map((j) => j.domainName))].sort((a, b) => a.localeCompare(b)).map((name) => ({ value: name, label: name })),
    ],
    [journeys],
  );

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return journeys.filter(
      (j) =>
        (domain === ALL_DOMAINS || j.domainName === domain) &&
        (!q || j.title.toLowerCase().includes(q) || j.domainName.toLowerCase().includes(q)),
    );
  }, [journeys, domain, query]);

  const pageCount = Math.max(1, Math.ceil(shown.length / JOURNEYS_PER_PAGE));
  const current = Math.min(page, pageCount);
  const pageRows = shown.slice((current - 1) * JOURNEYS_PER_PAGE, current * JOURNEYS_PER_PAGE);
  const count = `${shown.length} ${shown.length === 1 ? "journey" : "journeys"}`;

  return (
    <div className="mt-4 flex flex-col gap-3 rounded-os-card bg-card p-4 sm:p-5 border border-border">
      <div className="flex flex-wrap gap-2">
        <SearchInput
          containerClassName="min-w-56 flex-1"
          aria-label="Search journeys"
          placeholder="Search journeys by name or domain"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setPage(1);
          }}
        />
        <div className="w-44 shrink-0">
          <Select
            value={domain}
            onChange={(next) => {
              setDomain(next);
              setPage(1);
            }}
            ariaLabel="Domain"
            options={domainOptions}
          />
        </div>
      </div>

      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {domain === ALL_DOMAINS ? count : `${count} in ${domain}`}
      </p>

      {pageRows.length === 0 ? (
        <p className="py-4 text-center text-sm text-muted-foreground">No journeys match.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {pageRows.map((j) => (
            <li key={j.id} className="flex items-center gap-3 rounded-os-item border border-border px-3 py-3 sm:px-4">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-os-item bg-os-accent-ink/15 text-os-accent-ink">
                <Map className="size-icon" aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate font-semibold text-foreground">{j.title}</div>
                <div className="text-xs text-muted-foreground">
                  {j.domainName} · {j.moduleCount} {j.moduleCount === 1 ? "module" : "modules"} ·{" "}
                  {j.publishedAt ? publishedLabel(j.publishedAt) : "Draft"}
                </div>
              </div>
              <Form method="post">
                <input type="hidden" name="intent" value="pair-journey" />
                <input type="hidden" name="journeyId" value={j.id} />
                <Button type="submit" variant="secondary" aria-label={`Pair ${j.title}`}>
                  Pair
                </Button>
              </Form>
            </li>
          ))}
        </ul>
      )}

      <PagerButtons page={current} pageCount={pageCount} onPage={setPage} label="Journey pages" />
    </div>
  );
}
