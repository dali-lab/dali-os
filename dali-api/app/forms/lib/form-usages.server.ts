import { prisma } from "~/lib/db.server";
import { SLOTS, isSlot } from "~/projects/lib/form-slots";
import { parseColumnMapping, type ColumnMappingEntry } from "~/projects/lib/slot-roles";
import { slotBoardPath } from "~/projects/lib/term-forms-copy";
import { applicantPortalPath } from "~/lib/applicant-portal-path";

export type FormUsageKind =
  | "staffing"
  | "partner-application"
  | "partner-survey"
  | "hiring"
  | "education"
  | "mentorship"
  | "notification"
  | "banner"
  | "onboarding-profile";

export type FormUsage = {
  kind: FormUsageKind;
  label: string;
  /** Identifies the binding row, so a bind action can tell its own binding from another feature's. */
  key: string;
  href?: string;
  /** The feature opens and closes the form, so the form's own publish, schedule and audience settings do not apply. */
  controlsOpen: boolean;
  /** The feature allows one response per member. */
  oneResponse: boolean;
  termCode?: string;
  slot?: string;
  /** The feature's cycle, term or offering is over, so another feature can take the form without releasing this link. */
  ended: boolean;
  columns?: ColumnMappingEntry[] | null;
};

export const MOVE_HINT = "Move it here to take it off that feature.";

export function isExclusiveUsage(u: FormUsage): boolean {
  return u.kind !== "notification" && u.kind !== "banner";
}

export function isActiveExclusiveUsage(u: FormUsage): boolean {
  return isExclusiveUsage(u) && !u.ended;
}

const CYCLE_STATUS_SELECT = {
  statusUpdates: {
    orderBy: { createdAt: "desc" },
    take: 1,
    select: { newStatus: true },
  },
} as const;

type CycleStatusRows = { statusUpdates?: { newStatus: string }[] };

function cycleEnded(c: CycleStatusRows): boolean {
  return c.statusUpdates?.[0]?.newStatus === "Completed";
}

function termEnded(term: { endDate?: Date | string | null } | null | undefined, now: Date): boolean {
  return !!term?.endDate && new Date(term.endDate) < now;
}

function offeringEnded(
  o: { status?: string; endsAt?: Date | string | null },
  now: Date,
): boolean {
  return o.status === "Archived" || (!!o.endsAt && new Date(o.endsAt) < now);
}

export function managingUsage(usages: FormUsage[]): FormUsage | null {
  return usages.find((u) => u.controlsOpen) ?? null;
}

export function schedulesApply(usages: FormUsage[]): boolean {
  return !managingUsage(usages) || usages.some((u) => u.kind === "staffing");
}

export function staffingUsage(usages: FormUsage[]): FormUsage | null {
  return usages.find((u) => u.kind === "staffing") ?? null;
}

export function usageNames(usages: FormUsage[]): string {
  return usages.map((u) => u.label).join(", ");
}

const EDUCATION_SLOT_LABELS: Record<string, string> = {
  "session-feedback": "session feedback",
  "instructor-exit": "instructor exit survey",
};

export async function formUsages(
  formId: string,
  { termForms = false }: { termForms?: boolean } = {},
): Promise<FormUsage[]> {
  const [
    mentorshipLinks,
    onboardingBinding,
    staffingBindings,
    partnerBinding,
    partnerSurveyBinding,
    hiringCycles,
    hiringContinuedInterestCycles,
    hiringChallenges,
    educationOfferings,
    educationBindings,
    attachedCount,
    openTodoCount,
    banners,
  ] = await Promise.all([
    prisma.mentorshipTermForm.findMany({
      where: { formId },
      select: {
        termId: true,
        domainId: true,
        role: true,
        term: { select: { code: true, endDate: true } },
        domain: { select: { displayName: true } },
      },
    }),
    prisma.onboardingProfileFormBinding.findFirst({
      where: { formId },
      select: { id: true },
    }),
    prisma.staffingCycleFormBinding.findMany({
      where: { formId },
      select: {
        slot: true,
        staffingCycleId: true,
        columnMapping: true,
        staffingCycle: { select: { term: { select: { id: true, code: true, endDate: true } } } },
      },
    }),
    prisma.partnerApplicationFormBinding.findFirst({
      where: { formId },
      select: { id: true },
    }),
    prisma.partnerSurveyFormBinding.findFirst({
      where: { formId },
      select: { id: true },
    }),
    // Hiring: cycle general/internal application form + per-domain challenges.
    prisma.applicationCycle.findMany({
      where: { applicationFormId: formId },
      select: { id: true, name: true, ...CYCLE_STATUS_SELECT },
    }),
    prisma.applicationCycle.findMany({
      where: { continuedInterestFormId: formId },
      select: { id: true, name: true, ...CYCLE_STATUS_SELECT },
    }),
    prisma.cycleDomainForm.findMany({
      where: { formId },
      select: {
        applicationCycle: { select: { id: true, name: true, ...CYCLE_STATUS_SELECT } },
        domain: { select: { id: true, displayName: true } },
      },
    }),
    // Education: offering application form + other education form bindings.
    prisma.educationOffering.findMany({
      where: { applicationFormId: formId },
      select: { id: true, title: true, status: true, endsAt: true },
    }),
    prisma.educationFormBinding.findMany({
      where: { formId },
      select: { slot: true, offering: { select: { id: true, title: true, status: true, endsAt: true } } },
    }),
    prisma.notification.count({ where: { formId } }),
    prisma.notification.count({
      where: { formId, isTodo: true, readAt: null },
    }),
    prisma.banner.findMany({
      where: { untilFormId: formId },
      select: { id: true, name: true },
    }),
  ]);

  const now = new Date();
  const usages: FormUsage[] = [];
  for (const b of staffingBindings) {
    const slotName = isSlot(b.slot) ? SLOTS[b.slot] : b.slot;
    usages.push({
      kind: "staffing",
      key: `staffing:${b.staffingCycleId}:${b.slot}`,
      label: `${b.staffingCycle.term.code} ${slotName}`,
      href: isSlot(b.slot)
        ? `${slotBoardPath(b.slot, termForms)}?term=${encodeURIComponent(b.staffingCycle.term.id)}&${termForms ? "view=settings" : "settings=1"}`
        : "/core/staffing",
      controlsOpen: true,
      oneResponse: true,
      termCode: b.staffingCycle.term.code,
      slot: b.slot,
      ended: termEnded(b.staffingCycle.term, now),
      columns: parseColumnMapping(b.columnMapping)?.entries ?? null,
    });
  }
  if (partnerBinding) {
    usages.push({
      kind: "partner-application",
      key: "partner-application",
      label: "Partner application",
      href: "/core/partners/settings",
      controlsOpen: true,
      oneResponse: false,
      ended: false,
    });
  }
  if (partnerSurveyBinding) {
    usages.push({
      kind: "partner-survey",
      key: "partner-survey",
      label: "Partner post-project survey",
      href: "/core/partners/settings",
      controlsOpen: true,
      oneResponse: false,
      ended: false,
    });
  }
  for (const c of hiringCycles) {
    usages.push({
      kind: "hiring",
      key: `hiring-application:${c.id}`,
      label: `${c.name}, application form`,
      href: `/hiring/lead/cycle/${c.id}`,
      controlsOpen: true,
      oneResponse: true,
      ended: cycleEnded(c),
    });
  }
  for (const c of hiringContinuedInterestCycles) {
    usages.push({
      kind: "hiring",
      key: `hiring-continued-interest:${c.id}`,
      label: `${c.name}, continued interest form`,
      href: `/hiring/lead/cycle/${c.id}`,
      controlsOpen: true,
      oneResponse: true,
      ended: cycleEnded(c),
    });
  }
  for (const ch of hiringChallenges) {
    usages.push({
      kind: "hiring",
      key: `hiring-challenge:${ch.applicationCycle.id}:${ch.domain.id}`,
      label: `${ch.applicationCycle.name}, ${ch.domain.displayName} challenge`,
      href: `/hiring/lead/cycle/${ch.applicationCycle.id}`,
      controlsOpen: true,
      oneResponse: false,
      ended: cycleEnded(ch.applicationCycle),
    });
  }
  for (const o of educationOfferings) {
    usages.push({
      kind: "education",
      key: `education-application:${o.id}`,
      label: `${o.title}, application form`,
      href: `/education/manage/${o.id}`,
      controlsOpen: true,
      oneResponse: true,
      ended: offeringEnded(o, now),
    });
  }
  for (const b of educationBindings) {
    usages.push({
      kind: "education",
      key: `education-feedback:${b.offering.id}:${b.slot}`,
      label: `${b.offering.title}, ${EDUCATION_SLOT_LABELS[b.slot] ?? b.slot}`,
      href: `/education/manage/${b.offering.id}`,
      controlsOpen: false,
      oneResponse: true,
      ended: offeringEnded(b.offering, now),
    });
  }
  for (const m of mentorshipLinks) {
    usages.push({
      kind: "mentorship",
      key: `mentorship:${m.termId}:${m.domainId}:${m.role}`,
      label: `${m.term.code} ${m.domain.displayName} ${m.role} form`,
      href: "/mentorship/browse",
      controlsOpen: false,
      oneResponse: false,
      ended: termEnded(m.term, now),
    });
  }
  if (onboardingBinding) {
    usages.push({
      kind: "onboarding-profile",
      key: "onboarding-profile",
      label: "New member onboarding profile",
      href: "/hiring/onboarding",
      controlsOpen: true,
      oneResponse: false,
      ended: false,
    });
  }
  if (attachedCount > 0) {
    const todos =
      openTodoCount > 0
        ? ` (${openTodoCount} open to-do${openTodoCount === 1 ? "" : "s"})`
        : "";
    usages.push({
      kind: "notification",
      key: "notification",
      controlsOpen: false,
      oneResponse: false,
      ended: false,
      label: `Attached to ${attachedCount} announcement${attachedCount === 1 ? "" : "s"}${todos}`,
      href: "/core/communications/announcements",
    });
  }
  for (const b of banners) {
    usages.push({
      kind: "banner",
      key: `banner:${b.id}`,
      controlsOpen: false,
      oneResponse: false,
      ended: false,
      label: `Banner: ${b.name}`,
      href: `/core/communications/banners/${b.id}`,
    });
  }
  return usages;
}

// Reasons deleting this form would break something beyond the form itself.
// Deleting a Form cascades its FormSubmissions away, so submissions another
// surface depends on block deletion: staffing-board rows and partner
// applications' answers (the application row survives via SetNull, but its
// answers would be gone). Read announcement attachments don't block — only
// open to-dos, which would become unclearable (closeFormTodos matches on
// formId, which deletion nulls out).
export async function formDeletionBlockers(formId: string): Promise<string[]> {
  const now = new Date();
  const [usages, partnerAnswerCount, staffingSubmissionCount, openTodoCount, liveBanners] =
    await Promise.all([
      formUsages(formId),
      prisma.partnerApplication.count({
        where: { formSubmission: { formId } },
      }),
      prisma.formSubmission.count({
        where: { formId, staffingCycleId: { not: null } },
      }),
      prisma.notification.count({
        where: { formId, isTodo: true, readAt: null },
      }),
      prisma.banner.count({
        where: { untilFormId: formId, published: true, endsAt: { gt: now } },
      }),
    ]);

  const blockers = usages
    .filter((u) => u.kind !== "notification" && u.kind !== "banner")
    .map((u) => `bound to ${u.label}`);
  if (staffingSubmissionCount > 0) {
    blockers.push(
      `${staffingSubmissionCount} staffing submission${staffingSubmissionCount === 1 ? "" : "s"} would be deleted`,
    );
  }
  if (partnerAnswerCount > 0) {
    blockers.push(
      `${partnerAnswerCount} partner application${partnerAnswerCount === 1 ? "" : "s"} would lose their answers`,
    );
  }
  if (openTodoCount > 0) {
    blockers.push(
      `${openTodoCount} open announcement to-do${openTodoCount === 1 ? "" : "s"} point${openTodoCount === 1 ? "s" : ""} at it`,
    );
  }
  if (liveBanners > 0) {
    blockers.push(
      `${liveBanners} live banner${liveBanners === 1 ? "" : "s"} point${liveBanners === 1 ? "s" : ""} at it`,
    );
  }
  return blockers;
}

// Hiring application forms and the partner application are filled on their
// feature's own applicant route, never through the form's `/forms/fill/:token`
// link. A form published BEFORE it was bound keeps that link alive, and because
// managed forms can't have their distribution settings edited, its `audience`
// is stuck at the `Members` default — so an applicant following the stray link
// hits the generic gate and is told they don't have access to a form that is
// meant for them. Resolve where they should have landed instead.
//
// Staffing, education and onboarding-profile forms are deliberately absent:
// those ARE filled at `/forms/fill/:token` (bound staffing forms, session
// feedback, new-member onboarding), so they own that link legitimately.
export async function applicantFillRedirect(
  formId: string,
): Promise<string | null> {
  // Newest cycle wins when a form is reused across cycles — a stale link
  // should land on the cycle that's actually taking applications.
  const cycle = await prisma.applicationCycle.findFirst({
    where: { applicationFormId: formId },
    orderBy: { createdAt: "desc" },
    select: { id: true, applicants: true },
  });
  if (cycle) return applicantPortalPath(cycle.applicants, cycle.id);

  const partner = await prisma.partnerApplicationFormBinding.findFirst({
    where: { formId },
    select: { id: true },
  });
  return partner ? "/partner/apply" : null;
}

export async function formTrashBlocker(formId: string): Promise<string | null> {
  const usages = (await formUsages(formId)).filter(isExclusiveUsage);
  if (usages.length === 0) return null;
  return `This form is used by ${usageNames(usages)}. Remove it there before moving it to trash.`;
}
