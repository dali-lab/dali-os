// Post-cycle waitlist management.
//
// The cycle-running flow puts applicants on the waitlist via the Final delibs
// kanban — each waitlisted DomainApplication gets a Released Decision with
// type=Waitlisted and a positional `waitlistRank`. This module is what happens
// *after* the cycle closes: Core needs to view everyone still waitlisted across
// all cycles, accept someone off the list when a spot opens, or remove someone
// who's no longer relevant.
//
// Two rules worth knowing before reading this file:
//
//  1. Decisions are append-only — except `waitlistRank`. When the active
//     waitlist shifts (someone accepted or removed, or Core reorders it), we
//     MUTATE the rank field on the existing Released Waitlisted Decision rows.
//     The append-only invariant on every other field still holds. Ranks form
//     one order per domain across cycles: each cycle's delibs numbers from #1,
//     so a new cycle can tie an old one until Core reorders (`reorderWaitlist`).
//
//  2. An "active" waitlist entry means the *latest Released Decision* for that
//     DomainApplication has type=Waitlisted. Once we append a new
//     Accepted/Rejected Released Decision, the previous Waitlisted entry
//     becomes inactive automatically because the latest-released record wins.

import { renderSlotMail } from "~/hiring/lib/slot-mail.server";
import { prisma } from "~/lib/db.server";
import { resolvePhotoUrl } from "~/lib/photo";
import type { CycleApplicants } from "~/generated/prisma/enums";
import { decisionSlot, CONTINUED_INTEREST_SLOT } from "~/hiring/lib/email-variables";
import { logAuditEvent } from "~/lib/audit";
import { enqueueOutbound, drainNow } from "~/lib/outbound.server";
import { emit, memberActor, withEvents } from "~/lib/events/emit.server";
import { recordCycleStatus } from "~/hiring/lib/cycle-status.server";
import { applicantGroup } from "~/hiring/lib/applicant-groups.server";
import {
  closeOtherOpenApplications,
  enqueueApplicantMail,
  notifyDecisionInApp,
  provisioningForAudit,
  runAcceptEffects,
} from "~/hiring/lib/decisions.server";
import type { Prisma } from "~/generated/prisma/client";
import {
  credentialTokensProblem,
  decisionEmailVars,
  decisionEmailVarsProblem,
} from "~/hiring/lib/decision-email-vars";
import { getHiringEmail } from "~/hiring/lib/hiring-emails.server";
import { compactRanks } from "~/hiring/lib/waitlist";
import { startTermCodeFor } from "~/hiring/lib/start-terms.server";
import { effectiveStartTermId } from "~/hiring/lib/start-terms";

// ─── List ────────────────────────────────────────────────────────────────────

export interface WaitlistEntry {
  domainApplicationId: string;
  decisionId: string;
  rank: number;
  savedRank: number | null;
  waitlistedAt: Date;
  applicant: {
    userId: string;
    firstName: string | null;
    lastName: string | null;
    dartmouthEmail: string | null;
    photoUrl: string | null;
  };
  domain: {
    id: string;
    name: string;
    displayName: string | null;
  };
  cycle: {
    id: string;
    name: string;
    applicants: CycleApplicants;
    status: string;
  };
  startTermId: string | null;
}

/**
 * Returns every DomainApplication whose latest Released Decision is
 * Waitlisted, optionally restricted to one cycle. Sorted by domain
 * (display name) then ascending rank.
 */
export async function listActiveWaitlistEntries(opts?: {
  cycleId?: string;
  domainId?: string;
}): Promise<WaitlistEntry[]> {
  // Pull candidates that have *any* released waitlisted decision; then filter
  // app-side to those where the LATEST released decision is still Waitlisted
  // (i.e. not superseded by a later Accept or Reject).
  const candidates = await prisma.domainApplication.findMany({
    where: {
      decisions: { some: { stage: "Released", type: "Waitlisted" } },
      ...(opts?.domainId ? { domainId: opts.domainId } : {}),
    },
    include: {
      domain: {
        select: { id: true, name: true, displayName: true },
      },
      decisions: {
        where: { stage: "Released" },
        orderBy: { createdAt: "desc" },
        take: 1,
      },
      application: {
        select: {
          applicationCycleId: true,
          startTermId: true,
          user: {
            select: {
              id: true,
              firstName: true,
              lastName: true,
              dartmouthEmail: true,
              photoUrl: true,
            },
          },
          applicationCycle: {
            select: {
              id: true,
              name: true,
              applicants: true,
              termId: true,
              startTermIds: true,
              statusUpdates: {
                orderBy: { createdAt: "desc" },
                take: 1,
                select: { newStatus: true },
              },
            },
          },
        },
      },
    },
  });

  const entries: WaitlistEntry[] = [];
  for (const da of candidates) {
    const latest = da.decisions[0];
    if (!latest || latest.type !== "Waitlisted") continue;
    entries.push({
      domainApplicationId: da.id,
      decisionId: latest.id,
      rank: latest.waitlistRank ?? 0,
      savedRank: latest.waitlistRank,
      waitlistedAt: latest.createdAt,
      applicant: {
        userId: da.application.user.id,
        firstName: da.application.user.firstName,
        lastName: da.application.user.lastName,
        dartmouthEmail: da.application.user.dartmouthEmail,
        photoUrl: await resolvePhotoUrl(da.application.user.photoUrl),
      },
      domain: {
        id: da.domain.id,
        name: da.domain.name,
        displayName: da.domain.displayName,
      },
      cycle: {
        id: da.application.applicationCycle.id,
        name: da.application.applicationCycle.name,
        applicants: da.application.applicationCycle.applicants,
        status:
          da.application.applicationCycle.statusUpdates[0]?.newStatus ??
          "Draft",
      },
      startTermId: effectiveStartTermId(da.application, da.application.applicationCycle),
    });
  }

  rankUnranked(entries);
  entries.sort((a, b) => {
    const ad = a.domain.displayName ?? a.domain.name;
    const bd = b.domain.displayName ?? b.domain.name;
    if (ad !== bd) return ad.localeCompare(bd);
    return a.rank - b.rank;
  });
  // Filtered last: an unranked spot depends on the domain's whole list.
  return opts?.cycleId ? entries.filter((e) => e.cycle.id === opts.cycleId) : entries;
}

function rankUnranked(entries: WaitlistEntry[]): void {
  const last = new Map<string, number>();
  for (const e of entries) {
    last.set(e.domain.id, Math.max(last.get(e.domain.id) ?? 0, e.savedRank ?? 0));
  }
  const unranked = entries
    .filter((e) => e.savedRank === null)
    .sort((a, b) => a.waitlistedAt.getTime() - b.waitlistedAt.getTime());
  for (const e of unranked) {
    e.rank = last.get(e.domain.id)! + 1;
    last.set(e.domain.id, e.rank);
  }
}

// ─── Shared rank shift ───────────────────────────────────────────────────────

/**
 * Close the gap someone left in a domain's waitlist: re-number every active
 * Waitlisted Released Decision in the domain, across cycles, with
 * `compactRanks` so the order holds and unresolved ties stay tied.
 *
 * Mutating waitlistRank in place is the one carve-out from the Decision
 * append-only invariant. See file header. We constrain by `id` to the latest
 * Released Decision for each DomainApplication so we don't touch historical
 * superseded rows.
 */
async function compactDomainRanks(
  tx: Prisma.TransactionClient,
  domainId: string,
): Promise<void> {
  const candidates = await tx.domainApplication.findMany({
    where: {
      domainId,
      decisions: { some: { stage: "Released", type: "Waitlisted" } },
    },
    select: {
      decisions: {
        where: { stage: "Released" },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { id: true, type: true, waitlistRank: true },
      },
    },
  });

  const ranked: Array<{ id: string; rank: number }> = [];
  for (const da of candidates) {
    const latest = da.decisions[0];
    if (!latest || latest.type !== "Waitlisted") continue;
    if (latest.waitlistRank == null) continue;
    ranked.push({ id: latest.id, rank: latest.waitlistRank });
  }

  const next = compactRanks(ranked.map((r) => r.rank));
  // updateMany can't do row-specific values, so we batch one-shot updates.
  for (const [i, r] of ranked.entries()) {
    if (next[i] === r.rank) continue;
    await tx.decision.update({
      where: { id: r.id },
      data: { waitlistRank: next[i] },
    });
  }
}

async function currentCycleStatus(
  tx: Prisma.TransactionClient,
  cycleId: string,
): Promise<string> {
  const last = await tx.applicationCycleStatusUpdate.findFirst({
    where: { applicationCycleId: cycleId },
    orderBy: { createdAt: "desc" },
    select: { newStatus: true },
  });
  return last?.newStatus ?? "Draft";
}

// ─── Accept off waitlist ─────────────────────────────────────────────────────

export type AcceptResult =
  | { ok: true; releasedDecisionId: string; cycleReopened: boolean }
  | {
      ok: false;
      reason:
        | "not-found"
        | "not-waitlisted"
        | "no-email-binding"
        | "email-vars"
        | "no-domain";
      message: string;
    };

/**
 * Accept someone off the waitlist:
 *  1. If the cycle is Completed, force-transition it back to UnderReview so a
 *     new Released Decision still belongs to a live cycle.
 *  2. Append a new Released Decision (type=Accepted) on the same
 *     DomainApplication. Re-uses the same side-effects as the standard
 *     release flow: promoteToMember, provisionNewMember, sendWelcome,
 *     templated email send.
 *  3. Close the gap in the domain's waitlist ranks.
 *  4. Re-complete the cycle if we reopened it in step 1.
 *
 * Per design: this is Core-only. The caller is responsible for permission
 * checking; this function just performs the action.
 */
export type WaitlistAcceptSource = "waitlists" | "staffing";

class AlreadyResolvedError extends Error {}

export async function acceptFromWaitlist(args: {
  domainApplicationId: string;
  actorId: string;
  request: Request;
  source?: WaitlistAcceptSource;
}): Promise<AcceptResult> {
  const { domainApplicationId, actorId, request } = args;
  const source = args.source ?? "waitlists";

  const da = await prisma.domainApplication.findUnique({
    where: { id: domainApplicationId },
    include: {
      domain: { select: { id: true, name: true, displayName: true } },
      application: {
        select: {
          id: true,
          applicationCycleId: true,
          userId: true,
          user: {
            select: { firstName: true, dartmouthEmail: true, daliEmail: true, netId: true },
          },
          startTermId: true,
          startTerm: { select: { code: true } },
          applicationCycle: {
            select: {
              applicants: true,
              offerRespondBy: true,
              waitlistRespondBy: true,
              termId: true,
              startTermIds: true,
              term: { select: { code: true } },
            },
          },
        },
      },
      decisions: {
        where: { stage: "Released" },
        orderBy: { createdAt: "desc" },
        take: 1,
      },
    },
  });

  if (!da) {
    return { ok: false, reason: "not-found", message: "Domain application not found." };
  }
  if (!da.domain) {
    return { ok: false, reason: "no-domain", message: "Domain application has no linked domain." };
  }
  const latest = da.decisions[0];
  if (!latest || latest.type !== "Waitlisted") {
    return {
      ok: false,
      reason: "not-waitlisted",
      message: "Applicant is not currently on the waitlist.",
    };
  }

  const cycleId = da.application.applicationCycleId;
  const binding = await getHiringEmail(decisionSlot("Accepted"));
  if (!binding) {
    return {
      ok: false,
      reason: "no-email-binding",
      message:
        "There's no Accepted email yet. Write one on a cycle's Setup tab before accepting off the waitlist.",
    };
  }

  const cycle = da.application.applicationCycle;
  const emailDates = {
    startTermCode: await startTermCodeFor(da.application, cycle),
    offersStartTerms: cycle.startTermIds.length > 0,
    offerRespondBy: cycle?.offerRespondBy ?? null,
    waitlistRespondBy: cycle?.waitlistRespondBy ?? null,
  };
  const problem =
    decisionEmailVarsProblem("Accepted", emailDates, [binding.subject, binding.body]) ??
    credentialTokensProblem([binding.body]);
  if (problem) return { ok: false, reason: "email-vars", message: problem };
  const dateVars = decisionEmailVars("Accepted", emailDates);

  const cycleStatusBefore = await currentCycleStatus(prisma, cycleId);
  const reopened = cycleStatusBefore === "Completed";

  let released;
  try {
    released = await withEvents(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "DomainApplication" WHERE "id" = ${domainApplicationId} FOR UPDATE`;
      const current = await tx.decision.findFirst({
        where: { domainApplicationId, stage: "Released" },
        orderBy: { createdAt: "desc" },
        select: { id: true },
      });
      if (current?.id !== latest.id) throw new AlreadyResolvedError();

      if (reopened) {
        await recordCycleStatus(tx, { cycleId, newStatus: "UnderReview", userId: actorId, request });
      }

      const rel = await tx.decision.create({
        data: {
          domainApplicationId: domainApplicationId,
          type: "Accepted",
          stage: "Released",
          madeById: actorId,
          notes: "Accepted off the waitlist.",
          parentDecisionId: latest.id,
        },
      });

      await compactDomainRanks(tx, da.domain.id);
      await closeOtherOpenApplications(tx, {
        applicationId: da.application.id,
        domainApplicationId,
      });

      if (reopened) {
        await recordCycleStatus(tx, { cycleId, newStatus: "Completed", userId: actorId, request });
      }

      await emit(tx, {
        type: "hiring.waitlist.accepted",
        entityId: rel.id,
        actor: memberActor(actorId),
        data: {
          cycleId,
          domainApplicationId,
          decisionType: "Accepted",
          parentDecisionId: latest.id,
          domainId: da.domain.id,
          acceptedFromRank: latest.waitlistRank ?? undefined,
          cycleReopened: reopened,
        },
        auditMetadata: { decisionId: rel.id },
        request,
      });

      return rel;
    });
  } catch (err) {
    if (err instanceof AlreadyResolvedError) {
      return {
        ok: false,
        reason: "not-waitlisted",
        message: "Someone already accepted or removed them from the waitlist.",
      };
    }
    throw err;
  }

  const u = da.application.user;
  const config = applicantGroup(cycle.applicants, cycleId);
  const { auditMeta, provision: provisionResult } = await runAcceptEffects({
    config,
    ctx: {
      userId: da.application.userId,
      actorId,
      domainId: da.domain.id,
      firstName: u?.firstName ?? "",
      candidateEmail: u?.dartmouthEmail ?? (u?.netId ? `${u.netId}@dartmouth.edu` : null),
    },
    label: "waitlist accept",
  });

  const mail = await enqueueApplicantMail({
    slot: decisionSlot("Accepted"),
    binding,
    user: u,
    userId: da.application.userId,
    domainName: da.domain.name ?? da.domain.displayName ?? "",
    dateVars,
    provision: provisionResult,
    accepted: true,
    dedupKey: `hiring.waitlist.accept:${domainApplicationId}`,
    eventType: "hiring.waitlist.accept",
    label: "waitlist accept",
  });

  const inAppNotified = await notifyDecisionInApp({
    config,
    decisionType: "Accepted",
    applicantId: da.application.userId,
    actorId,
  });

  await logAuditEvent({
    action: "waitlist.accept.effects",
    userId: actorId,
    targetId: released.id,
    metadata: {
      decisionId: released.id,
      source,
      emailSent: mail.sent,
      inAppNotified,
      provisioning: provisioningForAudit(provisionResult),
      ...auditMeta,
    },
    request,
  });

  await drainNow([mail.id]);

  return { ok: true, releasedDecisionId: released.id, cycleReopened: reopened };
}

// ─── Remove from waitlist ────────────────────────────────────────────────────

export type RemoveResult =
  | { ok: true; releasedDecisionId: string; emailSent: boolean }
  | {
      ok: false;
      reason: "not-found" | "not-waitlisted" | "no-domain";
      message: string;
    };

/**
 * Take someone off the waitlist without accepting them. Appends a Released
 * Decision with type=Rejected (per design: the trade-off is that this looks
 * identical to "rejected during cycle" in pure-history views — but the prior
 * Waitlisted Released row remains in the lineage if anyone needs to dig).
 *
 * A Students-cycle applicant gets the continued interest email, inviting them
 * to reapply with this application (continued-interest.server.ts). Member
 * cycles stay silent: there is nothing to reapply to that way.
 */
export async function removeFromWaitlist(args: {
  domainApplicationId: string;
  actorId: string;
  request: Request;
}): Promise<RemoveResult> {
  const { domainApplicationId, actorId, request } = args;

  const da = await prisma.domainApplication.findUnique({
    where: { id: domainApplicationId },
    include: {
      domain: { select: { id: true, name: true, displayName: true } },
      application: {
        select: {
          applicationCycleId: true,
          userId: true,
          applicationCycle: { select: { applicants: true } },
          user: { select: { firstName: true, dartmouthEmail: true, netId: true } },
        },
      },
      decisions: {
        where: { stage: "Released" },
        orderBy: { createdAt: "desc" },
        take: 1,
      },
    },
  });
  if (!da) {
    return { ok: false, reason: "not-found", message: "Domain application not found." };
  }
  if (!da.domain) {
    return { ok: false, reason: "no-domain", message: "Domain application has no linked domain." };
  }
  const latest = da.decisions[0];
  if (!latest || latest.type !== "Waitlisted") {
    return {
      ok: false,
      reason: "not-waitlisted",
      message: "Applicant is not currently on the waitlist.",
    };
  }

  const cycleId = da.application.applicationCycleId;

  const released = await withEvents(async (tx) => {
    const rel = await tx.decision.create({
      data: {
        domainApplicationId,
        type: "Rejected",
        stage: "Released",
        madeById: actorId,
        notes: "Removed from the waitlist.",
        parentDecisionId: latest.id,
      },
    });
    await compactDomainRanks(tx, da.domain.id);
    await emit(tx, {
      type: "hiring.waitlist.removed",
      entityId: rel.id,
      actor: memberActor(actorId),
      data: {
        cycleId,
        domainApplicationId,
        decisionType: "Rejected",
        parentDecisionId: latest.id,
        domainId: da.domain.id,
        removedFromRank: latest.waitlistRank ?? undefined,
      },
      auditMetadata: { decisionId: rel.id },
      request,
    });
    return rel;
  });

  // Best-effort, after the transaction: a mail blip must not put them back on
  // the waitlist.
  let emailId: string | null = null;
  let emailSent = false;
  if (da.application.applicationCycle.applicants === "Students") {
    try {
      const user = da.application.user;
      const to = user.dartmouthEmail ?? (user.netId ? `${user.netId}@dartmouth.edu` : null);
      const template = await getHiringEmail(CONTINUED_INTEREST_SLOT);
      if (to && template) {
        const rendered = renderSlotMail(CONTINUED_INTEREST_SLOT, template, {
          firstName: user.firstName,
          domain: da.domain.name ?? da.domain.displayName ?? "",
        });
        const { id, deduped } = await enqueueOutbound({
          channel: "email",
          purpose: "Hiring",
          dedupKey: `hiring.waitlist.remove:${released.id}`,
          target: to,
          recipientUserId: da.application.userId,
          subject: rendered.subject,
          bodyHtml: rendered.html,
          bodyText: rendered.text,
          eventType: "hiring.waitlist.remove",
        });
        emailId = id;
        emailSent = !deduped;
      }
    } catch (err) {
      console.error("waitlist remove: email send failed:", err);
    }
  }

  await logAuditEvent({
    action: "waitlist.remove.effects",
    userId: actorId,
    targetId: released.id,
    metadata: { decisionId: released.id, emailSent },
    request,
  });

  await drainNow([emailId]);

  return { ok: true, releasedDecisionId: released.id, emailSent };
}

// ─── Reorder ─────────────────────────────────────────────────────────────────

export type ReorderResult =
  | { ok: true }
  | { ok: false; reason: "stale"; message: string };

/**
 * Set a domain's waitlist order explicitly: `order` lists its active entries
 * top to bottom and each gets rank 1..N. This is how Core resolves ties
 * between cycles. `visible` narrows the entries the caller may see (Lab
 * members cycles are Admin-only); hidden entries keep their ranks.
 */
export async function reorderWaitlist(args: {
  domainId: string;
  order: string[];
  visible: (entry: WaitlistEntry) => boolean;
  actorId: string;
  request: Request;
}): Promise<ReorderResult> {
  const { domainId, order, visible, actorId, request } = args;

  const entries = (await listActiveWaitlistEntries({ domainId })).filter(visible);
  const byId = new Map(entries.map((e) => [e.domainApplicationId, e]));
  if (
    order.length !== entries.length ||
    new Set(order).size !== order.length ||
    !order.every((id) => byId.has(id))
  ) {
    return {
      ok: false,
      reason: "stale",
      message: "This waitlist changed since you loaded it. Refresh and try again.",
    };
  }

  await withEvents(async (tx) => {
    for (const [i, id] of order.entries()) {
      const entry = byId.get(id)!;
      if (entry.savedRank === i + 1) continue;
      await tx.decision.update({
        where: { id: entry.decisionId },
        data: { waitlistRank: i + 1 },
      });
    }
    await emit(tx, {
      type: "hiring.waitlist.reordered",
      entityId: domainId,
      actor: memberActor(actorId),
      data: { domainId, order },
      auditMetadata: {
        before: entries.map((e) => ({ domainApplicationId: e.domainApplicationId, rank: e.savedRank })),
      },
      request,
    });
  });

  return { ok: true };
}
