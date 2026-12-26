import { prisma } from "~/lib/db.server";
import { notify } from "~/lib/notify.server";
import { afterCommit, emit, emitMany, memberActor, withEventsTx, MAX_EMIT_MANY, type EventTx } from "~/lib/events/emit.server";
import { grantTeachingCredits, termForDate } from "./ce-credits.server";
import { requestInstructorExitSurveys } from "./feedback.server";
import { lockOffering } from "./apply.server";
import { resolveCertificateTemplateId } from "./certificate-templates.server";
import { isMultiSession, issuesCertificates, type OfferingType } from "~/education/lib/offering-type";
import { APPLICATION_TZ, formatDateShortInZone } from "~/lib/timezone";

// Completion certificates. Pure derived data — the HTML page and PDF are
// generated on demand from the EducationCertificate row; nothing is stored in
// S3, so design fixes apply retroactively. Issued by an explicit instructor/
// Core "close out course" action (not a cron): deterministic, lets attendance
// get fixed first, and idempotent — re-running only issues missing
// certificates.

// Excused absences are forgiven for completion; they still don't earn CE credit.
export function certificateEligibility(args: {
  type: OfferingType;
  totalSessions: number;
  present: number;
  excused: number;
  threshold?: number;
  minSessions?: number | null;
}): boolean {
  if (args.totalSessions === 0) return false;
  if (!isMultiSession(args.type)) return args.present >= 1;
  if (args.minSessions != null) return args.present + args.excused >= args.minSessions;
  const threshold = args.threshold ?? 0.8;
  return (args.present + args.excused) / args.totalSessions >= threshold;
}

export type CloseOutResult =
  | { ok: true; issued: number; alreadyIssued: number; ineligible: number }
  | { error: string; status: number };

export async function closeOutOffering(args: {
  offeringId: string;
  actorId: string;
  // Close-out issues certificates and marks the offering complete. By default we
  // refuse to do that before the offering has finished running (its last session
  // ends in the future), since that's almost always a misfire — the very bug that
  // stranded an offering in "Past offerings" before it happened. Callers that
  // genuinely mean to close an offering early (e.g. a cancellation) pass this.
  allowEarly?: boolean;
  request?: Request;
}, tx?: EventTx): Promise<CloseOutResult> {
  const offering = await prisma.educationOffering.findUnique({
    where: { id: args.offeringId },
    select: {
      id: true,
      title: true,
      type: true,
      status: true,
      startsAt: true,
      registrationOpensAt: true,
      endsAt: true,
      closedOutAt: true,
      completionThreshold: true,
      completionMinSessions: true,
      _count: { select: { sessions: true } },
      applications: {
        where: { status: "Approved" },
        select: {
          id: true,
          attendances: { select: { status: true } },
          certificate: { select: { id: true } },
          applicant: {
            select: {
              id: true,
              firstName: true,
              daliEmail: true,
              dartmouthEmail: true,
              personalEmail: true,
              netId: true,
            },
          },
        },
      },
      instructors: { select: { userId: true } },
    },
  });
  if (!offering) return { error: "Offering not found", status: 404 };

  // Guard: don't complete an offering that hasn't run yet. A null endsAt (no
  // dated sessions) isn't "unfinished" in a way we can prove, so it's allowed.
  if (
    !args.allowEarly &&
    offering.endsAt != null &&
    offering.endsAt.getTime() > Date.now()
  ) {
    return {
      error: `This course runs until ${formatDateShortInZone(offering.endsAt, APPLICATION_TZ)} and hasn't finished yet. Closing it out ${issuesCertificates(offering.type) ? "issues certificates and " : ""}marks it complete, so confirm you want to close it out early.`,
      status: 409,
    };
  }

  const firstCloseOut = offering.closedOutAt === null;
  const totalSessions = offering._count.sessions;

  let alreadyIssued = 0;
  let ineligible = 0;
  const toIssue: {
    applicationId: string;
    applicant: (typeof offering.applications)[number]["applicant"];
  }[] = [];

  // Which template new certificates get stamped with (per-offering binding →
  // lab-wide default → null = built-in design). Resolved once for the batch.
  const certificateTemplateId = await resolveCertificateTemplateId(args.offeringId);
  // Teaching earns a CE credit too — but only on the FIRST close-out, since
  // manual-style rows (sessionId null) have no uniqueness to lean on.
  const term = firstCloseOut
    ? await termForDate(prisma, offering.startsAt ?? offering.registrationOpensAt)
    : null;
  const uncredited = term
    ? await withoutTeachingCredit(offering, offering.instructors.map((i) => i.userId))
    : [];

  for (const application of offering.applications) {
    if (application.certificate) {
      alreadyIssued += 1;
      continue;
    }
    if (!issuesCertificates(offering.type)) continue;
    const present = application.attendances.filter((a) => a.status === "Present").length;
    const excused = application.attendances.filter((a) => a.status === "Excused").length;
    if (!certificateEligibility({ type: offering.type, totalSessions, present, excused, threshold: offering.completionThreshold, minSessions: offering.completionMinSessions })) {
      ineligible += 1;
      continue;
    }
    toIssue.push({ applicationId: application.id, applicant: application.applicant });
  }

  // Grant the credits and stamp closedOutAt atomically under the offering row
  // lock: a concurrent or retried close-out re-reads closedOutAt inside the
  // lock and skips, so instructors can never be double-granted.
  const issuedCertificates = await withEventsTx(tx, async (db) => {
    await lockOffering(db, args.offeringId);
    const actor = memberActor(args.actorId);
    const created: { certificateId: string; applicantId: string; applicant: (typeof toIssue)[number]["applicant"] }[] = [];
    for (const item of toIssue) {
      const certificate = await db.educationCertificate.create({
        data: {
          applicationId: item.applicationId,
          issuedById: args.actorId,
          templateId: certificateTemplateId,
        },
        select: { id: true },
      });
      created.push({ certificateId: certificate.id, applicantId: item.applicant.id, applicant: item.applicant });
    }
    for (let i = 0; i < created.length; i += MAX_EMIT_MANY) {
      await emitMany(
        db,
        created.slice(i, i + MAX_EMIT_MANY).map((c) => ({
          type: "education.certificate.issued" as const,
          entityId: c.certificateId,
          actor,
          data: { offeringId: args.offeringId, userId: c.applicantId },
          request: args.request,
        })),
      );
    }
    if (firstCloseOut) {
      const fresh = await db.educationOffering.findUnique({
        where: { id: args.offeringId },
        select: { closedOutAt: true },
      });
      if (!fresh?.closedOutAt) {
        if (term) {
          await grantTeachingCredits(db, {
            userIds: uncredited,
            termId: term.id,
            offeringId: args.offeringId,
            offeringTitle: offering.title,
            actorId: args.actorId,
            request: args.request,
          });
        }
        await db.educationOffering.update({
          where: { id: args.offeringId },
          data: {
            closedOutAt: new Date(),
            closedOutById: args.actorId,
            // Closing out and archiving are one action: a finished course is
            // hidden from the hub and closed to new applications, which is what
            // Archived means. Reopening puts it back.
            status: "Archived",
          },
        });
      }
    } else if (offering.status !== "Archived") {
      // A re-run of close-out on a course someone re-published: bring the status
      // back in line without touching the original close-out stamp.
      await db.educationOffering.update({
        where: { id: args.offeringId },
        data: { status: "Archived" },
      });
    }
    await emit(db, {
      type: "education.offering.closed_out",
      entityId: args.offeringId,
      actor,
      data: { issued: created.length, alreadyIssued, ineligible, firstCloseOut },
      request: args.request,
    });
    return created;
  });
  const issued = issuedCertificates.length;

  // Notifications + emails after the writes; best-effort. education.certificate
  // defaults to Instant email, matching the old everyone-gets-email behavior.
  afterCommit(() => {
    if (issuedCertificates.length === 0) return;
    void notify({
      eventType: "education.certificate",
      createdByUserId: args.actorId,
      message: {
        vars: { itemTitle: offering.title },
      },
      recipients: issuedCertificates.map((n) => ({
        userId: n.applicantId,
        link: `/education/certificates/${n.certificateId}`,
      })),
    }).catch((err) => {
      console.error("certificate notifications failed", {
        offeringId: args.offeringId,
        error: err instanceof Error ? err.message : String(err),
      });
    });
  });

  // Exit surveys for instructors (deduped inside; no-op without a binding).
  await requestInstructorExitSurveys(args.offeringId).catch((err) => {
    console.error("exit survey fan-out failed", {
      offeringId: args.offeringId,
      error: err instanceof Error ? err.message : String(err),
    });
  });

  return { ok: true, issued, alreadyIssued, ineligible };
}

/**
 * Leaves out instructors this course's earlier close-out already credited. A teaching
 * credit doesn't name its course, so once a course has been reopened, one is taken as
 * its own when someone holds more of them than they have other closed courses by that title.
 */
async function withoutTeachingCredit(offering: { id: string; title: string }, userIds: string[]): Promise<string[]> {
  const reopened = await prisma.auditLog.findFirst({
    where: { action: "education.offering.reopen", targetId: offering.id },
    select: { id: true },
  });
  if (!reopened) return userIds;
  const uncredited: string[] = [];
  for (const userId of new Set(userIds)) {
    const [credits, others] = await Promise.all([
      prisma.cECredit.count({ where: { userId, sessionId: null, reason: `Taught ${offering.title}` } }),
      prisma.educationOffering.count({
        where: { id: { not: offering.id }, title: offering.title, closedOutAt: { not: null }, instructors: { some: { userId } } },
      }),
    ]);
    if (credits <= others) uncredited.push(userId);
  }
  return uncredited;
}

export type ReopenResult = { ok: true } | { error: string; status: number };

/**
 * Reverse a close-out: clears `closedOutAt`/`closedOutById` and un-archives,
 * so the offering leaves the "Past offerings" bucket, is visible again, and
 * can be edited and re-closed later.
 * Certificates and CE credits already issued by the prior close-out are left in
 * place — re-running close-out is idempotent and only issues missing ones — so
 * reopening cleanly undoes an accidental or premature close-out without clawing
 * anything back. No-op if the offering was never closed out.
 */
export async function reopenOffering(args: {
  offeringId: string;
  actorId: string;
  request?: Request;
}, tx?: EventTx): Promise<ReopenResult> {
  const offering = await prisma.educationOffering.findUnique({
    where: { id: args.offeringId },
    select: { id: true, status: true, closedOutAt: true },
  });
  if (!offering) return { error: "Offering not found", status: 404 };
  if (offering.closedOutAt === null) return { ok: true }; // already open

  await withEventsTx(tx, async (db) => {
    await db.educationOffering.update({
      where: { id: args.offeringId },
      data: {
        closedOutAt: null,
        closedOutById: null,
        // Close-out archived it, so reopening publishes it again. A course that
        // was left in Draft before close-out stays a draft.
        ...(offering.status === "Archived" ? { status: "Published" as const } : {}),
      },
    });
    await emit(db, {
      type: "education.offering.reopened",
      entityId: args.offeringId,
      actor: memberActor(args.actorId),
      data: {},
      request: args.request,
    });
  });
  return { ok: true };
}

export type CloseOutPreview = {
  eligible: string[];
  belowThreshold: string[];
  issuedTo: string[];
  alreadyIssued: number;
};

/**
 * Dry-run of close-out: who would get a certificate vs who's below the
 * attendance threshold, without issuing anything or sending mail. Lets the
 * instructor sanity-check before the irreversible fan-out.
 */
export async function previewCloseOut(offeringId: string): Promise<CloseOutPreview | null> {
  const offering = await prisma.educationOffering.findUnique({
    where: { id: offeringId },
    select: {
      type: true,
      completionThreshold: true,
      completionMinSessions: true,
      _count: { select: { sessions: true } },
      applications: {
        where: { status: "Approved" },
        select: {
          attendances: { select: { status: true } },
          certificate: { select: { id: true } },
          applicant: { select: { firstName: true, lastName: true } },
        },
      },
    },
  });
  if (!offering) return null;
  const totalSessions = offering._count.sessions;
  const eligible: string[] = [];
  const belowThreshold: string[] = [];
  const issuedTo: string[] = [];
  for (const app of offering.applications) {
    const name = `${app.applicant.firstName} ${app.applicant.lastName}`.trim();
    if (app.certificate) {
      issuedTo.push(name);
      continue;
    }
    if (!issuesCertificates(offering.type)) continue;
    const present = app.attendances.filter((a) => a.status === "Present").length;
    const excused = app.attendances.filter((a) => a.status === "Excused").length;
    if (certificateEligibility({ type: offering.type, totalSessions, present, excused, threshold: offering.completionThreshold, minSessions: offering.completionMinSessions })) {
      eligible.push(name);
    } else {
      belowThreshold.push(name);
    }
  }
  return { eligible, belowThreshold, issuedTo, alreadyIssued: issuedTo.length };
}

/**
 * Certificate data for the page/PDF. Caller gates access (owner, offering
 * manager, or Core) — this only assembles display data, including the
 * student-visible feedback lane (never the internal one).
 */
export async function getCertificate(certificateId: string) {
  const certificate = await prisma.educationCertificate.findUnique({
    where: { id: certificateId },
    select: {
      id: true,
      issuedAt: true,
      templateId: true,
      application: {
        select: {
          id: true,
          applicantUserId: true,
          applicant: { select: { firstName: true, lastName: true } },
          offering: {
            select: {
              id: true,
              title: true,
              type: true,
              startsAt: true,
              endsAt: true,
              instructors: {
                select: {
                  user: { select: { firstName: true, lastName: true } },
                },
              },
            },
          },
          note: { select: { feedback: true } },
        },
      },
    },
  });
  if (!certificate) return null;
  const { application } = certificate;
  return {
    id: certificate.id,
    issuedAt: certificate.issuedAt,
    templateId: certificate.templateId,
    applicantUserId: application.applicantUserId,
    studentName:
      `${application.applicant.firstName} ${application.applicant.lastName}`.trim(),
    offeringId: application.offering.id,
    offeringTitle: application.offering.title,
    offeringType: application.offering.type,
    startsAt: application.offering.startsAt,
    endsAt: application.offering.endsAt,
    instructorNames: application.offering.instructors.map((i) =>
      `${i.user.firstName} ${i.user.lastName}`.trim(),
    ),
    feedback: application.note?.feedback ?? null,
  };
}
