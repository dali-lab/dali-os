import { fullName } from "~/lib/display";
import { alumContactAddress, isDartmouthAddress, loadAlumni, type AlumRecord } from "./alumni-invite-batch.server";
import type { RosterRow } from "./roster-rows";

const iso = (d: Date | null | undefined) => d?.toISOString() ?? null;

export function buildRosterRow(a: AlumRecord): RosterRow {
  const latest = a.invites[a.invites.length - 1] ?? null;
  const contactEmail = alumContactAddress({
    email: a.email,
    daliEmail: a.daliEmail,
    personalEmail: a.personalEmail,
    alumniOnboardedAt: a.alumniOnboardedAt,
    hasUsedInvite: a.invites.some((i) => i.usedAt),
  });
  return {
    id: a.id,
    name: fullName(a),
    classYear: a.classYear,
    city: a.currentLocationCity ?? null,
    stage: a.stage,
    contactEmail,
    dartmouthOnly: isDartmouthAddress(contactEmail),
    batch: latest?.batch ?? null,
    inviteSentAt: iso(latest?.createdAt),
    inviteUsedAt: iso(latest?.usedAt),
    inviteExpiresAt: iso(latest?.expiresAt),
    lastActiveAt: iso(a.lastActiveAt),
  };
}

export async function loadRosterRows(now: Date = new Date()): Promise<RosterRow[]> {
  return (await loadAlumni({ now })).map(buildRosterRow);
}
