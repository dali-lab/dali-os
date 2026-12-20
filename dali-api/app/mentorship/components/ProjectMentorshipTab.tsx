import { useEffect } from "react";
import { Link, useFetcher } from "react-router";
import { ArrowRight, ChevronRight } from "lucide-react";
import { buttonClasses } from "~/components/ui/Button";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";
import { MentorGridTable } from "./MentorGrid";
import type { ProjectGridResponse } from "../routes/api.mentorship.pairs";

type Person = { id: string; firstName: string; lastName: string };

type Pair = {
  id: string;
  mentor: Person;
  mentee: Person;
  domain: { id: string; code: string; displayName: string };
  term: { id: string; code: string };
};

type PairsResponse = { pairs: Pair[] };

function fullName(u: Person) {
  return [u.firstName, u.lastName].filter(Boolean).join(" ");
}

// A pairing's notes live in the mentorship hub's weekly grid, so a row links
// there pre-filtered to that pairing: project + domain + term narrow the grid,
// and the mentee's name in the hub's people search keeps just their row.
function notesHref(
  projectId: string,
  domainId: string,
  termId: string | null,
  mentee: Person,
) {
  const params = new URLSearchParams({
    projectId,
    domainId,
    q: fullName(mentee),
  });
  if (termId) params.set("term", termId);
  return `/mentorship/browse?${params.toString()}`;
}

interface Props {
  projectId: string;
  currentTermId: string | null;
  currentTermCode: string | null;
  canOpenStaffing: boolean;
}

function staffingHref(projectId: string, termId: string | null) {
  const params = new URLSearchParams({ project: projectId });
  if (termId) params.set("term", termId);
  return `/core/staffing?${params.toString()}`;
}

export function ProjectMentorshipTab(props: Props) {
  // Reset the fetcher and any open note when switching projects or terms.
  return <ProjectNotes key={JSON.stringify([props.projectId, props.currentTermId])} {...props} />;
}

function ProjectNotes({ projectId, currentTermId, currentTermCode, canOpenStaffing }: Props) {
  const { data, load } = useFetcher<ProjectGridResponse | PairsResponse | { error: string }>();
  const params = new URLSearchParams({ projectId });
  if (currentTermId) {
    params.set("termId", currentTermId);
    params.set("view", "grid");
  }
  const url = `/api/mentorship/pairs?${params}`;
  useEffect(() => { load(url); }, [load, url]);

  if (!data) return <p role="status" className="text-sm text-muted-foreground">Loading notes…</p>;

  if ("error" in data) {
    return <p role="alert" className="text-sm text-muted-foreground">Couldn’t load mentorship notes. {data.error}</p>;
  }

  if ("grid" in data && currentTermId && data.grid.mentors.length) {
    const { grid, termForms } = data;
    return (
      <div className="flex min-w-0 flex-col gap-4">
        <MentorGridTable
          groups={grid.mentors}
          weeks={grid.weeks}
          currentWeek={grid.currentWeek}
          termId={currentTermId}
          highlightMissing={termForms !== null}
          termForms={termForms ?? undefined}
        />
        <Link
          to={`/mentorship/browse?${new URLSearchParams({ projectId, term: currentTermId })}`}
          className="inline-flex items-center gap-1 self-start rounded-os-item text-sm text-muted-foreground hover:text-os-fg hover:underline"
        >
          View project notes
          <ArrowRight className="size-4" aria-hidden />
        </Link>
      </div>
    );
  }

  // Without a current term there is no single weekly axis. Keep historical
  // pairs available and link each one to its own term.
  if ("pairs" in data && data.pairs.length) {
    return (
      <ul className="rounded-os-card bg-os-card px-4 py-2">
        {data.pairs.map(({ id, mentee, mentor, domain, term }) => (
          <li key={id}>
            <Link
              to={notesHref(projectId, domain.id, term.id, mentee)}
              className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-os-item px-2 py-2 text-sm hover:bg-os-container"
            >
              <span className="font-medium text-foreground">{fullName(mentee)}</span>
              <span className="text-muted-foreground">{domain.displayName} · {term.code}</span>
              <span className="ms-auto inline-flex items-center gap-1">
                Mentor: {fullName(mentor)}
                <ChevronRight className="size-4" aria-hidden />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <EmptyState
      art="pairs"
      title="No mentors paired yet"
      actions={
        canOpenStaffing ? (
          <Link to={staffingHref(projectId, currentTermId)} className={buttonClasses("secondary", "sm")}>
            Open staffing
          </Link>
        ) : undefined
      }
    >
      Each mentee on this project gets a mentor when staffing
      {currentTermCode ? ` for ${currentTermCode}` : ""} is finalized.
      Pairings and their notes show up here after that.
    </EmptyState>
  );
}
