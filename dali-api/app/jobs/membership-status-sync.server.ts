// Membership-status sync job. Keeps User.membershipStatus current without any
// per-request derivation. Three phases per run (see alumni_status_plan.md):
//
//   A. Term-rollover sweep — force-refresh Dartmouth signals for active members
//      whose cache predates the latest term to have started, then recompute,
//      oldest cache first so the per-run cap works through everyone.
//   B. Ambiguous re-sync — the small set that looks still-enrolled but whose
//      class has graduated (Active + Student + ¬Alum + classYear lapsed).
//      Re-pulled every run until "Alum" posts: a grace-period grad flips to
//      Alumni the day it lands, a genuine +1 keeps showing Student and stays
//      Active. No timeout, no guess.
//   B2. Grad-program backfill — an enrolled grad/professional student cached as
//      Alumni whose department_class has never been cached (Alumni + Student +
//      null department_class). Introduced when the department_class column was
//      added: term-fresh rows are skipped by A and excluded by B (they ARE
//      Alum), so without this they never pick up the program-code signal that
//      flips them to Active. Self-limiting — once department_class caches they
//      no longer match. Also catches a future alum who returns for grad school.
//   C. DB-only recompute — recompute every member from already-cached signals,
//      applying the formula as the clock advances (classYear / graduatedAt
//      crossings) with no API cost. Also backfills status on first run.
//
// Idempotent + bounded: writes only when a status changes, the API phases are
// capped per run, and force-sync of an already-fresh row is harmless.

import { prisma } from "~/lib/db.server";
import type { JobContext, JobResult } from "~/jobs/registry";
import { jobFailures, type JobFailures } from "~/lib/job-failures.server";
import { readRecentFailures, writeRecentFailures } from "~/lib/job-failure-memory.server";
import { getAppEnv } from "~/lib/app-env";
import { currentTermPhase } from "~/lib/roles";
import {
  resolveMembershipStatus,
  commencementDate,
  syncAndRecomputeMembershipStatus,
  writeMembershipStatus,
} from "~/lib/membership-status.server";

// The classYear whose Commencement has passed as of `now` — a member at or
// below this class has graduated (used to scope the ambiguous set).
function graduatedCohortCutoff(now: Date): number {
  const y = now.getFullYear();
  const postCommencement =
    now.getMonth() > 5 || (now.getMonth() === 5 && now.getDate() >= 15);
  return postCommencement ? y : y - 1;
}

export const MEMBERSHIP_STATUS_SYNC_JOB = "membership-status-sync";
export const REFRESH_RETRY_DAYS = 3;

async function refreshCandidates(now: Date, maxApiPerRun: number, failures: JobFailures): Promise<{ refreshed: number; held: number; attempted: number; failedNow: number }> {
  const recent = await readRecentFailures(MEMBERSHIP_STATUS_SYNC_JOB, now, REFRESH_RETRY_DAYS);
  const held = Object.keys(recent);
  const phase = await currentTermPhase();
  const termStart =
    phase.state === "in-term"
      ? phase.term.startDate
      : phase.state === "break"
        ? phase.previous?.startDate
        : undefined;
  const cutoff = graduatedCohortCutoff(now);

  const candidates = await prisma.user.findMany({
    where: {
      daliMember: { isNot: null },
      netId: { not: null },
      ...(held.length > 0 ? { id: { notIn: held } } : {}),
      OR: [
        // A: never synced, or not synced since this term started.
        { dartmouthPeopleSyncedAt: null },
        ...(termStart ? [{ dartmouthPeopleSyncedAt: { lt: termStart } }] : []),
        // B: ambiguous — looks still-enrolled but class has graduated.
        {
          membershipStatus: "Active" as const,
          dartmouthIsStudent: true,
          NOT: { dartmouthIsAlum: true },
          classYear: { lte: cutoff },
        },
        // B2: enrolled grad student cached as Alumni with no department_class
        // yet — re-pull so the program-code signal lands and they flip to
        // Active. Self-limiting once department_class caches.
        {
          membershipStatus: "Alumni" as const,
          dartmouthIsStudent: true,
          dartmouthDepartmentClass: null,
        },
      ],
    },
    select: { id: true },
    orderBy: { dartmouthPeopleSyncedAt: { sort: "asc", nulls: "first" } },
    take: maxApiPerRun,
  });

  let refreshed = 0;
  const stamp = now.toISOString();
  let failedNow = 0;
  for (const u of candidates) {
    try {
      if (await syncAndRecomputeMembershipStatus(u.id, { force: true, swallow: false })) refreshed++;
    } catch (err) {
      failures.record(`user ${u.id}`, err);
      recent[u.id] = stamp;
      failedNow++;
    }
  }
  if (failedNow > 0) await writeRecentFailures(MEMBERSHIP_STATUS_SYNC_JOB, recent, maxApiPerRun * 5);
  return { refreshed, held: held.length, attempted: candidates.length, failedNow };
}

export async function runMembershipStatusSync({
  now,
  settings,
}: JobContext): Promise<JobResult> {
  const failures = jobFailures(MEMBERSHIP_STATUS_SYNC_JOB);
  const apiConfigured = Boolean(process.env.DARTMOUTH_API_KEY);
  if (!apiConfigured && getAppEnv() === "prod") throw new Error("DARTMOUTH_API_KEY is not set");
  const { refreshed, held, attempted, failedNow } = apiConfigured
    ? await refreshCandidates(now, settings.maxApiPerRun ?? 200, failures)
    : { refreshed: 0, held: 0, attempted: 0, failedNow: 0 };

  // ── Phase C: DB-only recompute of every member (catches time crossings,
  // reconciles, and backfills on first run) ───────────────────────────────
  const members = await prisma.user.findMany({
    where: { daliMember: { isNot: null } },
    select: {
      id: true,
      membershipStatus: true,
      membershipStatusComputedAt: true,
      membershipStatusOverride: true,
      graduatedAt: true,
      classYear: true,
      dartmouthIsAlum: true,
      dartmouthIsStudent: true,
      dartmouthAffiliation: true,
      dartmouthDepartmentClass: true,
    },
  });

  let recomputed = 0;
  for (const m of members) {
    const status = resolveMembershipStatus(m, now);
    if (status !== m.membershipStatus || m.membershipStatusComputedAt == null) {
      try {
        await writeMembershipStatus({ userId: m.id, from: m.membershipStatus, to: status, at: now });
        recomputed++;
      } catch (err) {
        failures.record(`status write ${m.id}`, err);
      }
    }
  }

  if (attempted > 0 && failedNow === attempted) {
    throw new Error(`Every Dartmouth refresh failed (${failedNow}): ${failures.result().errors.join("; ")}`);
  }

  const parts: string[] = [];
  if (!apiConfigured) parts.push("Dartmouth API key not set, recompute only");
  if (refreshed > 0) parts.push(`${refreshed} refreshed`);
  if (held > 0) parts.push(`${held} skipped after a recent failure`);
  if (recomputed > 0) parts.push(`${recomputed} status change(s)`);

  return {
    items: refreshed + recomputed,
    ...failures.result(),
    note: parts.length > 0 ? parts.join("; ") : undefined,
  };
}
