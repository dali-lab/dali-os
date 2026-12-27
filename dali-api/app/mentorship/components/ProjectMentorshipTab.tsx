import { SkeletonRows } from "~/components/ui/Skeleton";
import { useEffect } from "react";
import { Link, useFetcher } from "react-router";
import { ChevronRight } from "lucide-react";
import { Button, buttonClasses } from "~/components/ui/Button";
import { Notice } from "~/components/ui/Notice";
import { MentorGridTable } from "./MentorGrid";
import type { ProjectGridResponse } from "../routes/api.mentorship.pairs";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";

type Person = { id: string; firstName: string; lastName: string };

type Pair = {
  id: string;
  manual: boolean;
  mentor: Person;
  mentee: Person;
  domain: { id: string; code: string; displayName: string };
  term: { id: string; code: string };
};

type PairsResponse = { pairs: Pair[] };

function fullName(u: Person) {
  return `${u.firstName} ${u.lastName}`.trim();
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

// Mentorship view on a project page: the term's weekly notes for each pairing.
// Between terms there are no weeks to show, so it lists the pairings instead.
// Visible to lab mentors + Core only, gated by the project loader's
// canViewMentorshipTab. Pairings are changed in the staffing finalize review.
export function ProjectMentorshipTab(props: Props) {
  const { projectId, currentTermId } = props;
  if (!currentTermId) return <ProjectPairs key={projectId} {...props} />;
  return <ProjectNotes key={`${projectId}:${currentTermId}`} {...props} termId={currentTermId} />;
}

function useLoadOnce<T>(url: string) {
  const { load, data } = useFetcher<T | { error: string }>();
  useEffect(() => {
    void load(url);
  }, [load, url]);
  return { data, retry: () => void load(url) };
}

const failed = (data: object): data is { error: string } => "error" in data;

function LoadFailed({ retry }: { retry: () => void }) {
  return (
    <Notice tone="danger" action={<Button size="sm" variant="secondary" onClick={retry}>Try again</Button>}>
      Couldn't load mentorship for this project.
    </Notice>
  );
}

function NoPairs({ projectId, currentTermId, currentTermCode, canOpenStaffing }: Props) {
  return (
    <EmptyState
      art="pairs"
      title="No mentors paired yet"
      actions={
        canOpenStaffing ? (
          <Link to={staffingHref(projectId, currentTermId)} className={buttonClasses("secondary")}>
            Open staffing
          </Link>
        ) : undefined
      }
    >
      Each mentee on this project gets a mentor when staffing
      {currentTermCode ? ` for ${currentTermCode}` : ""} is finalized. Pairings and their notes show up here after
      that.
    </EmptyState>
  );
}

function ProjectNotes({ termId, ...props }: Props & { termId: string }) {
  const { projectId } = props;
  const { data, retry } = useLoadOnce<ProjectGridResponse>(
    `/api/mentorship/pairs?${new URLSearchParams({ projectId, termId, view: "grid" })}`,
  );
  if (!data) return <SkeletonRows rows={3} label="Loading mentor notes" />;
  if (failed(data)) return <LoadFailed retry={retry} />;
  const { grid, termForms } = data;
  if (grid.mentors.length === 0) return <NoPairs {...props} />;
  return (
    <div className="flex flex-col gap-4">
      <Link
        to={`/mentorship/browse?${new URLSearchParams({ projectId, term: termId })}`}
        className={buttonClasses("secondary", "sm", "self-end")}
      >
        View project notes
      </Link>
      <MentorGridTable
        groups={grid.mentors}
        weeks={grid.weeks}
        currentWeek={grid.currentWeek}
        termId={termId}
        highlightMissing={termForms !== null}
        termForms={termForms ?? undefined}
      />
    </div>
  );
}

function ProjectPairs(props: Props) {
  const { projectId } = props;
  const { data, retry } = useLoadOnce<PairsResponse>(`/api/mentorship/pairs?${new URLSearchParams({ projectId })}`);
  if (!data) return <SkeletonRows rows={3} label="Loading pairs" />;
  if (failed(data)) return <LoadFailed retry={retry} />;
  if (data.pairs.length === 0) return <NoPairs {...props} />;

  const domains = new Map<string, { domain: Pair["domain"]; mentees: Map<string, Pair[]> }>();
  for (const pair of data.pairs) {
    const entry = domains.get(pair.domain.id) ?? { domain: pair.domain, mentees: new Map<string, Pair[]>() };
    entry.mentees.set(pair.mentee.id, [...(entry.mentees.get(pair.mentee.id) ?? []), pair]);
    domains.set(pair.domain.id, entry);
  }

  return (
    <div className="flex flex-col gap-7">
      {[...domains.values()].map(({ domain, mentees }) => (
        <section key={domain.id} className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold text-muted-foreground">
            {domain.displayName} ({domain.code})
          </h2>
          <ul className="divide-y divide-border">
            {[...mentees].map(([menteeId, pairs]) => {
              const mentee = fullName(pairs[0]!.mentee);
              return (
                <li key={menteeId}>
                  <Link
                    to={`/mentorship/browse?${new URLSearchParams({ projectId, domainId: domain.id, q: mentee })}`}
                    title={`Open ${mentee}'s mentorship notes`}
                    className="group -mx-2 flex items-center justify-between gap-3 rounded-os-item px-2 py-2 text-sm transition-colors hover:bg-muted"
                  >
                    <span className="font-medium text-foreground">{mentee}</span>
                    <span className="inline-flex items-center gap-1 text-muted-foreground group-hover:text-foreground">
                      Mentor: {pairs.map((p) => fullName(p.mentor)).join(", ")}
                      <ChevronRight className="size-icon" aria-hidden />
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
