import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { Button } from "~/components/ui/Button";
import { Pill } from "~/components/ui/Pill";
import { NAMES_SHOWN } from "~/calendar/components/AvailabilityNamesList";
import { cn } from "~/lib/cn";
import type { StatusMeaning } from "~/lib/status-meaning";

export type Person = { id: string; name: string };
export type PeopleAt = Record<"available" | "busy" | "outsideHours" | "unknown", Person[]>;

/** Up to this many people are always listed by name. */
const LISTED_AT_MOST = 8;

type Group = { label: string; dot: StatusMeaning; people: Person[]; unknown?: boolean };

/** Who can make the picked time, under the grid. A big group shows only who can't until you ask for everyone. */
export function WhoIsFree({
  people,
  picked,
  pointedId,
  onPoint,
}: {
  people: PeopleAt;
  /** False until a time is picked: everyone we can read is then in `available`. */
  picked: boolean;
  pointedId: string | null;
  /** Whose own free time to show on the grid. */
  onPoint: (userId: string | null) => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const { available, busy, outsideHours, unknown } = people;
  const cant = [...busy, ...outsideHours];
  const knownCount = available.length + cant.length;
  const total = knownCount + unknown.length;
  const big = total > LISTED_AT_MOST;

  const chip = (person: Person, dot: StatusMeaning, isUnknown = false) =>
    isUnknown ? (
      <Pill key={person.id} dot={dot}>
        {person.name}
      </Pill>
    ) : (
      <button
        key={person.id}
        type="button"
        onMouseEnter={() => onPoint(person.id)}
        onMouseLeave={() => onPoint(null)}
        onFocus={() => onPoint(person.id)}
        onBlur={() => onPoint(null)}
        className={cn(
          "rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          pointedId === person.id && "ring-1 ring-os-muted",
        )}
      >
        <Pill dot={dot}>{person.name}</Pill>
      </button>
    );

  const groups: Group[] = (
    [
      { label: "Busy", dot: "stopped", people: busy },
      { label: "Outside working hours", dot: "stopped", people: outsideHours },
      { label: "No linked calendar", dot: "unset", people: unknown, unknown: true },
      picked
        ? { label: "Free", dot: "done", people: available }
        : { label: "Linked calendar", dot: "unset", people: available },
    ] satisfies Group[]
  ).filter((g) => g.people.length > 0);

  const list = (
    <div className="flex flex-col gap-3">
      {groups.map((g) => (
        <div key={g.label} role="group" aria-label={g.label} className="flex flex-col gap-1.5">
          <span className="text-xs font-semibold text-muted-foreground">
            {g.label}, {g.people.length}
          </span>
          <div className="flex flex-wrap gap-1.5">{g.people.map((p) => chip(p, g.dot, g.unknown))}</div>
        </div>
      ))}
    </div>
  );

  if (!big) {
    return (
      <div className="mt-4 flex flex-col gap-3">
        {!picked && <span className="text-sm text-muted-foreground">Pick a time to see who&apos;s free</span>}
        {list}
      </div>
    );
  }

  const noCalendar = unknown.length > 0 && `${unknown.length} with no linked calendar`;
  return (
    <div className="mt-4 flex flex-col gap-3">
      <div className="flex min-h-control flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
        {picked && knownCount > 0 ? (
          <>
            <span className="mr-1.5 font-semibold text-foreground">
              {available.length} of {knownCount} free
            </span>
            {!showAll && cant.slice(0, NAMES_SHOWN).map((p) => chip(p, "stopped"))}
            {!showAll && cant.length > NAMES_SHOWN && <span>+{cant.length - NAMES_SHOWN}</span>}
            {noCalendar && <span className="ml-1.5">{noCalendar}</span>}
          </>
        ) : (
          <span>{[`${total} people`, noCalendar].filter(Boolean).join(", ")}</span>
        )}
        <Button variant="ghost" className="ml-auto" aria-expanded={showAll} onClick={() => setShowAll((on) => !on)}>
          {showAll ? "Show fewer" : "Show everyone"}
          <ChevronDown className={cn("transition-transform", showAll && "rotate-180")} aria-hidden />
        </Button>
      </div>
      {showAll && list}
    </div>
  );
}
