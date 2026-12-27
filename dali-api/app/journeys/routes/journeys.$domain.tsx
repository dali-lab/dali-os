import { journeyTrail } from "~/journeys/lib/journey-trail";
import { PageTitle } from "~/components/PageTitle";
import { useMemo, useState } from "react";
import { data, Form, Link, redirect, useNavigation } from "react-router";
import { MessagesSquare, Plus } from "lucide-react";
import type { Route } from "./+types/journeys.$domain";
import { SectionHeading } from "~/components/SectionHeading";
import { Button, buttonClasses } from "~/components/ui/Button";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";
import { SearchInput } from "~/components/ui/SearchInput";
import { countWaitingReviews, isJourneyMentor } from "~/journeys/lib/studio.server";
import { cn } from "~/lib/cn";
import { DomainNav } from "~/journeys/components/DomainNav";
import { JourneyFeatureCard, JourneyInProgressCard, JourneyRow, JourneyRows } from "~/journeys/components/JourneyCards";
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
    <div className="flex flex-col gap-6">
      <PageTitle hidden>{domain.name} journeys</PageTitle>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex w-full min-w-0 flex-wrap items-center gap-2 sm:w-auto sm:flex-1">
          <DomainNav domains={tabs} active={domain.slug} />
          {allJourneys.length + drafts.length > 0 && (
            <SearchInput
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search journeys"
              aria-label="Search journeys"
              containerClassName="w-full sm:w-72"
            />
          )}
        </div>
        <div className="flex items-center gap-2">
          {waitingReviews !== null && (
            <Link to={`${JOURNEYS_HOME}/reviews`} className={buttonClasses("secondary")}>
              <MessagesSquare className="size-icon" aria-hidden />
              Reviews
              {waitingReviews > 0 && <span className="tabular-nums">{waitingReviews}</span>}
            </Link>
          )}
          {canCreate && (
            <Form method="post">
              <input type="hidden" name="intent" value="create" />
              <Button type="submit" pending={creating}>
                <Plus className="size-icon" aria-hidden />
                New journey
              </Button>
            </Form>
          )}
        </div>
      </header>

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="flex min-w-0 flex-col gap-8">
          {noMatches && <NoJourneysMatchState onClear={() => setQuery("")} />}

          {allJourneys.length === 0 && !noMatches && (
            <EmptyState
              art="path-flag"
              title={`No ${domain.name} journeys yet`}
            >
              {canCreate ? "Journeys you publish for this domain show up here." : "Journeys show up here once someone publishes one for this domain."}
            </EmptyState>
          )}

          {inProgress.length > 0 && (
            <section aria-labelledby="in-progress-heading" className="flex flex-col gap-2">
              <SectionHeading id="in-progress-heading" title="Continue where you left off" />
              <div className={cn("grid gap-4", inProgress.length > 1 && "xl:grid-cols-2")}>
                {inProgress.map((j) => (
                  <JourneyInProgressCard key={j.id} journey={j} href={href(j)} completed={completedFor(j.id)} {...creators.get(j.id)} />
                ))}
              </div>
            </section>
          )}

          {featured && <JourneyFeatureCard journey={featured} href={href(featured)} quiet={inProgress.length > 0} {...creators.get(featured.id)} />}

          {otherNew.length > 0 && (
            <section aria-labelledby="not-started-heading" className="flex flex-col gap-2">
              <SectionHeading id="not-started-heading" title={featured ? `More ${domain.name} journeys` : "Not started yet"} count={otherNew.length} />
              <JourneyRows>
                {otherNew.map((j) => (
                  <JourneyRow key={j.id} journey={j} href={href(j)} variant="new" actions={actionsFor(j)} {...creators.get(j.id)} />
                ))}
              </JourneyRows>
            </section>
          )}

          {finished.length > 0 && (
            <section aria-labelledby="completed-heading" className="flex flex-col gap-2">
              <SectionHeading id="completed-heading" title="Completed" count={finished.length} />
              <JourneyRows>
                {finished.map((j) => (
                  <JourneyRow key={j.id} journey={j} href={href(j)} variant="completed" actions={actionsFor(j)} {...creators.get(j.id)} />
                ))}
              </JourneyRows>
            </section>
          )}

          {visibleDrafts.length > 0 && (
            <section aria-labelledby="drafts-heading" className="flex flex-col gap-2">
              <SectionHeading id="drafts-heading" title="Unpublished drafts" count={visibleDrafts.length} hint="Hidden from learners" />
              <JourneyRows>
                {visibleDrafts.map(({ journey, creator }) => (
                  <JourneyRow key={journey.id} journey={journey} href={editPath(domain.slug, journey.id)} variant="draft" creator={creator} actions={actionsFor(journey)} />
                ))}
              </JourneyRows>
            </section>
          )}
        </div>
        <aside aria-label="My journeys" className="lg:sticky lg:top-6 lg:self-start">
          <MyJourneys journeys={myJourneys} />
        </aside>
      </div>
    </div>
  );
}
