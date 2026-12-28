/** Before the first DALI OS accounts. Membership dates older than this are the first day of a member's first term. */
const DALI_OS_START = new Date("2026-04-01T00:00:00Z");

export type JoinedLab = { at: Date; termOnly: boolean };

/** When someone joined the lab, or null when all we know is the day their record was imported. */
export function joinedLab(member: { createdAt: Date; onboardedAt: Date | null } | null | undefined): JoinedLab | null {
  if (!member) return null;
  if (member.createdAt < DALI_OS_START) return { at: member.createdAt, termOnly: true };
  return member.onboardedAt ? { at: member.onboardedAt, termOnly: false } : null;
}
