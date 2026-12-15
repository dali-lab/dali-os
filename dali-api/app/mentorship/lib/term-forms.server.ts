import { claimForm, withFormLock } from "~/forms/lib/form-binding.server";
import { prisma } from "~/lib/db.server";
import { emit, memberActor, withEventsTx, type EventTx } from "~/lib/events/emit.server";
import { buildResponseGrid } from "~/forms/lib/answer-rows.server";
import type { Question } from "~/types";
import {
  emptyDomainTermForms,
  isTermFormRole,
  latestPerUser,
  type TermFormRole,
  type TermForms,
} from "./term-forms";

export async function currentMentorshipTermId(formId: string, now: Date = new Date()): Promise<string | null> {
  const link = await prisma.mentorshipTermForm.findFirst({
    where: { formId, term: { startDate: { lte: now } } },
    orderBy: [{ term: { startDate: "desc" } }, { termId: "asc" }],
    select: { termId: true },
  });
  return link?.termId ?? null;
}

export async function loadTermForms(
  term: { id: string },
  userIds: string[],
): Promise<TermForms> {
  const result: TermForms = {};
  const links = await prisma.mentorshipTermForm.findMany({
    where: { termId: term.id },
    select: { termId: true, formId: true, domainId: true, role: true, form: { select: { id: true, name: true } } },
  });

  await Promise.all(
    links.map(async (link) => {
      if (!isTermFormRole(link.role)) return;
      const slot = (result[link.domainId] ??= emptyDomainTermForms())[link.role];
      slot.form = link.form;
      if (userIds.length === 0) return;
      const submissions = latestPerUser(
        await prisma.formSubmission.findMany({
          where: {
            formId: link.formId,
            mentorshipTermId: link.termId,
            userId: { in: userIds },
          },
          orderBy: { createdAt: "desc" },
          select: {
            userId: true,
            createdAt: true,
            answers: true,
            formVersion: { select: { versionNumber: true, questions: true } },
          },
        }),
      );
      const grid = await buildResponseGrid(
        submissions.map((s) => ({
          formVersion: {
            versionNumber: s.formVersion.versionNumber,
            questions: (s.formVersion.questions as unknown as Question[]) ?? [],
          },
          answers: (s.answers as Record<string, unknown>) ?? {},
        })),
      );
      submissions.forEach((s, i) => {
        slot.responses[s.userId] = {
          submittedAt: s.createdAt.toISOString(),
          rows: grid.rowsBySubmission[i],
        };
      });
    }),
  );
  return result;
}

async function applyTermForm(
  termId: string,
  domainId: string,
  role: TermFormRole,
  formId: string | null,
  actorId: string,
  request?: Request,
  tx?: EventTx,
  opts?: { allowMove?: boolean },
): Promise<{ ok: true } | { ok: false; error: string; needsMove?: boolean }> {
  const where = { termId_domainId_role: { termId, domainId, role } };
  const existing = await prisma.mentorshipTermForm.findUnique({ where, select: { formId: true } });
  if ((existing?.formId ?? null) === formId) return { ok: true };
  if (formId) {
    const claimed = await claimForm({
      formId,
      selfKey: `mentorship:${termId}:${domainId}:${role}`,
      ignoreKind: "mentorship",
      allowMove: opts?.allowMove,
      actorId,
      request,
    });
    if (!claimed.ok) return { ok: false, error: claimed.error, needsMove: claimed.needsMove };
  }
  await withEventsTx(tx, async (db) => {
    if (!formId) {
      await db.mentorshipTermForm.deleteMany({ where: { termId, domainId, role } });
    } else {
      await db.mentorshipTermForm.upsert({ where, create: { termId, domainId, role, formId }, update: { formId } });
    }
    await emit(db, {
      type: "mentorship.term_form.set",
      entityId: `${termId}:${domainId}:${role}`,
      actor: memberActor(actorId),
      data: { termId, domainId, role, formId },
      request,
    });
  });
  return { ok: true };
}

export async function setTermForm(
  ...args: Parameters<typeof applyTermForm>
): ReturnType<typeof applyTermForm> {
  const formId = args[3];
  return formId ? withFormLock(formId, () => applyTermForm(...args)) : applyTermForm(...args);
}
