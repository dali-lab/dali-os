import { prisma } from "~/lib/db.server";
import { currentTerm } from "~/lib/roles";
import { currentTermWeek, weekRange } from "~/core/lib/milestones";

export type ThisWeek = {
  termCode: string;
  week: number;
  startsOnMs: number;
  endsOnMs: number;
  milestones: { id: string; title: string }[];
};

export async function loadThisWeek(request: Request, todayMs = Date.now()): Promise<ThisWeek | null> {
  const current = await currentTerm(request);
  if (!current) return null;
  const term = await prisma.term.findUnique({
    where: { id: current.id },
    select: { code: true, startDate: true, endDate: true },
  });
  if (!term) return null;
  const span = { startMs: term.startDate.getTime(), endMs: term.endDate.getTime() };
  const week = currentTermWeek(todayMs, span);
  if (week === null) return null;
  const milestones = await prisma.coreMilestone.findMany({
    where: { termId: current.id, week, kind: "Milestone" },
    orderBy: [{ position: "asc" }, { createdAt: "asc" }],
    select: { id: true, title: true },
  });
  const { startMs, endMs } = weekRange(span, week);
  return { termCode: term.code, week, startsOnMs: startMs, endsOnMs: endMs, milestones };
}
