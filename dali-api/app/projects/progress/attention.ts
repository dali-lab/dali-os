import { useMemo } from "react";
import {
  buildCheckInRows,
  epicAttention,
  taskAttention,
  type CheckInRow,
  type CheckInTask,
  type EpicAttention,
  type TaskReason,
} from "~/projects/lib/attention";
import { useProgress } from "./context";
import { flattenSprints, type FlatSprint } from "./sprints";
import type { ProgressAttention, ProgressBoardData, ProgressTask } from "./types";

export type ProgressAttentionView = {
  attention: ProgressAttention;
  nowMs: number;
  reasons: ReadonlyMap<string, TaskReason[]>;
  attentionIds: ReadonlySet<string>;
  epicHits: ReadonlyMap<string, EpicAttention[]>;
  rows: CheckInRow[];
};

const CLOSED_EPIC = new Set(["Done", "Cancelled"]);

export function buildProgressAttention(input: {
  attention: ProgressAttention;
  tasks: readonly ProgressTask[];
  sprints: readonly FlatSprint[];
  currentSprintStart: number | null;
  rollups: ProgressBoardData["rollups"];
  storyEpic: ReadonlyMap<string, string>;
}): ProgressAttentionView {
  const { attention, tasks, sprints, currentSprintStart, rollups, storyEpic } = input;
  const { settings, nowMs } = attention;

  const reasons = new Map<string, TaskReason[]>();
  const checkIn: CheckInTask[] = tasks.map((t) => ({
    id: t.id,
    title: t.title,
    status: t.status,
    activityAt: t.activityAt,
    attentionAckAt: t.attentionAckAt ?? null,
    carryCount: t.carryCount,
    sprintStartsOn: t.sprintStartsOn,
    assigneeCount: t.assignees.length,
    assignees: t.assignees,
  }));
  for (const t of checkIn) {
    const found = taskAttention(t, settings, nowMs, currentSprintStart);
    if (found.length > 0) reasons.set(t.id, found);
  }

  const tasksByEpic = new Map<string, ProgressTask[]>();
  for (const t of tasks) {
    const epicId = t.epicId ?? (t.storyId ? storyEpic.get(t.storyId) : undefined);
    if (!epicId) continue;
    const list = tasksByEpic.get(epicId) ?? [];
    list.push(t);
    tasksByEpic.set(epicId, list);
  }
  const epics = attention.epics.map((e) => ({
    id: e.id,
    title: e.title,
    startsAt: e.startsAt,
    endsAt: e.endsAt,
    closed: CLOSED_EPIC.has(rollups.epics[e.id]?.effective ?? ""),
    tasks: (tasksByEpic.get(e.id) ?? []).map((t) => ({
      status: t.status,
      dueAt: t.dueAt,
      startsAt: t.startsAt,
      sprintStartsOn: t.sprintStartsOn,
    })),
  }));
  const epicHits = new Map<string, EpicAttention[]>();
  for (const e of epics) {
    const hits = epicAttention(e, e.tasks, sprints, nowMs);
    if (hits.length > 0) epicHits.set(e.id, hits);
  }

  return {
    attention,
    nowMs,
    reasons,
    attentionIds: new Set(reasons.keys()),
    epicHits,
    rows: buildCheckInRows({ tasks: checkIn, epics, sprints, settings, nowMs, currentSprintStart }),
  };
}

export function useAttention(): ProgressAttentionView | null {
  const { data, tasks, options } = useProgress();
  const attention = data.attention ?? null;
  return useMemo(() => {
    if (!attention) return null;
    return buildProgressAttention({
      attention,
      tasks,
      sprints: flattenSprints(data.terms),
      currentSprintStart: data.currentSprintStart,
      rollups: data.rollups,
      storyEpic: new Map(options.stories.map((s) => [s.id, s.epicId])),
    });
  }, [attention, tasks, data.terms, data.currentSprintStart, data.rollups, options.stories]);
}
