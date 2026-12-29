import { useState } from "react";
import { Link } from "react-router";
import { SectionHeading } from "~/components/SectionHeading";
import { Avatar } from "~/components/ui/Avatar";
import { Button } from "~/components/ui/Button";
import { Pill } from "~/components/ui/Pill";
import { pickOverviewTeam } from "~/projects/lib/overview";
import type { LoaderData } from "~/projects/components/detail/types";

type Team = LoaderData["teams"][number];

function Person({
  userId,
  name,
  photoUrl,
  role,
  tag,
}: {
  userId: string;
  name: string;
  photoUrl: string | null;
  role: string;
  tag?: string;
}) {
  return (
    <li className="min-w-0">
      <Link
        to={`/members/${userId}`}
        className="flex h-full items-center gap-3 rounded-os-card border border-border bg-card p-3 transition-colors hover:border-os-container-hi hover:bg-os-card-hover"
      >
        <Avatar photoUrl={photoUrl} name={name} userId={userId} size="lg" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold text-foreground">{name}</span>
          <span className="block truncate text-xs text-muted-foreground">{role}</span>
        </span>
        {tag && <Pill>{tag}</Pill>}
      </Link>
    </li>
  );
}

const GRID = "grid grid-cols-[repeat(auto-fill,minmax(min(100%,220px),1fr))] gap-3";

function Members({ members }: { members: Team["members"] }) {
  return members.map((m) => (
    <Person
      key={m.assignmentId}
      userId={m.userId}
      name={m.name}
      photoUrl={m.photoUrl}
      role={m.domain}
      tag={m.level === "P3" ? "Mentor" : undefined}
    />
  ));
}

export function People({
  teams,
  currentTerm,
  plannedTerms,
  pisByTerm,
  canChangePi,
  onChangePi,
  className,
}: {
  teams: LoaderData["teams"];
  currentTerm: LoaderData["currentTerm"];
  plannedTerms: LoaderData["plannedTerms"];
  pisByTerm: LoaderData["pisByTerm"];
  canChangePi: boolean;
  onChangePi: (termId: string) => void;
  className?: string;
}) {
  const [showPast, setShowPast] = useState(false);
  const { team, note, past } = pickOverviewTeam(teams, currentTerm);
  const piTermId =
    plannedTerms.find((t) => t.id === currentTerm?.id)?.id ?? plannedTerms.find((t) => t.code === team?.code)?.id ?? null;
  const pi = piTermId ? (pisByTerm[piTermId] ?? null) : null;
  const count = team?.members.length ?? 0;

  return (
    <section className={className}>
      <SectionHeading
        title="People"
        hint={team ? `${count} ${count === 1 ? "member" : "members"}, ${team.code}` : undefined}
        actions={
          <>
            {canChangePi && piTermId && (
              <Button variant="secondary" size="sm" onClick={() => onChangePi(piTermId)}>
                {pi ? "Change investigator" : "Assign investigator"}
              </Button>
            )}
            {past.length > 0 && (
              <Button variant="secondary" size="sm" onClick={() => setShowPast((v) => !v)}>
                {showPast ? "Hide past terms" : "Past terms"}
              </Button>
            )}
          </>
        }
      />
      {note && <p className="text-sm text-muted-foreground">{note}</p>}
      {(pi || team) && (
        <ul className={GRID}>
          {pi && <Person userId={pi.userId} name={pi.name} photoUrl={pi.photoUrl} role="Principal investigator" />}
          {team && <Members members={team.members} />}
        </ul>
      )}
      {!team && <p className="text-sm text-muted-foreground">No team assignments yet.</p>}
      {showPast &&
        past.map((t) => (
          <div key={t.code} className="mt-2 flex flex-col gap-2">
            <h3 className="text-sm font-semibold text-foreground">{t.code}</h3>
            <ul className={GRID}>
              <Members members={t.members} />
            </ul>
          </div>
        ))}
    </section>
  );
}
