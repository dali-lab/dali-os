import { prisma } from "~/lib/db.server";
import { currentTermPhase } from "~/lib/roles";
import { termWeekCount } from "./mentor-grid.server";
import { countOverdueNotes } from "./overdue";
import { weekNumberInTerm } from "./week";
import type { Vibe } from "./vibe";

type Term = { id: string; startDate: Date; endDate: Date };

async function overdueByMentor(term: Term, mentorId?: string): Promise<Map<string, number>> {
  const [pairs, notes] = await Promise.all([
    prisma.mentorshipPair.findMany({
      where: { termId: term.id, ...(mentorId ? { mentorUserId: mentorId } : {}) },
      select: { mentorUserId: true, menteeUserId: true, projectId: true, domainId: true },
    }),
    prisma.mentorNote.findMany({
      where: { termId: term.id, ...(mentorId ? { mentorId } : {}) },
      select: { mentorId: true, menteeId: true, projectId: true, domainId: true, weekOf: true, vibe: true },
    }),
  ]);
  const weeksCount = termWeekCount(term.startDate, term.endDate);
  const currentWeek = weekNumberInTerm(new Date(), term.startDate);
  const counts = new Map<string, number>();
  for (const id of new Set(pairs.map((p) => p.mentorUserId))) {
    counts.set(
      id,
      countOverdueNotes({
        pairs: pairs.filter((p) => p.mentorUserId === id),
        notes: notes.filter((n) => n.mentorId === id).map((n) => ({ ...n, vibe: n.vibe as Vibe | null })),
        termStart: term.startDate,
        weeksCount,
        currentWeek,
      }),
    );
  }
  return counts;
}

export async function overdueNoteCount(mentorId: string, request: Request): Promise<number> {
  const phase = await currentTermPhase(request);
  if (phase.state !== "in-term") return 0;
  return (await overdueByMentor(phase.term, mentorId)).get(mentorId) ?? 0;
}

export async function mentorsBehindCount(term: Term): Promise<number> {
  return [...(await overdueByMentor(term)).values()].filter((n) => n > 0).length;
}
