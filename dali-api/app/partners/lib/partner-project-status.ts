import { termCodeLabel } from "~/lib/display";
import { formatShortDay, nextMilestone, termWeekLabel, type CardTerm } from "~/partners/lib/partner-home";

export type ProjectContextInput =
  | {
      kind: "live";
      now: Date;
      term: CardTerm | null;
      fallbackTermCode: string | null;
      milestones: { title: string; startsOn: number; endsOn: number }[];
    }
  | { kind: "ended"; termCodes: string[]; endedAt: Date };

export function projectContextLine(input: ProjectContextInput): string | null {
  if (input.kind === "ended") {
    const first = input.termCodes[0] ? termCodeLabel(input.termCodes[0]) : null;
    const lastCode = input.termCodes[input.termCodes.length - 1];
    const last = lastCode ? termCodeLabel(lastCode) : null;
    const span = first && last && first !== last ? `${first} to ${last}` : (last ?? first);
    return [span, `Wrapped up ${formatShortDay(input.endedAt)}`].filter(Boolean).join(" · ");
  }
  const termPart = input.term
    ? termWeekLabel(input.term, input.now)
    : input.fallbackTermCode
      ? termCodeLabel(input.fallbackTermCode)
      : null;
  const next = nextMilestone(input.milestones, input.now);
  const nextPart = next ? `Next: ${next.title} on ${formatShortDay(new Date(next.startsOn))}` : null;
  const parts = [termPart, nextPart].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : null;
}
