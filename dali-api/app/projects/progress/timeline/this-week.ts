import { DAY_MS } from "~/lib/lab-weeks.shared";
import type { TaskStatus } from "~/projects/lib/task-board";
import type { LabMilestone, ProgressRollup } from "../types";
import type { Count } from "./hover";
import type { SprintLite } from "./sources";

export type ThisWeekSummary = {
  finished: number;
  inProgress: number;
  nextMilestone: { title: string; week: number; startsOn: number } | null;
};

export function summarizeThisWeek(
  tasks: readonly { status: TaskStatus; completedAt: string | null }[],
  sprint: { startsOn: number; endsOn: number } | null,
  milestones: readonly { title: string; week: number; startsOn: number }[],
  todayMs: number,
): ThisWeekSummary {
  const from = sprint?.startsOn ?? Number.POSITIVE_INFINITY;
  const to = sprint ? sprint.endsOn + DAY_MS : Number.NEGATIVE_INFINITY;
  const finished = tasks.filter((t) => {
    if (t.status !== "Done" || !t.completedAt) return false;
    const at = Date.parse(t.completedAt);
    return at >= from && at < to;
  }).length;
  const next = [...milestones].filter((m) => m.startsOn >= todayMs).sort((a, b) => a.startsOn - b.startsOn)[0];
  return {
    finished,
    inProgress: tasks.filter((t) => t.status === "InProgress" || t.status === "InReview").length,
    nextMilestone: next ? { title: next.title, week: next.week, startsOn: next.startsOn } : null,
  };
}

export type PartnerProgress = {
  todayMs: number;
  counts: { epics: Record<string, Count>; stories: Record<string, Count> };
  rollups: { stories: Record<string, ProgressRollup>; epics: Record<string, ProgressRollup> };
  sprints: SprintLite[];
  labMilestones: LabMilestone[];
  milestoneTermCode: string | null;
  thisWeek: ThisWeekSummary;
};
