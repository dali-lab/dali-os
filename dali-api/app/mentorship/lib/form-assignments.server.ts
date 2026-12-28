import { prisma } from "~/lib/db.server";
import { weekStartForNumber, weeksInTerm } from "./week";
import type { FormAssignment } from "./form-assignments";

export type AssignFormResult =
  | { ok: true; formName: string; week: number; recipients: number }
  | { ok: false; error: string; status: number };

export async function assignFormToTerm(input: {
  termId: string;
  formId: string;
  week: number;
  userId: string;
}): Promise<AssignFormResult> {
  const { termId, formId, week, userId } = input;
  const [term, form] = await Promise.all([
    prisma.term.findUnique({ where: { id: termId }, select: { startDate: true, endDate: true } }),
    prisma.form.findUnique({ where: { id: formId }, select: { name: true, versions: { select: { id: true }, take: 1 } } }),
  ]);
  if (!term) return { ok: false, error: "That term no longer exists.", status: 404 };
  if (!form || form.versions.length === 0) return { ok: false, error: "Pick a form.", status: 400 };
  if (!Number.isInteger(week) || week < 1 || week > weeksInTerm(term.startDate, term.endDate)) {
    return { ok: false, error: "Pick a week in this term.", status: 400 };
  }

  const recipients = await prisma.mentorshipPair.count({ where: { termId } });
  if (recipients === 0) return { ok: false, error: "This term has no mentorship pairs yet.", status: 400 };

  const existing = await prisma.mentorshipFormAssignment.findUnique({
    where: { termId_formId_week: { termId, formId, week } },
    select: { id: true },
  });
  if (existing) return { ok: false, error: `${form.name} is already assigned for week ${week}.`, status: 409 };

  try {
    await prisma.mentorshipFormAssignment.create({ data: { termId, formId, week, createdById: userId } });
  } catch (e) {
    if ((e as { code?: string }).code === "P2002") {
      return { ok: false, error: `${form.name} is already assigned for week ${week}.`, status: 409 };
    }
    throw e;
  }
  return { ok: true, formName: form.name, week, recipients };
}

export async function loadFormAssignments(
  term: { id: string; startDate: Date },
  userIds: string[],
): Promise<FormAssignment[]> {
  const rows = await prisma.mentorshipFormAssignment.findMany({
    where: { termId: term.id },
    orderBy: [{ week: "asc" }, { createdAt: "asc" }],
    select: { id: true, week: true, form: { select: { id: true, name: true } } },
  });
  return Promise.all(
    rows.map(async (r) => {
      const subs =
        userIds.length === 0
          ? []
          : await prisma.formSubmission.findMany({
              where: {
                formId: r.form.id,
                userId: { in: userIds },
                createdAt: { gte: weekStartForNumber(term.startDate, r.week) },
              },
              select: { userId: true },
              distinct: ["userId"],
            });
      return {
        id: r.id,
        week: r.week,
        form: r.form,
        submittedBy: subs.flatMap((s) => (s.userId ? [s.userId] : [])),
      };
    }),
  );
}

export async function countTermPairs(termId: string): Promise<number> {
  return prisma.mentorshipPair.count({ where: { termId } });
}
