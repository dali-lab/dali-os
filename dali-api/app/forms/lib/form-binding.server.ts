import { prisma } from "~/lib/db.server";
import type { Question } from "~/types";
import { isLayoutOnly } from "./form-answers";
import type { BindableForm } from "./form-picker";
import { formPlaces, formUsages, isActiveExclusiveUsage, usageNames, type FormUsage } from "./form-usages.server";

export type { BindableForm };

export const FORM_GONE = "That form no longer exists.";

function countQuestions(questions: unknown): number {
  return Array.isArray(questions) ? (questions as Question[]).filter((q) => !isLayoutOnly(q.type)).length : 0;
}

export async function listBindableForms(): Promise<BindableForm[]> {
  const forms = await prisma.form.findMany({
    where: { archivedAt: null, versions: { some: {} } },
    orderBy: { createdAt: "desc" },
    select: { id: true, name: true, published: true, createdAt: true },
  });
  const places = await formPlaces(forms.map((f) => f.id));
  const unused = forms.filter((f) => {
    const p = places.get(f.id);
    return !p?.usedBy.length && !p?.lastUsedBy.length;
  });
  const versions = await prisma.formVersion.findMany({
    where: { formId: { in: unused.map((f) => f.id) } },
    orderBy: [{ formId: "asc" }, { versionNumber: "desc" }],
    distinct: ["formId"],
    select: { formId: true, questions: true },
  });
  const questionCounts = new Map(versions.map((v) => [v.formId, countQuestions(v.questions)]));
  return forms.map((f) => ({
    ...f,
    usedBy: places.get(f.id)?.usedBy ?? [],
    lastUsedBy: places.get(f.id)?.lastUsedBy ?? [],
    questionCount: questionCounts.get(f.id) ?? null,
  }));
}

/** Forms an announcement or banner can point people to. */
export function listPublishedForms() {
  return prisma.form.findMany({
    where: { published: true, archivedAt: null },
    orderBy: { createdAt: "desc" },
    select: { id: true, name: true, audience: true },
  });
}

export async function assertBindableForm(formId: string): Promise<string | null> {
  const form = await prisma.form.findFirst({
    where: { id: formId, archivedAt: null },
    select: { id: true },
  });
  return form ? null : FORM_GONE;
}

export async function withFormLock<T>(formId: string, fn: () => Promise<T>): Promise<T> {
  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${formId}))`;
      return fn();
    },
    { timeout: 20000, maxWait: 10000 },
  );
}

export type ClaimResult =
  | { ok: true; movedFrom: string[] }
  | { ok: false; error: string; status: number; needsMove?: boolean };

export async function claimForm(args: {
  formId: string;
  selfKey: string;
  allowMove?: boolean;
  actorId: string;
  request?: Request;
  ignoreKind?: FormUsage["kind"];
}): Promise<ClaimResult> {
  const gone = await assertBindableForm(args.formId);
  if (gone) return { ok: false, error: gone, status: 404 };

  const others = (await formUsages(args.formId)).filter(
    (u) => isActiveExclusiveUsage(u) && u.key !== args.selfKey && u.kind !== args.ignoreKind,
  );
  if (others.length === 0) return { ok: true, movedFrom: [] };
  if (!args.allowMove) {
    return {
      ok: false,
      error: `This form is already used by ${usageNames(others)}. Move it here to use it for this instead, or pick a different form.`,
      status: 409,
      needsMove: true,
    };
  }
  for (const usage of others) {
    const blocked = await releaseRefusal(usage, args.formId);
    if (blocked) return { ok: false, error: blocked, status: 409 };
  }
  for (const usage of others) {
    const refused = await releaseUsage(usage, args.formId, args.actorId, args.request);
    if (refused) return { ok: false, error: refused, status: 409 };
  }
  return { ok: true, movedFrom: others.map((u) => u.label) };
}

async function hiringCycleIsDraft(cycleId: string): Promise<boolean> {
  const latest = await prisma.applicationCycleStatusUpdate.findFirst({
    where: { applicationCycleId: cycleId },
    orderBy: { createdAt: "desc" },
    select: { newStatus: true },
  });
  return (latest?.newStatus ?? "Draft") === "Draft";
}

const DRAFT_ONLY_KINDS = ["hiring-application", "hiring-continued-interest"];

export async function releaseRefusal(usage: FormUsage, formId: string): Promise<string | null> {
  const [kind, a, b] = usage.key.split(":");
  if (kind === "education-application") {
    return `${usage.label} can't be moved. Its application form belongs to the offering.`;
  }
  if (DRAFT_ONLY_KINDS.includes(kind) && !(await hiringCycleIsDraft(a))) {
    return `${usage.label} can only change while the cycle is a draft.`;
  }
  if (kind === "hiring-challenge") {
    const link = await prisma.cycleDomainForm.findFirst({
      where: { applicationCycleId: a, domainId: b, formId },
      select: { id: true },
    });
    if (!link) return null;
    const { canEditDomainSetup } = await import("~/hiring/lib/domain-windows.server");
    const removable =
      (await canEditDomainSetup(a, b)) &&
      (await prisma.domainApplication.count({
        where: { challengeFormVersion: { formId }, application: { applicationCycleId: a } },
      })) === 0;
    if (!removable) return `${usage.label} can't be removed right now.`;
  }
  return null;
}

export async function releaseUsage(
  usage: FormUsage,
  formId: string,
  actorId: string,
  request?: Request,
): Promise<string | null> {
  const [kind, a, b, c] = usage.key.split(":");
  switch (usage.kind) {
    case "staffing": {
      const { clearSlotBinding } = await import("~/projects/lib/form-slots");
      await clearSlotBinding(a, b as never, actorId);
      return null;
    }
    case "partner-application":
      await prisma.partnerApplicationFormBinding.deleteMany({});
      return null;
    case "partner-survey":
      await prisma.partnerSurveyFormBinding.deleteMany({});
      return null;
    case "onboarding-profile": {
      const { clearOnboardingFormBinding } = await import("~/members/lib/onboarding-form.server");
      await clearOnboardingFormBinding(actorId, request);
      return null;
    }
    case "mentorship": {
      const { setTermForm } = await import("~/mentorship/lib/term-forms.server");
      await setTermForm(a, b, c as "mentor" | "mentee", null, actorId, request);
      return null;
    }
    case "education": {
      if (kind === "education-application") {
        return `${usage.label} can't be moved. Its application form belongs to the offering.`;
      }
      const { setFormBinding } = await import("~/education/lib/feedback.server");
      const result = await setFormBinding({ offeringId: a, slot: b, formId: null, actorId, request });
      return "error" in result ? result.error : null;
    }
    case "hiring": {
      if (kind === "hiring-challenge") {
        const link = await prisma.cycleDomainForm.findFirst({
          where: { applicationCycleId: a, domainId: b, formId },
          select: { id: true },
        });
        if (!link) return null;
        const { removeDomainChallenge } = await import("~/hiring/lib/application-form.server");
        const refused = await removeDomainChallenge(link.id, a, { actorId, request });
        return refused ? `${usage.label} can't be removed right now.` : null;
      }
      if (DRAFT_ONLY_KINDS.includes(kind) && !(await hiringCycleIsDraft(a))) {
        return `${usage.label} can only change while the cycle is a draft.`;
      }
      const { updateCycle } = await import("~/hiring/lib/cycle-update.server");
      await updateCycle({
        cycleId: a,
        data: kind === "hiring-application" ? { applicationFormId: null } : { continuedInterestFormId: null },
        actorId,
        request,
      });
      return null;
    }
    default:
      return null;
  }
}
