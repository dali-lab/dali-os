// Authoritative lab-membership status — stored on User.membershipStatus and
// recomputed only at transitions (term rollover, login, mutation), never
// derived per request. See alumni_status_plan.md.
//
// The resolver reads NO engagement tables (ProjectAssignment, ExternalMentor,
// StaffingMentorRole, …): status is a fact about the person's enrollment /
// graduation, not their current assignments. An alumnus who mentors a project
// is still Alumni, and the algorithm is immune to churn in the staffing schema.

import type { MembershipStatus } from "~/generated/prisma/client";
import { prisma } from "~/lib/db.server";
import { SYSTEM, afterCommit, emit, withEventsTx, type EventTx } from "~/lib/events/emit.server";
import { invalidateLayoutCache } from "~/lib/layout-cache.server";
import {
  refreshDartmouthSignals,
  type RefreshOptions,
} from "~/lib/dartmouth-refresh.server";
import { isGraduateProgramClass } from "~/lib/dartmouth-people";
import { CORE_ONLY_EVENT_TYPES } from "~/lib/notification-events";

// Dartmouth Commencement is mid-June. June 15 is the conservative cutoff for
// treating a classYear as graduated in the no-API fallback path.
export function commencementDate(classYear: number): Date {
  return new Date(classYear, 5, 15); // month is 0-indexed; 5 = June
}

export type StatusInputs = {
  membershipStatusOverride: MembershipStatus | null;
  graduatedAt: Date | null;
  classYear: number | null;
  dartmouthIsAlum: boolean | null;
  dartmouthIsStudent: boolean | null;
  dartmouthAffiliation: string | null;
  dartmouthDepartmentClass: string | null;
};

/**
 * Pure resolver: map a member's inputs to their status. Ordered so the
 * strongest, most authoritative signal wins.
 *
 *   override             → the manual pin (BE dual-degree, staff, corrections)
 *   Student in grad pgm  → Active  (enrolled Thayer/Guarini/Geisel/Tuck; the
 *                                   "Alum" they also carry is a prior degree)
 *   Alum / IDM ALUMNI    → Alumni  (degree conferred)
 *   graduatedAt < now    → Alumni  (off-cycle / manual)
 *   Student (¬Alum)      → Active  (+1 guard: genuinely enrolled, beats classYear)
 *   classYear past       → Alumni  (no-API fallback)
 *   else                 → Active
 */
export function resolveMembershipStatus(
  u: StatusInputs,
  now: Date,
): MembershipStatus {
  if (u.membershipStatusOverride != null) return u.membershipStatusOverride;

  // A currently-enrolled graduate/professional student (Thayer/Guarini/Geisel/
  // Tuck — a program-code department_class, not an undergrad class year) is
  // Active even though they carry "Alum" from a PRIOR Dartmouth degree: their
  // enrollment is current, the Alum tag is historical. Must precede the
  // Alum/ALUMNI check, which would otherwise graduate them. Guarded on the IDM
  // code not yet being "ALUMNI" — that flip is the authoritative "has left
  // Dartmouth entirely" signal and still wins.
  if (
    u.dartmouthIsStudent === true &&
    u.dartmouthAffiliation !== "ALUMNI" &&
    isGraduateProgramClass(u.dartmouthDepartmentClass)
  ) {
    return "Active";
  }

  if (u.dartmouthIsAlum === true || u.dartmouthAffiliation === "ALUMNI") {
    return "Alumni";
  }

  if (u.graduatedAt != null && u.graduatedAt < now) return "Alumni";

  // "Student" present without "Alum" is the only reliable currently-enrolled
  // signal. It beats the classYear fallback below — the +1 guard for a member
  // whose class has lapsed but who is genuinely still enrolled.
  if (u.dartmouthIsStudent === true) return "Active";

  if (u.classYear != null && commencementDate(u.classYear) <= now) {
    return "Alumni";
  }

  return "Active";
}

export async function writeMembershipStatus(
  args: { userId: string; from: MembershipStatus | null; to: MembershipStatus; at: Date },
  tx?: EventTx,
): Promise<void> {
  await withEventsTx(tx, async (db) => {
    await db.user.update({
      where: { id: args.userId },
      data: { membershipStatus: args.to, membershipStatusComputedAt: args.at },
    });
    if (args.from === args.to) return;
    afterCommit(() => {
      invalidateLayoutCache("roles", [args.userId]);
      invalidateLayoutCache("gates", [args.userId]);
    });
    if (args.to === "Alumni") {
      await db.notification.updateMany({
        where: { recipientUserId: args.userId, readAt: null, eventType: { in: CORE_ONLY_EVENT_TYPES } },
        data: { readAt: args.at },
      });
    }
    await emit(db, {
      type: "member.membership_status.changed",
      entityId: args.userId,
      actor: SYSTEM,
      data: { from: args.from, to: args.to },
    });
  });
}

/**
 * Recompute and persist a member's stored membershipStatus from its current
 * inputs. Member-only: non-members keep the inert Active default. Writes only
 * when the value changes (or on the first stamp) so the daily sweep stays
 * cheap. Returns the resolved status, or null for a non-member / missing user.
 */
export async function recomputeMembershipStatus(
  userId: string,
): Promise<MembershipStatus | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      membershipStatus: true,
      membershipStatusComputedAt: true,
      membershipStatusOverride: true,
      graduatedAt: true,
      classYear: true,
      dartmouthIsAlum: true,
      dartmouthIsStudent: true,
      dartmouthAffiliation: true,
      dartmouthDepartmentClass: true,
      daliMember: { select: { id: true } },
    },
  });
  if (!user || !user.daliMember) return null;

  const status = resolveMembershipStatus(user, new Date());

  if (
    status !== user.membershipStatus ||
    user.membershipStatusComputedAt == null
  ) {
    await writeMembershipStatus({ userId, from: user.membershipStatus, to: status, at: new Date() });
  }
  return status;
}

export async function syncAndRecomputeMembershipStatus(
  userId: string,
  opts: RefreshOptions = {},
): Promise<boolean> {
  const { swallow = true } = opts;
  try {
    const refreshed = await refreshDartmouthSignals(userId, opts);
    await recomputeMembershipStatus(userId);
    return refreshed;
  } catch (err) {
    if (!swallow) throw err;
    console.warn(`membership-status: sync failed for userId=${userId}: ${err}`);
    return false;
  }
}
