import { DAY_MS, utcDayMs } from "~/lib/lab-weeks.shared";
import { TASK_STATUS_LABELS, isTaskFinished, type TaskStatus } from "~/projects/lib/task-board";
import { DEFAULT_HIDDEN_WHEN_OFF, boardPolicy } from "~/projects/lib/board-policy";
import type { GroupBy } from "../state";
import { formatDay, type FlatSprint } from "../sprints";
import type { BoardKind, ProgressTask } from "../types";

export const RAIL_KEY = "rail:backlog";
export const BOARD_STATUSES: TaskStatus[] = ["Todo", "InProgress", "InReview", "Done"];
export const NONE = "none";

export type BoardGroupKind = "status" | "story" | "owner" | "offering";

export type BoardGroup = {
  key: string;
  kind: BoardGroupKind;
  label: string;
  status: TaskStatus | null;
  value: string | null;
  archived?: boolean;
  cards: ProgressTask[];
};

export function effectiveGroup(group: GroupBy, boardKind: BoardKind): BoardGroupKind {
  const policy = boardPolicy(boardKind);
  if (group === "owner") return "owner";
  if (group === "story" && policy.parent) return "story";
  if (group === "offering" && policy.offering) return "offering";
  return "status";
}

export function groupKey(kind: BoardGroupKind, value: string | null): string {
  if (kind === "status") return value ?? "Todo";
  return `${kind}:${value ?? NONE}`;
}

export function isFinishedStatus(status: TaskStatus): boolean {
  return status === "Done" || status === "Cancelled";
}

const byPosition = (a: ProgressTask, b: ProgressTask) => a.position - b.position;

export type BuildGroupsInput = {
  tasks: readonly ProgressTask[];
  kind: BoardGroupKind;
  showEmpty: boolean;
  showDone: boolean;
  hiddenWhenOff?: readonly TaskStatus[];
  stories: readonly { id: string; title: string; archived?: boolean }[];
  offerings?: readonly { id: string; name: string }[];
  members: readonly { id: string; name: string }[];
};

export function buildGroups({
  tasks,
  kind,
  showEmpty,
  showDone,
  hiddenWhenOff = DEFAULT_HIDDEN_WHEN_OFF,
  stories,
  offerings = [],
  members,
}: BuildGroupsInput): BoardGroup[] {
  const visible = showDone ? [...tasks] : tasks.filter((t) => !hiddenWhenOff.includes(t.status));

  if (kind === "status") {
    const statuses: TaskStatus[] = [...BOARD_STATUSES.filter((s) => showDone || !hiddenWhenOff.includes(s))];
    if (showDone && visible.some((t) => t.status === "Cancelled")) statuses.push("Cancelled");
    return statuses.map((status) => ({
      key: status,
      kind,
      label: TASK_STATUS_LABELS[status],
      status,
      value: status,
      cards: visible.filter((t) => t.status === status).sort(byPosition),
    }));
  }

  if (kind === "story") {
    const used = new Set(visible.map((t) => t.storyId).filter((id): id is string => !!id));
    const groups: BoardGroup[] = stories
      .filter((s) => used.has(s.id) || (showEmpty && !s.archived))
      .map((s) => ({
        key: groupKey(kind, s.id),
        kind,
        label: s.title,
        status: null,
        value: s.id,
        ...(s.archived ? { archived: true } : {}),
        cards: visible.filter((t) => t.storyId === s.id).sort(byPosition),
      }));
    groups.push({
      key: groupKey(kind, null),
      kind,
      label: "No story",
      status: null,
      value: null,
      cards: visible.filter((t) => !t.storyId || !stories.some((s) => s.id === t.storyId)).sort(byPosition),
    });
    return groups;
  }

  if (kind === "offering") {
    const known = new Set(offerings.map((o) => o.id));
    const used = new Set(visible.map((t) => t.offeringId).filter((id): id is string => !!id));
    const groups: BoardGroup[] = offerings
      .filter((o) => showEmpty || used.has(o.id))
      .map((o) => ({
        key: groupKey(kind, o.id),
        kind,
        label: o.name,
        status: null,
        value: o.id,
        cards: visible.filter((t) => t.offeringId === o.id).sort(byPosition),
      }));
    groups.push({
      key: groupKey(kind, null),
      kind,
      label: "No offering",
      status: null,
      value: null,
      cards: visible.filter((t) => !t.offeringId || !known.has(t.offeringId)).sort(byPosition),
    });
    return groups;
  }

  const names = new Map<string, string>();
  for (const m of members) names.set(m.id, m.name);
  for (const t of visible) for (const a of t.assignees) if (!names.has(a.id)) names.set(a.id, a.name);
  const used = new Set(visible.flatMap((t) => t.assignees.map((a) => a.id)));
  const owners = [...names.entries()]
    .filter(([id]) => showEmpty || used.has(id))
    .sort((a, b) => a[1].localeCompare(b[1]));
  const groups: BoardGroup[] = owners.map(([id, name]) => ({
    key: groupKey(kind, id),
    kind,
    label: name,
    status: null,
    value: id,
    cards: visible.filter((t) => t.assignees.some((a) => a.id === id)).sort(byPosition),
  }));
  groups.push({
    key: groupKey(kind, null),
    kind,
    label: "Unassigned",
    status: null,
    value: null,
    cards: visible.filter((t) => t.assignees.length === 0).sort(byPosition),
  });
  return groups;
}

export type DropPlan =
  | { type: "status"; status: TaskStatus }
  | { type: "story"; storyId: string | null }
  | { type: "offering"; offeringId: string | null }
  | { type: "owner"; assigneeIds: string[] };

export function planDrop(input: {
  kind: BoardGroupKind;
  task: Pick<ProgressTask, "status" | "storyId" | "assignees" | "offeringId">;
  fromKey: string;
  toKey: string;
}): DropPlan | null {
  const { kind, task, fromKey, toKey } = input;
  if (fromKey === toKey) return null;
  if (toKey === RAIL_KEY) return task.status === "Backlog" ? null : { type: "status", status: "Backlog" };

  if (kind === "status") return { type: "status", status: toKey as TaskStatus };

  const target = toKey.slice(kind.length + 1);
  const targetId = target === NONE ? null : target;

  if (kind === "story") {
    return (task.storyId ?? null) === targetId ? null : { type: "story", storyId: targetId };
  }

  if (kind === "offering") {
    return (task.offeringId ?? null) === targetId ? null : { type: "offering", offeringId: targetId };
  }

  const source = fromKey.startsWith("owner:") ? fromKey.slice("owner:".length) : null;
  const sourceId = source === NONE ? null : source;
  const current = task.assignees.map((a) => a.id);
  const next = current.filter((id) => id !== sourceId);
  if (targetId && !next.includes(targetId)) next.push(targetId);
  const same = next.length === current.length && next.every((id) => current.includes(id));
  return same ? null : { type: "owner", assigneeIds: next };
}

export type DeadlineChip = { label: string; tone: "late" | "soon" | "plain" };

export function deadlineChip(
  task: Pick<ProgressTask, "dueAt" | "dueAtDefault" | "status">,
  todayMs: number,
): DeadlineChip | null {
  if (!task.dueAt) return null;
  const due = utcDayMs(new Date(task.dueAt).getTime());
  const today = utcDayMs(todayMs);
  const label = `Due ${formatDay(due)}`;
  if (!isTaskFinished(task)) {
    if (due < today) return { label, tone: "late" };
    if (due - today <= 2 * DAY_MS) return { label, tone: "soon" };
  }
  return task.dueAtDefault ? null : { label, tone: "plain" };
}

export function carryLabel(
  task: Pick<ProgressTask, "carryCount">,
  sprintStart: number | null,
  sprints: readonly Pick<FlatSprint, "number" | "startsOn" | "termCode">[],
): { label: string; heavy: boolean } | null {
  if (task.carryCount < 1 || sprintStart === null) return null;
  const at = sprints.findIndex((s) => s.startsOn === sprintStart);
  if (at < 0) return null;
  const here = sprints[at]!;
  const origin = sprints[Math.max(0, at - task.carryCount)]!;
  const from = origin.termCode === here.termCode ? `From sprint ${origin.number}` : `From ${origin.termCode} sprint ${origin.number}`;
  return { label: task.carryCount === 1 ? from : `${from} · ${task.carryCount}×`, heavy: task.carryCount >= 3 };
}

export type WrapUp = {
  previous: FlatSprint;
  current: FlatSprint;
  done: number;
  moved: ProgressTask[];
  repeat: number;
};

export const WRAP_UP_DAYS = 3;

export function wrapUpFor(input: {
  tasks: readonly ProgressTask[];
  sprints: readonly FlatSprint[];
  selected: FlatSprint | null;
  isCurrent: boolean;
  todayMs: number;
}): WrapUp | null {
  const { tasks, sprints, selected, isCurrent, todayMs } = input;
  if (!selected || !isCurrent) return null;
  if (utcDayMs(todayMs) - selected.startsOn >= WRAP_UP_DAYS * DAY_MS) return null;
  const index = sprints.findIndex((s) => s.startsOn === selected.startsOn);
  const previous = index > 0 ? sprints[index - 1]! : null;
  if (!previous) return null;

  const moved = tasks.filter(
    (t) =>
      t.carriedAt !== null &&
      new Date(t.carriedAt).getTime() >= selected.startsOn &&
      t.sprintStartsOn === selected.startsOn &&
      !isTaskFinished(t),
  );
  if (moved.length === 0) return null;
  const done = tasks.filter((t) => {
    if (t.status !== "Done" || !t.completedAt) return false;
    const at = new Date(t.completedAt).getTime();
    return at >= previous.startsOn && at < selected.startsOn;
  }).length;
  return { previous, current: selected, done, moved, repeat: moved.filter((t) => t.carryCount >= 3).length };
}

export function wrapUpDismissKey(boardId: string, sprintStartsOn: number): string {
  return `dali.progress.wrapup.${boardId}.${sprintStartsOn}`;
}

export function overlapsSprint(m: { startsOn: number; endsOn: number }, sprint: Pick<FlatSprint, "startsOn" | "endsOn">) {
  return m.startsOn <= sprint.endsOn && m.endsOn >= sprint.startsOn;
}

export function sprintTasks(
  tasks: readonly ProgressTask[],
  sprint: FlatSprint | null,
): ProgressTask[] {
  if (!sprint) return tasks.filter((t) => t.status !== "Backlog");
  return tasks.filter((t) => t.status !== "Backlog" && t.sprintStartsOn === sprint.startsOn);
}
