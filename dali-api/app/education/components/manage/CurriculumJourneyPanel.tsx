import { useId, useMemo, useState } from "react";
import { Form, Link, useFetcher } from "react-router";
import { Map } from "lucide-react";
import { Modal, ModalHeader } from "~/components/Modal";
import { modalCardClass } from "~/components/os-chrome";
import { SectionHeading } from "~/components/SectionHeading";
import { Button } from "~/components/ui/Button";
import { useConfirmSubmit } from "~/components/ui/dialog";
import { NoResults } from "~/components/ui/empty-state/NoResults";
import { Select } from "~/components/ui/floating";
import { PagerButtons } from "~/components/ui/Pager";
import { SearchInput } from "~/components/ui/SearchInput";
import { ROWS_CLASS, ROW_CLASS } from "~/components/ui/Table";
import { Toggle } from "~/components/ui/Toggle";
import { cn } from "~/lib/cn";
import { quoted } from "~/lib/confirm-copy";
import { useActionErrorToast } from "~/lib/useActionErrorToast";
import type { OfferingJourney, PairableJourney } from "~/education/lib/journey-link.server";

const ALL_DOMAINS = "";
export const JOURNEYS_PER_PAGE = 4;

const publishedLabel = (iso: string) =>
  `published ${new Date(iso).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "America/New_York" })}`;

/** The course's self-paced track, or the list to pick one from. */
export function CurriculumJourneyPanel({
  journey,
  pairableJourneys,
}: {
  journey: OfferingJourney | null;
  pairableJourneys: PairableJourney[];
}) {
  const visibility = useFetcher<{ error?: string }>();
  const confirmSubmit = useConfirmSubmit();
  const [changing, setChanging] = useState(false);
  const titleId = useId();
  const listed = visibility.formData ? visibility.formData.get("publicized") === "1" : (journey?.publicized ?? false);
  const others = pairableJourneys.filter((j) => j.id !== journey?.id);
  useActionErrorToast(visibility.state === "idle" ? visibility.data : undefined, { fallback: "Couldn't change that. Please try again." });

  return (
    <section className="flex flex-col gap-3">
      <SectionHeading title="Journey" />
      {journey ? (
        <div className="rounded-os-card border border-border bg-card">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-4">
            <Map className="size-icon shrink-0 text-os-accent-ink" aria-hidden />
            <div className="min-w-0 flex-1 basis-52">
              <Link to={`/journeys/${journey.domainSlug}/${journey.id}`} className="font-medium text-foreground hover:underline">
                {journey.title}
              </Link>
              <p className="text-xs text-muted-foreground">
                {journey.moduleCount} {journey.moduleCount === 1 ? "module" : "modules"}
                {journey.isPublished ? "" : ", still a draft"}. Students work through it between sessions. Their progress shows in Sessions, under
                Attendance.
              </p>
            </div>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabledReason={others.length === 0 && "There's no other journey you can edit."}
                onClick={() => setChanging(true)}
              >
                Change
              </Button>
              <Form
                method="post"
                onSubmit={confirmSubmit({
                  title: `Remove ${quoted(journey.title, "this journey")} from the course?`,
                  description: "The journey stays in Journeys. Students stop seeing it here.",
                  confirmLabel: "Remove",
                })}
              >
                <input type="hidden" name="intent" value="unpair-journey" />
                <Button type="submit" variant="secondary" size="sm">
                  Remove
                </Button>
              </Form>
            </div>
          </div>
          <div className="border-t border-border px-5 py-3">
            <Toggle
              tone="os"
              checked={listed}
              onChange={(e) =>
                visibility.submit({ intent: "set-journey-publicized", publicized: e.target.checked ? "1" : "0" }, { method: "post" })
              }
              label={`Also list it in Journeys, under ${journey.domainName}`}
            />
          </div>
        </div>
      ) : pairableJourneys.length > 0 ? (
        <div className="rounded-os-card border border-border bg-card p-5">
          <JourneyPicker journeys={pairableJourneys} />
        </div>
      ) : (
        <p className="rounded-os-card border border-border bg-card px-5 py-4 text-sm text-muted-foreground">
          No journey you can edit yet. Make one in Journeys, or copy one, and add it here for students to follow between sessions.
        </p>
      )}
      <Modal open={changing} onClose={() => setChanging(false)} labelledBy={titleId} containerClassName={modalCardClass("large")}>
        <ModalHeader
          titleId={titleId}
          title="Change the journey"
          subtitle="Sessions lose their links to the old journey's modules. Nobody's progress is lost."
          onClose={() => setChanging(false)}
        />
        <JourneyPicker journeys={others} onPick={() => queueMicrotask(() => setChanging(false))} />
      </Modal>
    </section>
  );
}

function JourneyPicker({ journeys, onPick }: { journeys: PairableJourney[]; onPick?: () => void }) {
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

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <SearchInput
          containerClassName="min-w-56 flex-1"
          aria-label="Search journeys"
          placeholder="Search journeys"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setPage(1);
          }}
        />
        <Select
          value={domain}
          onChange={(next) => {
            setDomain(next);
            setPage(1);
          }}
          ariaLabel="Domain"
          options={domainOptions}
          buttonClassName="w-44"
        />
      </div>

      {pageRows.length === 0 ? (
        <NoResults
          title="No journeys match"
          onClear={() => {
            setQuery("");
            setDomain(ALL_DOMAINS);
          }}
        />
      ) : (
        <ul className={ROWS_CLASS}>
          {pageRows.map((j) => (
            <li key={j.id} className={cn(ROW_CLASS, "flex items-center gap-3 px-4 py-2.5")}>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-foreground">{j.title}</p>
                <p className="text-xs text-muted-foreground">
                  {j.domainName}, {j.moduleCount} {j.moduleCount === 1 ? "module" : "modules"},{" "}
                  {j.publishedAt ? publishedLabel(j.publishedAt) : "draft"}
                </p>
              </div>
              <Form method="post" onSubmit={onPick}>
                <input type="hidden" name="intent" value="pair-journey" />
                <input type="hidden" name="journeyId" value={j.id} />
                <Button type="submit" variant="secondary" size="sm" aria-label={`Use ${j.title}`}>
                  Use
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
