import { prisma } from "~/lib/db.server";
import { currentTermPhase } from "~/lib/roles";
import { termWeekCount } from "./mentor-grid.server";
import { countOverdueNotes } from "./overdue";
import { weekNumberInTerm } from "./week";
import type { Vibe } from "./vibe";

export async function overdueNoteCount(mentorId: string, request: Request): Promise<number> {
  const phase = await currentTermPhase(request);
  if (phase.state !== "in-term") return 0;
  const term = phase.term;
  const [pairs, notes] = await Promise.all([
    prisma.mentorshipPair.findMany({
      where: { termId: term.id, mentorUserId: mentorId },
      select: { menteeUserId: true, projectId: true, domainId: true },
    }),
    prisma.mentorNote.findMany({
      where: { termId: term.id, mentorId },
      select: { menteeId: true, projectId: true, domainId: true, weekOf: true, vibe: true },
    }),
  ]);
  return countOverdueNotes({
    pairs,
    notes: notes.map((n) => ({ ...n, vibe: n.vibe as Vibe | null })),
    termStart: term.startDate,
    weeksCount: termWeekCount(term.startDate, term.endDate),
    currentWeek: weekNumberInTerm(new Date(), term.startDate),
  });
}
