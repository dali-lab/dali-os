import { formatDateShort } from "~/lib/display";
import { PageTitle } from "~/components/PageTitle";
import { Link, redirect, useLoaderData } from "react-router";
import {
  AlertCircle,
  CalendarClock,
  ArrowRight,
} from "lucide-react";
import type { Route } from "./+types/mentorship";
import { requireAuth, isLabMemberSession } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { isCore, currentTermPhase } from "~/lib/roles";
import { warningsFlagOn } from "../lib/warnings.server";
import { interimLabel } from "~/lib/terms.shared";
import { canViewMentorship } from "../lib/visibility";
import {
  buildGrid,
  type MentorGridResult,
} from "../lib/mentor-grid.server";
import { mentorsBehindCount } from "../lib/overdue.server";
import { MentorGrid } from "../components/MentorGrid";
import type { TermForms } from "../lib/term-forms";
import { loadTermForms } from "../lib/term-forms.server";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";
import { cn } from "~/lib/cn";

export const meta: Route.MetaFunction = () => [{ title: "Mentorship · DALI OS" }];

export const handle = {
};

type LoaderData = {
  isCore: boolean;
  warningsEnabled: boolean;
  // Where the term calendar sits now — drives whether note nudges apply.
  phase: "in-term" | "break" | "no-terms";
  // The term the grid below is drawn for: the active term, or a preview of the
  // upcoming (or just-ended) term during a break. Null only when no terms exist.
  termId: string | null;
  termCode: string | null;
  // The viewer's own mentees for that term, as a weekly grid.
  grid: MentorGridResult;
  // Core only, like the notes browser: mentees' answers may be about their mentor.
  termForms: TermForms | null;
  behindCount: number;
  // Break context (phase === "break"). Named after the upcoming term's season;
  // null when there's no upcoming term to name the interim after.
  breakLabel: string | null;
  nextTermCode: string | null;
  nextTermStartIso: string | null;
};

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  if (!(await isLabMemberSession(auth, request))) return redirect("/portal");
  if (!(await canViewMentorship(auth.user.sub))) {
    throw new Response("Forbidden", { status: 403 });
  }

  const phase = await currentTermPhase(request);
  const userIsCore = await isCore(auth.user.sub);

  // Between terms we still preview the upcoming term's grid (or the just-ended
  // one if nothing's seeded ahead) so mentors can see who they'll have — but
  // nothing reads as "missing" because the term hasn't started (currentWeek 0).
  const gridTerm =
    phase.state === "in-term"
      ? phase.term
      : phase.state === "break"
        ? (phase.next ?? phase.previous)
        : null;

  // The hub grid is "my mentees" — always scoped to the viewer as mentor,
  // regardless of Core status (Core browse-wide from the Notes page instead).
  const grid: MentorGridResult = gridTerm
    ? await buildGrid({
        term: gridTerm,
        pairScope: { mentorUserId: auth.user.sub },
        noteScope: { mentorId: auth.user.sub },
        viewerId: auth.user.sub,
      })
    : { weeks: [], currentWeek: null, mentors: [], termSelected: false };

  const behindCount =
    userIsCore && phase.state === "in-term"
      ? await mentorsBehindCount(phase.term)
      : 0;

  const nextTerm = phase.state === "break" ? phase.next : null;

  const termForms =
    userIsCore && gridTerm
      ? await loadTermForms(
          gridTerm,
          grid.mentors.flatMap((m) => [m.mentor.id, ...m.rows.map((r) => r.menteeId)]),
        )
      : null;

  const data: LoaderData = {
    isCore: userIsCore,
    warningsEnabled: await warningsFlagOn(auth.user.sub, request),
    phase: phase.state,
    termId: gridTerm?.id ?? null,
    termCode: gridTerm?.code ?? null,
    grid,
    termForms,
    behindCount,
    breakLabel: nextTerm ? interimLabel(nextTerm.season) : null,
    nextTermCode: nextTerm?.code ?? null,
    nextTermStartIso: nextTerm?.startDate.toISOString() ?? null,
  };
  return data;
}

function formatDate(iso: string): string {
  return formatDateShort(iso, "UTC");
}

export default function MentorshipHub() {
  const data = useLoaderData() as LoaderData;
  const group = data.grid.mentors[0] ?? null;
  // Core-only oversight framing. Every mentor sees the notes link; only Core
  // sees it dressed as a warning (and only while a term is running).
  const behind =
    data.isCore && data.phase === "in-term" && data.behindCount > 0;

  const subtitle =
    data.phase === "in-term"
      ? `Your mentees this term (${data.termCode})`
      : data.phase === "break"
        ? data.nextTermCode
          ? `Upcoming term (${data.nextTermCode})`
          : "Between terms"
        : "No active term";

  return (
    <main className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <PageTitle hidden>Mentorship</PageTitle>
        <h2 className="text-lg font-medium text-foreground">{subtitle}</h2>
      </header>

      {!data.grid.termSelected ? (
        <EmptyState art="pairs" title="No active term">There's no active term right now.</EmptyState>
      ) : !group || group.rows.length === 0 ? (
        <EmptyState art="pairs" title="No mentees this term">
          Mentees paired with you this term show up here with their weekly notes.
        </EmptyState>
      ) : (
        <MentorGrid
          group={group}
          weeks={data.grid.weeks}
          currentWeek={data.grid.currentWeek}
          termId={data.termId ?? ""}
          highlightMissing={data.isCore && data.phase === "in-term"}
          heading="My mentees"
          canWarn={data.warningsEnabled}
          termForms={data.termForms ?? undefined}
        />
      )}

      {/* One row into the lab-wide notes view. Every mentor gets the link;
          the line beside it carries whatever context applies — Core's
          missing-note warning while a term runs, or the interim notice between
          terms, when no note is due. */}
      {(data.phase === "break" || data.termId) && (
        <section
          className="flex items-center gap-2"
        >
          <div className="flex items-center gap-2 text-sm">
            {data.phase === "break" ? (
              <>
                <CalendarClock className="size-icon text-muted-foreground shrink-0" />
                <span>
                  {data.breakLabel ? (
                    <>
                      It's currently <strong>{data.breakLabel}</strong>.{" "}
                    </>
                  ) : (
                    <>You're between terms. </>
                  )}
                  {data.nextTermCode && data.nextTermStartIso ? (
                    <>
                      Mentor notes resume when {data.nextTermCode} begins{" "}
                      {formatDate(data.nextTermStartIso)}.
                    </>
                  ) : (
                    <>Mentor notes are paused.</>
                  )}
                </span>
              </>
            ) : behind ? (
              <>
                <AlertCircle className="size-icon text-os-accent-ink shrink-0" />
                <span>
                  <strong>{data.behindCount}</strong> mentor
                  {data.behindCount === 1 ? " is" : "s are"} behind on notes.
                </span>
              </>
            ) : data.termId ? (
              // The whole line is the link, arrow included.
              <Link
                to={`/mentorship/browse?term=${data.termId}`}
                className="inline-flex items-center gap-1 text-muted-foreground transition-colors hover:text-foreground active:text-foreground"
              >
                Weekly notes from every mentor in the lab
                <ArrowRight className="size-icon" aria-hidden />
              </Link>
            ) : null}
          </div>
          {data.termId && (data.phase === "break" || behind) && (
            <Link
              to={`/mentorship/browse?term=${data.termId}${behind ? "&status=unfilled" : ""}`}
              className={cn(
                "text-sm hover:underline inline-flex items-center gap-1 shrink-0",
                behind ? "text-os-accent-ink" : "text-muted-foreground",
              )}
            >
              <ArrowRight className="size-icon" aria-hidden />
              <span className="sr-only">View</span>
            </Link>
          )}
        </section>
      )}
    </main>
  );
}
