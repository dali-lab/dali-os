import { useState } from "react";
import { Link } from "react-router";
import { SectionHeading } from "~/components/SectionHeading";
import { Avatar } from "~/components/ui/Avatar";
import { Button } from "~/components/ui/Button";
import { Card } from "~/components/ui/Card";
import { Pill } from "~/components/ui/Pill";
import { cn } from "~/lib/cn";
import type { LoaderData } from "~/projects/components/detail/types";
import { membersByPerson, pickOverviewTeam } from "~/projects/lib/overview";
import { ROW_HOVER, SECTION } from "./section";

type Members = LoaderData["teams"][number]["members"];

function People({ members, label }: { members: Members; label: string }) {
  return (
    <ul aria-label={label} className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,260px),1fr))] py-1.5">
      {membersByPerson(members).map((m) => (
        <li key={m.userId} className="min-w-0">
          <Link to={`/members/${m.userId}`} className={cn("flex items-center gap-3 px-4 py-2", ROW_HOVER)}>
            <Avatar photoUrl={m.photoUrl} name={m.name} userId={m.userId} size="sm" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium text-foreground">{m.name}</span>
              <span className="block truncate text-xs text-muted-foreground">{m.roles}</span>
            </span>
            {m.isMentor && <Pill>Mentor</Pill>}
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function Team({
  teams,
  currentTerm,
  className,
}: {
  teams: LoaderData["teams"];
  currentTerm: LoaderData["currentTerm"];
  className?: string;
}) {
  const [showPast, setShowPast] = useState(false);
  const { team, note, past } = pickOverviewTeam(teams, currentTerm);
  const count = team ? membersByPerson(team.members).length : 0;
  return (
    <section className={cn(SECTION, className)}>
      <SectionHeading
        title="Team"
        hint={team ? `${count} ${count === 1 ? "member" : "members"}, ${team.code}` : undefined}
        actions={
          past.length > 0 && (
            <Button variant="secondary" size="sm" aria-expanded={showPast} onClick={() => setShowPast((v) => !v)}>
              {showPast ? "Hide past terms" : "Past terms"}
            </Button>
          )
        }
      />
      {note && <p className="text-sm text-muted-foreground">{note}</p>}
      <Card className="overflow-hidden">
        {team ? (
          <People members={team.members} label={`Team, ${team.code}`} />
        ) : (
          <p className="p-4 text-sm text-muted-foreground">Nobody is on the team yet.</p>
        )}
        {showPast &&
          past.map((t) => (
            <div key={t.code} className="border-t border-border pt-3">
              <h3 className="px-4 text-xs font-semibold text-muted-foreground">{t.code}</h3>
              <People members={t.members} label={`Team, ${t.code}`} />
            </div>
          ))}
      </Card>
    </section>
  );
}
