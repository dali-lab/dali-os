import { prisma } from "~/lib/db.server";
import type { Question } from "~/types";
import { claimForm, withFormLock } from "~/forms/lib/form-binding.server";
import { loadPublicForm, type PublicForm } from "~/forms/lib/public-form";

// The lab-configurable application form for /partner/apply. Core binds one
// generic Form (PartnerApplicationFormBinding — at most one row, app-enforced)
// and partners answer its questions alongside the built-in structured pitch
// fields. Answers are stored as a FormSubmission linked from the
// PartnerApplication, so the existing forms tooling sees them.

export type ApplicationFormBinding = {
  formId: string;
  formName: string;
  published: boolean;
  publicToken: string | null;
  hasVersion: boolean;
};

export async function getApplicationFormBinding(): Promise<ApplicationFormBinding | null> {
  const row = await prisma.partnerApplicationFormBinding.findFirst({
    select: {
      form: {
        select: {
          id: true,
          name: true,
          published: true,
          publicToken: true,
          _count: { select: { versions: true } },
        },
      },
    },
  });
  if (!row) return null;
  return {
    formId: row.form.id,
    formName: row.form.name,
    published: row.form.published,
    publicToken: row.form.publicToken,
    hasVersion: row.form._count.versions > 0,
  };
}

export async function setApplicationFormBinding(
  formId: string,
  userId: string,
  opts?: { allowMove?: boolean },
): Promise<{ ok: true } | { ok: false; error: string; needsMove?: boolean }> {
  return withFormLock(formId, async () => {
    const claimed = await claimForm({
      formId,
      selfKey: "partner-application",
      allowMove: opts?.allowMove,
      actorId: userId,
    });
    if (!claimed.ok) return { ok: false, error: claimed.error, needsMove: claimed.needsMove };
    await prisma.$transaction([
      prisma.partnerApplicationFormBinding.deleteMany({}),
      prisma.partnerApplicationFormBinding.create({
        data: { formId, updatedById: userId },
      }),
    ]);
    return { ok: true } as const;
  });
}

export async function clearApplicationFormBinding(): Promise<void> {
  await prisma.partnerApplicationFormBinding.deleteMany({});
}

// At-a-glance prose for admin list/board rows: the first non-empty textarea
// answer, in question order — the bound form's "pitch"-style question leads,
// so this reads as the application's one-line story. Null when the partner
// answered no prose questions.
export function pitchExcerpt(
  questions: Question[],
  answers: Record<string, unknown>,
  maxLength = 200,
): string | null {
  for (const q of questions) {
    if (q.type !== "textarea") continue;
    const raw = answers[q.key];
    if (typeof raw !== "string") continue;
    const text = raw.trim();
    if (!text) continue;
    return text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text;
  }
  return null;
}

// The bound form as a partner fills it: latest version with reference options
// resolved, via the same loadPublicForm path members use. Null when nothing
// is bound or the bound form isn't published / has no versions — the apply
// page then shows only its structured fields.
export async function loadApplicationForm(
  userId?: string | null,
): Promise<PublicForm | null> {
  const binding = await getApplicationFormBinding();
  if (!binding?.publicToken) return null;
  return loadPublicForm(binding.publicToken, userId);
}

