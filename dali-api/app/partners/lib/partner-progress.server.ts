import { prisma } from "~/lib/db.server";
import { currentSprint } from "~/lib/board-sprints.shared";
import { listShowOnProjectsMilestones } from "~/core/lib/milestones.server";
import { loadBoardSprintContext } from "~/projects/lib/task-sprint.server";
import { loadProjectRollups, type ProjectRollups } from "~/projects/lib/rollup-status.server";
import { countTasks } from "~/projects/progress/timeline/sources";
import { summarizeThisWeek, type PartnerProgress } from "~/projects/progress/timeline/this-week";
import type { LabMilestone } from "~/projects/progress/types";
import type { TaskStatus } from "~/projects/lib/task-board";

export type { PartnerProgress };

const TASK_LIMIT = 2000;

export async function loadPartnerProgress(
  projectId: string,
  epics: readonly { id: string; stories: readonly { id: string }[] }[],
  loadedRollups?: ProjectRollups,
): Promise<PartnerProgress | null> {
  const ctx = await loadBoardSprintContext(projectId);
  if (!ctx || ctx.kind !== "Standard") return null;

  const current = currentSprint(ctx.todayMs, ctx.terms);
  const termId =
    current?.termId ?? ctx.terms.find((t) => t.runs && t.endMs >= ctx.todayMs)?.id ?? null;

  const [rollups, taskRows, milestoneRows] = await Promise.all([
    loadedRollups ?? loadProjectRollups(projectId),
    prisma.task.findMany({
      where: { projectId, archivedAt: null },
      take: TASK_LIMIT,
      select: { id: true, status: true, epicId: true, storyId: true, completedAt: true },
    }),
    termId ? listShowOnProjectsMilestones(termId, projectId) : Promise.resolve([]),
  ]);

  const tasks = taskRows.map((t) => ({
    id: t.id,
    status: t.status as TaskStatus,
    epicId: t.epicId,
    storyId: t.storyId,
    completedAt: t.completedAt ? t.completedAt.toISOString() : null,
  }));
  const counts = countTasks(tasks, epics);
  const labMilestones: LabMilestone[] = milestoneRows.map((m) => ({
    id: m.id,
    termId: termId!,
    week: m.week,
    kind: m.kind,
    title: m.title,
    notes: m.notes,
    dueOn: m.dueOn ?? null,
    checklist: m.checklist,
    startsOn: m.startsOn.getTime(),
    endsOn: m.endsOn.getTime(),
  }));
  const sprints = ctx.terms
    .filter((t) => t.runs)
    .flatMap((t) => t.sprints)
    .sort((a, b) => a.startsOn - b.startsOn)
    .map((s) => ({ number: s.number, startsOn: s.startsOn, endsOn: s.endsOn }));

  return {
    todayMs: ctx.todayMs,
    counts: { epics: counts.epics, stories: counts.stories },
    rollups: {
      stories: Object.fromEntries(rollups.stories),
      epics: Object.fromEntries(rollups.epics),
    },
    sprints,
    labMilestones,
    milestoneTermCode: ctx.terms.find((t) => t.id === termId)?.code ?? null,
    thisWeek: summarizeThisWeek(tasks, current?.sprint ?? null, labMilestones, ctx.todayMs),
  };
}
