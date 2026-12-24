import type { StatusMeaning } from "~/lib/status-meaning";
import { termCodeLabel } from "~/lib/display";
import { labWeeks, utcDayMs } from "~/lib/lab-weeks.shared";
import type { PartnerStage } from "./partner-application";

const TZ = "America/New_York";

export function formatDay(iso: string | Date): string {
  return new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: TZ,
  });
}

// A value at exactly 00:00 UTC is a calendar day (milestone and term dates), not an instant.
export function formatShortDay(iso: string | Date): string {
  const d = new Date(iso);
  const calendarDay = d.getTime() % 86_400_000 === 0;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: calendarDay ? "UTC" : TZ });
}

export function formatMeetingWhen(iso: string | Date): string {
  const d = new Date(iso);
  const day = d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: TZ });
  const time = d
    .toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: TZ })
    .replace(" AM", " am")
    .replace(" PM", " pm");
  return `${day}, ${time}`;
}

export function formatCents(cents: number): string {
  return (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
}

export type WaitingItem = {
  key: string;
  kind: "sow" | "contract" | "survey";
  title: string;
  detail: string;
  href: string;
  actionLabel: string;
};

export type ApplicationStatusInput = {
  stage: PartnerStage;
  sowState: "Draft" | "Shared" | "Accepted";
  resultingProjectId: string | null;
  nextMeetingAt: string | null;
};

export function applicationStatusPhrase(a: ApplicationStatusInput): string {
  if (a.stage === "Rejected") return "Not selected";
  if (a.resultingProjectId) return "Project started";
  if (a.sowState === "Shared") return "Statement of work ready";
  if (a.nextMeetingAt) return `Meeting ${formatMeetingWhen(a.nextMeetingAt)}`;
  if (a.sowState === "Accepted") return "Statement of work approved";
  switch (a.stage) {
    case "Interview":
      return "Meeting being arranged";
    case "Deciding":
      return "Under review";
    case "Accepted":
      return "Accepted";
    default:
      return "Received";
  }
}

export function applicationByline(input: {
  submittedBy: string;
  createdAt: string | Date;
  termCodes: string[];
}): string {
  const base = `Submitted by ${input.submittedBy} on ${formatDay(input.createdAt)}`;
  if (input.termCodes.length === 0) return base;
  return `${base} · for ${input.termCodes.map(termCodeLabel).join(", ")}`;
}

export type CardTerm = { code: string; startMs: number; endMs: number };

export function currentCardTerm<T extends CardTerm>(terms: T[], now: Date): T | null {
  const today = utcDayMs(now.getTime());
  return terms.find((t) => utcDayMs(t.startMs) <= today && today <= utcDayMs(t.endMs)) ?? null;
}

export function termWeekLabel(term: CardTerm, now: Date): string {
  const weeks = labWeeks(term).filter((w) => w.week >= 1);
  const day = utcDayMs(now.getTime());
  const current = weeks.find((w) => day >= w.startMs && day <= w.endMs);
  const name = termCodeLabel(term.code);
  if (!current || weeks.length === 0) return name;
  return `${name} · Week ${current.week} of ${weeks.length}`;
}

export function nextMilestone<T extends { endsOn: number }>(milestones: T[], now: Date): T | null {
  const today = utcDayMs(now.getTime());
  return (
    [...milestones].sort((a, b) => a.endsOn - b.endsOn).find((m) => utcDayMs(m.endsOn) >= today) ?? null
  );
}

export function endedLine(input: { termCodes: string[]; endedAt: string | Date }): string {
  const ended = `ended ${formatDay(input.endedAt)}`;
  const codes = input.termCodes;
  if (codes.length === 0) return ended.charAt(0).toUpperCase() + ended.slice(1);
  const first = termCodeLabel(codes[0]!);
  const last = termCodeLabel(codes[codes.length - 1]!);
  const span = first === last ? first : `${first} to ${last}`;
  return `${span} · ${ended}`;
}

export function sowAgreementLabel(
  sowState: "Draft" | "Shared" | "Accepted",
  editedSinceApproval: boolean,
): string | null {
  if (sowState === "Draft") return null;
  if (sowState === "Shared") return "Ready for review";
  return editedSinceApproval ? "Changed since approval" : "Approved";
}

export function milestoneLine(
  milestone: { title: string; startsOn: number } | null,
  now: Date,
): string | null {
  if (!milestone) return null;
  if (utcDayMs(milestone.startsOn) <= utcDayMs(now.getTime())) return `Next: ${milestone.title} this week`;
  return `Next: ${milestone.title} on ${formatShortDay(new Date(milestone.startsOn))}`;
}

export const STAGE_TONE: Record<PartnerStage, StatusMeaning> = {
  Backlog: "unset",
  New: "active",
  Interview: "queued",
  Deciding: "waiting",
  Accepted: "done",
  Rejected: "stopped",
};
