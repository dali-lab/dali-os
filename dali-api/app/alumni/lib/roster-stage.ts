export const ROSTER_STAGES = ["notInvited", "invited", "linkExpired", "signedIn", "onboarded"] as const;
export type RosterStage = (typeof ROSTER_STAGES)[number];

export const ROSTER_STAGE_LABELS: Record<RosterStage, string> = {
  notInvited: "Not invited",
  invited: "Invited",
  linkExpired: "Link expired",
  signedIn: "Signed in",
  onboarded: "Onboarded",
};

export type StageInvite = { createdAt: Date; usedAt: Date | null; expiresAt: Date };

export type StageInput = {
  alumniOnboardedAt: Date | null;
  lastActiveAt: Date | null;
  invites: readonly StageInvite[];
  now: Date;
};

export function deriveRosterStage({ alumniOnboardedAt, lastActiveAt, invites, now }: StageInput): RosterStage {
  if (alumniOnboardedAt) return "onboarded";
  if (invites.length === 0) return "notInvited";

  const byCreated = [...invites].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const earliest = byCreated[0]!;
  const latest = byCreated[byCreated.length - 1]!;
  const usedAnInvite = invites.some((i) => i.usedAt);
  const activeAfterInvite = !!lastActiveAt && lastActiveAt.getTime() > earliest.createdAt.getTime();
  if (usedAnInvite || activeAfterInvite) return "signedIn";

  return latest.expiresAt.getTime() <= now.getTime() ? "linkExpired" : "invited";
}

export function stageNeedsNewLink(stage: RosterStage): boolean {
  return stage === "linkExpired" || stage === "signedIn";
}

export function stageCanBeInvited(stage: RosterStage): boolean {
  return stage === "notInvited";
}

export function stageCounts(stages: readonly RosterStage[]): Record<RosterStage, number> {
  const counts = Object.fromEntries(ROSTER_STAGES.map((s) => [s, 0])) as Record<RosterStage, number>;
  for (const s of stages) counts[s] += 1;
  return counts;
}

const STAGE_EMPTY_PHRASES: Record<RosterStage, string> = {
  notInvited: "No alumni who haven't been invited",
  invited: "No invited alumni",
  linkExpired: "No alumni with expired links",
  signedIn: "No alumni who signed in",
  onboarded: "No onboarded alumni",
};

export function rosterNoMatchTitle(stage: RosterStage | null, query: string): string {
  const q = query.trim();
  if (!stage) return q ? `No alumni match “${q}”` : "No alumni match these filters";
  const base = STAGE_EMPTY_PHRASES[stage];
  return q ? `${base} match “${q}”` : base;
}
