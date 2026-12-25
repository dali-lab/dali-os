import { journeyTrail } from "~/journeys/lib/journey-trail";
import { PageTitle } from "~/components/PageTitle";
import { useMemo, useState } from "react";
import { data, Form, Link, redirect, useNavigation } from "react-router";
import { Inbox, Plus } from "lucide-react";
import type { Route } from "./+types/journeys.$domain";
import { buttonClasses } from "~/components/ui/Button";
import { SearchInput } from "~/components/ui/SearchInput";
import { countWaitingReviews, isJourneyMentor } from "~/journeys/lib/studio.server";
import { cn } from "~/lib/cn";
import { DomainNav } from "~/journeys/components/DomainNav";
import { JourneyFeatureCard, JourneyInProgressCard, JourneyRow } from "~/journeys/components/JourneyCards";
import { JourneyRowActions } from "~/journeys/components/JourneyRowActions";
import { MyJourneys } from "~/journeys/components/MyJourneys";
import { NoJourneysMatchState } from "~/journeys/components/JourneyEmptyStates";
import {
  canCreateIn,
  createJourney,
  deleteJourney,
  duplicateJourney,
  moveJourney,
  findDomain,
  loadDomainJourneys,
  loadJourneyTabs,
  loadMyJourneys,
  requireJourneyViewer,
  toDomain,
} from "~/journeys/lib/journeys.server";
import { getJourneyProgress, journeyTitle } from "~/journeys/lib/journey";
import { editPath, journeyPath, JOURNEYS_HOME } from "~/journeys/lib/paths";
import type { Journey } from "~/journeys/lib/types";

export const meta: Route.MetaFunction = ({ data }) => [
  { title: `${data?.domain.name ?? "Onboarding"} journeys · DALI OS` },
];

export const handle = { breadcrumbTrail: (data: unknown) => journeyTrail(data as Parameters<typeof journeyTrail>[0]) };

export async function loader({ request, params }: Route.LoaderArgs) {
  const viewer = await requireJourneyViewer(request);
  const row = await findDomain(params.domain);
  if (!row) throw redirect(JOURNEYS_HOME);
  const [{ tabs }, journeys, mentor, myJourneys] = await Promise.all([
    loadJourneyTabs(viewer),
    loadDomainJourneys(viewer, row.id),
    isJourneyMentor(viewer),
    loadMyJourneys(viewer),
  ]);
  const domain = { id: row.id, ...toDomain(row) };
  const tabList = tabs.some((t) => t.id === row.id) ? tabs : [...tabs, row];
  return {
    domain,
    tabs: tabList.map(toDomain),
    ...journeys,
    myJourneys,
    canCreate: canCreateIn(viewer, row.id),
    canDuplicate: canCreateIn(viewer, row.id),
    moveTargets: tabList.filter((t) => t.id !== row.id && canCreateIn(viewer, t.id)).map((t) => ({ id: t.id, ...toDomain(t) })),
    waitingReviews: mentor ? await countWaitingReviews(viewer) : null,
  };
}

export async function action({ request, params }: Route.ActionArgs) {
  const viewer = await requireJourneyViewer(request);
  const domain = await findDomain(params.domain);
  if (!domain) throw new Response("Not found", { status: 404 });
  const form = await request.formData();
  const intent = form.get("intent");
  const journeyId = String(form.get("journeyId") ?? "");
  if (intent === "create") {
    const result = await createJourney(viewer, domain.id, request);
    if (!result.ok) return data({ error: result.error }, { status: result.status });
    throw redirect(editPath(toDomain(domain).slug, result.id));
  }
  if (!journeyId) return data({ error: "Unknown action." }, { status: 400 });
  const result =
    intent === "duplicate"
      ? await duplicateJourney(viewer, journeyId, request)
      : intent === "delete"
        ? await deleteJourney(viewer, journeyId, request)
        : intent === "move"
          ? await moveJourney(viewer, journeyId, String(form.get("domainId") ?? ""), request)
          : null;
  if (!result) return data({ error: "Unknown action." }, { status: 400 });
  if (!result.ok) return data({ error: result.error }, { status: result.status });
  if (intent === "duplicate" && "id" in result) throw redirect(editPath(toDomain(domain).slug, String(result.id)));
  return { ok: true };
}

type JourneyState = "in-progress" | "new" | "completed";

export default function DomainJourneys({ loaderData }: Route.ComponentProps) {
  const { domain, tabs, published, drafts, progress, myJourneys, canCreate, canDuplicate, moveTargets, waitingReviews } = loaderData;
  const creating = useNavigation().formData?.get("intent") === "create";
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const matches = (j: Journey) =>
    !needle || journeyTitle(j).toLowerCase().includes(needle) || j.description.toLowerCase().includes(needle);

  const completedFor = useMemo(() => {
    const sets = new Map<string, Set<string>>();
    for (const [id, p] of Object.entries(progress)) sets.set(id, new Set(p.completed));
    return (id: string) => sets.get(id) ?? new Set<string>();
  }, [progress]);

  const stateOf = (j: Journey): JourneyState => {
    const { done, total } = getJourneyProgress(j, completedFor(j.id));
    if (total > 0 && done === total) return "completed";
    return j.id in progress ? "in-progress" : "new";
  };

  const allJourneys = published.map((s) => s.journey);
  const journeys = allJourneys.filter(matches);
  const visibleDrafts = drafts.filter((d) => matches(d.journey));
  const noMatches = needle !== "" && journeys.length === 0 && visibleDrafts.length === 0;
  const creators = new Map([...published, ...drafts].map((s) => [s.journey.id, { creator: s.creator }]));
  const roles = new Map([...published, ...drafts].map((s) => [s.journey.id, s.role]));
  const actionsFor = (j: Journey) => (
    <JourneyRowActions
      journeyId={j.id}
      title={journeyTitle(j)}
      canDuplicate={canDuplicate}
      canManage={roles.get(j.id) === "owner"}
      moveTargets={moveTargets}
    />
  );
  const inProgress = journeys.filter((j) => stateOf(j) === "in-progress");
  const notStarted = journeys
    .filter((j) => stateOf(j) === "new")
    .sort((a, b) => Number(Boolean(b.recommended)) - Number(Boolean(a.recommended)));
  const finished = journeys.filter((j) => stateOf(j) === "completed");
  const featured = notStarted[0]?.recommended ? notStarted[0] : undefined;
  const otherNew = featured ? notStarted.slice(1) : notStarted;
  const href = (j: Journey) => journeyPath(domain.slug, j.id);

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_18rem]">
      <div className="flex min-w-0 flex-col gap-10">
        <header className="flex items-end justify-between gap-4">
          <div className="flex min-w-0 flex-1 flex-col gap-3">
            <PageTitle hidden>{domain.name}</PageTitle>
            <DomainNav domains={tabs} active={domain.slug} />
            {allJourneys.length + drafts.length > 0 && (
              <SearchInput
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search journeys"
                aria-label="Search journeys"
                containerClassName="w-full max-w-2xl"
              />
            )}
          </div>
          {waitingReviews !== null && (
            <Link to={`${JOURNEYS_HOME}/reviews`} className={buttonClasses("secondary")}>
              <Inbox className="size-icon-sm" aria-hidden />
              Reviews
              {waitingReviews > 0 && (
                <span className="grid h-5 min-w-5 place-items-center rounded-full bg-os-accent px-1.5 text-xs font-bold text-os-on-accent">
                  {waitingReviews}
                </span>
              )}
            </Link>
          )}
        </header>

        {allJourneys.length === 0 && !noMatches && (
          <p className="text-muted-foreground">No journeys have been published for {domain.name} yet.</p>
        )}

        {noMatches && <NoJourneysMatchState onClear={() => setQuery("")} />}

        {inProgress.length > 0 && (
          <section aria-labelledby="in-progress-heading">
            <h2 id="in-progress-heading" className="text-sm font-medium text-muted-foreground">
              Continue where you left off
            </h2>
            <div className={cn("mt-3 grid gap-4", inProgress.length > 1 && "md:grid-cols-2")}>
              {inProgress.map((j) => (
                <JourneyInProgressCard key={j.id} journey={j} href={href(j)} completed={completedFor(j.id)} {...creators.get(j.id)} />
              ))}
            </div>
          </section>
        )}

        {featured && <JourneyFeatureCard journey={featured} href={href(featured)} {...creators.get(featured.id)} />}

        {otherNew.length > 0 && (
          <section aria-labelledby="not-started-heading">
            <h2 id="not-started-heading" className="text-sm font-medium text-muted-foreground">
              {featured ? `More ${domain.name} journeys` : "Not started yet"}
            </h2>
            <ul className="mt-3 space-y-3">
              {otherNew.map((j) => (
                <JourneyRow key={j.id} journey={j} href={href(j)} variant="new" actions={actionsFor(j)} {...creators.get(j.id)} />
              ))}
            </ul>
          </section>
        )}

        {finished.length > 0 && (
          <section aria-labelledby="completed-heading">
            <h2 id="completed-heading" className="text-sm font-medium text-muted-foreground">
              Completed
            </h2>
            <ul className="mt-3 space-y-3">
              {finished.map((j) => (
                <JourneyRow key={j.id} journey={j} href={href(j)} variant="completed" actions={actionsFor(j)} {...creators.get(j.id)} />
              ))}
            </ul>
          </section>
        )}

        {visibleDrafts.length > 0 && (
          <section aria-labelledby="drafts-heading" className="mt-10">
            <h2 id="drafts-heading" className="flex items-center gap-2 text-lg font-semibold text-foreground">
              <span className="h-2 w-2 rounded-full bg-os-amber" aria-hidden />
              Unpublished drafts
              <span className="text-sm font-normal text-os-muted">{visibleDrafts.length}</span>
            </h2>
            <ul className="mt-3 space-y-3">
              {visibleDrafts.map(({ journey, creator }) => (
                <JourneyRow key={journey.id} journey={journey} href={editPath(domain.slug, journey.id)} variant="draft" creator={creator} actions={actionsFor(journey)} />
              ))}
            </ul>
          </section>
        )}

        {canCreate && (
          <Form method="post" className="border-t border-border pt-6">
            <input type="hidden" name="intent" value="create" />
            <button
              type="submit"
              disabled={creating}
              className="flex w-full items-center gap-4 rounded-os-card border border-dashed border-border px-5 py-4 text-left transition-colors hover:border-os-container-hi hover:bg-os-hover disabled:opacity-60"
            >
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-muted text-foreground">
                <Plus className="size-icon" aria-hidden />
              </span>
              <span className="min-w-0">
                <span className="block font-medium text-foreground">New {domain.name} journey</span>
                <span className="block text-sm text-muted-foreground">Starts as a private draft you own. Publish it when it's ready.</span>
              </span>
            </button>
          </Form>
        )}
      </div>
      <aside aria-label="My journeys" className="lg:sticky lg:top-6 lg:self-start">
        <MyJourneys journeys={myJourneys} />
      </aside>
    </div>
  );
}
