import { SkeletonRows } from "~/components/ui/Skeleton";
import { useEffect, useMemo, useState } from "react";
import { Link, useFetcher } from "react-router";
import { ChevronRight } from "lucide-react";
import { buttonClasses } from "~/components/ui/Button";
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

// Mentorship view on a project page. Lists confirmed pairings for the current
// term (auto-derived from ProjectAssignment by staffing finalize, one mentor per
// mentee); each row links to that pairing's notes in the mentorship hub. Visible
// to lab mentors + Core only — gated server-side via the project loader's
// canViewMentorshipTab. Pair reassignment lives in the staffing finalize
// review panel, not here.
export function ProjectMentorshipTab({
  projectId,
  currentTermId,
  currentTermCode,
  canOpenStaffing,
}: Props) {
  const pairsFetcher = useFetcher<PairsResponse>();
  const [loaded, setLoaded] = useState(false);

  const pairsUrl = currentTermId
    ? `/api/mentorship/pairs?projectId=${projectId}&termId=${currentTermId}`
    : `/api/mentorship/pairs?projectId=${projectId}`;

  useEffect(() => {
    if (loaded) return;
    pairsFetcher.load(pairsUrl);
    setLoaded(true);
    // Loaders are idempotent; intentionally one-shot per mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pairs = pairsFetcher.data?.pairs ?? [];

  // Group pairs by domain → mentee → pairs[] for the read-only list.
  const grouped = useMemo(() => {
    const m = new Map<
      string,
      {
        domain: Pair["domain"];
        mentees: Map<string, { mentee: Person; pairs: Pair[] }>;
      }
    >();
    for (const p of pairs) {
      let dBucket = m.get(p.domain.id);
      if (!dBucket) {
        dBucket = { domain: p.domain, mentees: new Map() };
        m.set(p.domain.id, dBucket);
      }
      let mBucket = dBucket.mentees.get(p.mentee.id);
      if (!mBucket) {
        mBucket = { mentee: p.mentee, pairs: [] };
        dBucket.mentees.set(p.mentee.id, mBucket);
      }
      mBucket.pairs.push(p);
    }
    return m;
  }, [pairs]);

  return (
    <div className="flex flex-col gap-4">
      {/* Transparent on the page ground — the pairing list is rows, not an
          object that earns a card. */}
      <section className="flex flex-col gap-3">
        {pairsFetcher.state !== "idle" && pairs.length === 0 ? (
          <SkeletonRows rows={3} label="Loading pairs" />
        ) : pairs.length === 0 ? (
          <EmptyState
            art="pairs"
            title="No mentors paired yet"
            actions={
              canOpenStaffing ? (
                <Link
                  to={staffingHref(projectId, currentTermId)}
                  className={buttonClasses("secondary")}
                >
                  Open staffing
                </Link>
              ) : undefined
            }
          >
            Each mentee on this project gets a mentor when staffing
            {currentTermCode ? ` for ${currentTermCode}` : ""} is finalized.
            Pairings and their notes show up here after that.
          </EmptyState>
        ) : (
          <div className="flex flex-col gap-7">
            {[...grouped.values()].map(({ domain, mentees }) => (
              <div key={domain.id} className="flex flex-col gap-2">
                <h3 className="text-sm font-semibold text-muted-foreground">
                  {domain.displayName} ({domain.code})
                </h3>
                <ul className="divide-y divide-border">
                  {[...mentees.values()].map(({ mentee, pairs: menteePairs }) => (
                    <li key={mentee.id}>
                      <Link
                        to={notesHref(projectId, domain.id, currentTermId, mentee)}
                        title={`Open ${fullName(mentee)}'s mentorship notes`}
                        className="group -mx-2 flex items-center justify-between gap-3 rounded-os-item px-2 py-2 text-sm transition-colors hover:bg-muted"
                      >
                        <span className="font-medium text-foreground">
                          {fullName(mentee)}
                        </span>
                        <span className="inline-flex items-center gap-1 text-muted-foreground group-hover:text-foreground">
                          Mentor:{" "}
                          {menteePairs.map((p) => fullName(p.mentor)).join(", ")}
                          <ChevronRight className="size-icon" aria-hidden />
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
