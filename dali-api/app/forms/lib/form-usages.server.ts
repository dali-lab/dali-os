import { prisma } from "~/lib/db.server";
import { SLOTS, isSlot } from "~/projects/lib/form-slots";
import { slotBoardPath } from "~/projects/lib/term-forms-copy";
import { applicantPortalPath } from "~/lib/applicant-portal-path";

// Central answer to "where is this form used?". Each surface keeps its own
// binding (StaffingCycleFormBinding, PartnerApplicationFormBinding,
// Notification.formId, OnboardingProfileFormBinding); this
// registry unions them so the forms admin can show usage and refuse
// destructive actions instead of silently breaking a live surface.

export type FormUsageKind =
  | "staffing"
  | "partner-application"
  | "partner-survey"
  | "hiring"
  | "education"
  | "notification"
  | "banner"
  | "onboarding-profile";

export type FormUsage = {
  kind: FormUsageKind;
  label: string;
  /** Where this usage is managed — the feature surface that owns the form.
   *  Absent when there's no single meaningful target. */
  href?: string;
  /** Staffing usages only: the term code of the cycle this form collects for,
   *  which is what {{term}} in the form's question text resolves to. Lets the
   *  builder show an author the real value instead of the token. */
  termCode?: string;
  /** Staffing usages only: the slot key (intent-to-work, project-bids, level-up). */
  slot?: string;
};

// A form is "managed" by a feature when that feature owns who fills it and
// when — so the generic Form distribution settings (publish/public link,
// schedule window, audience, listed, one-response, notify) don't apply and are
// hidden in the builder. An announcement attachment ("notification") does NOT
// count: those forms are still distributed by the form's own settings.
const MANAGED_KINDS: ReadonlySet<FormUsageKind> = new Set([
  "staffing",
  "partner-application",
  "partner-survey",
  "hiring",
  "education",
  "onboarding-profile",
]);

/** The feature managing this form, if any (first managed usage wins). */
export function managingUsage(usages: FormUsage[]): FormUsage | null {
  return usages.find((u) => MANAGED_KINDS.has(u.kind)) ?? null;
}

/** The staffing slot binding, if this form drives one. Carries the term code,
 *  so an author can be told what {{term}} reads as and a reader can be told
 *  the slot's one-and-done rule. */
export function staffingUsage(usages: FormUsage[]): FormUsage | null {
  return usages.find((u) => u.kind === "staffing") ?? null;
}

export async function formUsages(
  formId: string,
  { termForms = false }: { termForms?: boolean } = {},
): Promise<FormUsage[]> {
  const [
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
    prisma.onboardingProfileFormBinding.findFirst({
      where: { formId },
      select: { id: true },
    }),
    prisma.staffingCycleFormBinding.findMany({
      where: { formId },
      select: {
        slot: true,
        staffingCycle: { select: { term: { select: { id: true, code: true } } } },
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
      select: { id: true, name: true },
    }),
    prisma.applicationCycle.findMany({
      where: { continuedInterestFormId: formId },
      select: { id: true, name: true },
    }),
    prisma.cycleDomainForm.findMany({
      where: { formId },
      select: {
        applicationCycle: { select: { id: true, name: true } },
        domain: { select: { displayName: true } },
      },
    }),
    // Education: offering application form + other education form bindings.
    prisma.educationOffering.findMany({
      where: { applicationFormId: formId },
      select: { id: true, title: true },
    }),
    prisma.educationFormBinding.findMany({
      where: { formId },
      select: { offering: { select: { id: true, title: true } } },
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

  const usages: FormUsage[] = [];
  for (const b of staffingBindings) {
    const slotName = isSlot(b.slot) ? SLOTS[b.slot] : b.slot;
    usages.push({
      kind: "staffing",
      label: `${b.staffingCycle.term.code} ${slotName}`,
      href: isSlot(b.slot)
        ? `${slotBoardPath(b.slot, termForms)}?term=${encodeURIComponent(b.staffingCycle.term.id)}&settings=1`
        : "/core/staffing",
      termCode: b.staffingCycle.term.code,
      slot: b.slot,
    });
  }
  if (partnerBinding) {
    usages.push({
      kind: "partner-application",
      label: "Partner application (/partner/apply)",
      href: "/core/partners?settings=1",
    });
  }
  if (partnerSurveyBinding) {
    usages.push({
      kind: "partner-survey",
      label: "Post-project survey (/partner/survey)",
      href: "/core/partners?settings=1",
    });
  }
  for (const c of hiringCycles) {
    usages.push({
      kind: "hiring",
      label: `${c.name} — application form`,
      href: `/hiring/lead/cycle/${c.id}`,
    });
  }
  for (const c of hiringContinuedInterestCycles) {
    usages.push({
      kind: "hiring",
      label: `${c.name} — continued interest form`,
      href: `/hiring/lead/cycle/${c.id}`,
    });
  }
  for (const ch of hiringChallenges) {
    usages.push({
      kind: "hiring",
      label: `${ch.applicationCycle.name} — ${ch.domain.displayName} challenge`,
      href: `/hiring/lead/cycle/${ch.applicationCycle.id}`,
    });
  }
  for (const o of educationOfferings) {
    usages.push({
      kind: "education",
      label: `${o.title} — application form`,
      href: `/education/manage/${o.id}`,
    });
  }
  for (const b of educationBindings) {
    usages.push({
      kind: "education",
      label: `${b.offering.title} (education)`,
      href: `/education/manage/${b.offering.id}`,
    });
  }
  if (onboardingBinding) {
    usages.push({
      kind: "onboarding-profile",
      label: "New-member onboarding profile",
      href: "/hiring/onboarding",
    });
  }
  if (attachedCount > 0) {
    const todos =
      openTodoCount > 0
        ? ` (${openTodoCount} open to-do${openTodoCount === 1 ? "" : "s"})`
        : "";
    usages.push({
      kind: "notification",
      label: `Attached to ${attachedCount} announcement${attachedCount === 1 ? "" : "s"}${todos}`,
      href: "/core/communications/announcements",
    });
  }
  for (const b of banners) {
    usages.push({
      kind: "banner",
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
