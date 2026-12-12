import { useMemo, useState } from "react";
import { Form, Link, useFetcher } from "react-router";
import { ExternalLink, Map } from "lucide-react";
import { Button, buttonClasses } from "~/components/ui/Button";
import { Segmented } from "~/components/ui/Segmented";
import { Combobox, Select } from "~/components/ui/floating";
import { useConfirmSubmit } from "~/components/ui/dialog";
import type { OfferingJourney } from "~/education/lib/journey-link.server";

type PairableJourney = { id: string; title: string; domainName: string };

const ALL_DOMAINS = "";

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
      <h2 className="font-heading text-lg font-semibold">Journey</h2>
      <p className="mt-1 max-w-xl text-sm text-os-grey">
        The self-paced curriculum learners follow between sessions. It shows on the course hub with each student's
        progress.
      </p>

      {journey ? (
        <div className="mt-4 overflow-hidden rounded-os-card bg-os-card">
          <div className="flex flex-wrap items-center gap-3 px-4 py-4 sm:px-5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-os-item bg-os-accent/15 text-os-accent">
              <Map className="h-5 w-5" aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <div className="font-semibold text-foreground">{journey.title}</div>
              <div className="text-xs text-os-grey">
                {journey.domainName} · {journey.isPublished ? "Published" : "Not published"} · {journey.moduleCount}{" "}
                {journey.moduleCount === 1 ? "module" : "modules"}
              </div>
            </div>
            <Link to={`/journeys/${journey.domainSlug}/${journey.id}`} className={buttonClasses("secondary", "sm")}>
              <ExternalLink className="h-3.5 w-3.5" aria-hidden />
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
              <Button type="submit" variant="ghost" size="sm">
                Unpair
              </Button>
            </Form>
          </div>
          <div className="flex flex-col gap-2.5 border-t border-os-container px-4 py-4 sm:px-5">
            <span className="text-xs font-semibold text-os-grey">Who can see it</span>
            <div className="max-w-sm">
              <Segmented
                ariaLabel="Journey visibility"
                fullWidth
                size="sm"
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
        <p className="mt-4 rounded-os-card border border-dashed border-os-container-hi p-4 text-sm italic text-os-grey">
          No unpaired journeys yet. Create one in Journeys first.
        </p>
      )}
    </section>
  );
}

function JourneyPairPicker({ journeys }: { journeys: PairableJourney[] }) {
  const [domain, setDomain] = useState(ALL_DOMAINS);
  const [journeyId, setJourneyId] = useState("");

  const domainOptions = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const j of journeys) counts[j.domainName] = (counts[j.domainName] ?? 0) + 1;
    return [
      { value: ALL_DOMAINS, label: "All domains", description: `${journeys.length}` },
      ...Object.keys(counts)
        .sort((a, b) => a.localeCompare(b))
        .map((name) => ({ value: name, label: name, description: `${counts[name]}` })),
    ];
  }, [journeys]);

  const journeyOptions = useMemo(
    () =>
      journeys
        .filter((j) => domain === ALL_DOMAINS || j.domainName === domain)
        .sort((a, b) => a.title.localeCompare(b.title))
        .map((j) => ({ value: j.id, label: j.title, description: j.domainName })),
    [journeys, domain],
  );

  const chooseDomain = (next: string) => {
    setDomain(next);
    if (next !== ALL_DOMAINS && journeys.find((j) => j.id === journeyId)?.domainName !== next) setJourneyId("");
  };

  return (
    <Form method="post" className="mt-4 flex flex-wrap items-center gap-2 rounded-os-card border border-dashed border-os-container-hi p-4">
      <input type="hidden" name="intent" value="pair-journey" />
      <input type="hidden" name="journeyId" value={journeyId} />
      <Map className="h-4 w-4 shrink-0 text-os-accent" aria-hidden />
      <div className="w-44 shrink-0">
        <Select value={domain} onChange={chooseDomain} ariaLabel="Domain" options={domainOptions} />
      </div>
      <div className="min-w-64 flex-1">
        <Combobox
          value={journeyId}
          onChange={setJourneyId}
          options={journeyOptions}
          ariaLabel="Journey to pair"
          placeholder="Search journeys"
          emptyLabel="No journeys match"
        />
      </div>
      <Button type="submit" variant="secondary" size="sm" disabled={!journeyId}>
        Pair journey
      </Button>
    </Form>
  );
}
