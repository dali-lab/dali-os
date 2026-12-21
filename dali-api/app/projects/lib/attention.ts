import { DAY_MS, utcDayMs } from "~/lib/lab-weeks.shared";

export type AttentionSettings = {
  inProgressQuietDays: number;
  inReviewQuietDays: number;
  carrySprints: number;
};

export const DEFAULT_ATTENTION_SETTINGS: AttentionSettings = {
  inProgressQuietDays: 10,
  inReviewQuietDays: 5,
  carrySprints: 3,
};

export const ATTENTION_JOB = "task-sprints";

export const ATTENTION_SETTING_DEFS: {
  key: keyof AttentionSettings;
  label: string;
  unit: string;
  min: number;
  max: number;
  default: number;
}[] = [
  { key: "inProgressQuietDays", label: "In progress counts as quiet after", unit: "days", min: 1, max: 60, default: 10 },
  { key: "inReviewQuietDays", label: "In review counts as quiet after", unit: "days", min: 1, max: 60, default: 5 },
  { key: "carrySprints", label: "Flag a task moved this many sprints running", unit: "sprints", min: 1, max: 20, default: 3 },
];

export function resolveAttentionSettings(stored: unknown): AttentionSettings {
  const raw = (stored ?? {}) as Record<string, unknown>;
  const out = { ...DEFAULT_ATTENTION_SETTINGS };
  for (const def of ATTENTION_SETTING_DEFS) {
    const value = raw[def.key];
    if (typeof value === "number" && Number.isFinite(value) && value >= def.min && value <= def.max) out[def.key] = value;
  }
  return out;
}

export const ATTENTION_FLAG = "progress-attention";

export type TaskReason = "quiet-in-progress" | "quiet-in-review" | "carried" | "unassigned-in-sprint";

export const TASK_REASONS: readonly TaskReason[] = [
  "quiet-in-progress",
  "quiet-in-review",
  "carried",
  "unassigned-in-sprint",
];

export type EpicReason = "past-end" | "no-tasks";

type Instant = string | number | Date;

export type AttentionTask = {
  status: string;
  activityAt: Instant;
  attentionAckAt?: Instant | null;
  carryCount: number;
  sprintStartsOn: number | null;
  assigneeCount: number;
  archived?: boolean;
};

const OPEN = new Set(["Todo", "InProgress", "InReview"]);

function ms(value: Instant): number {
  return value instanceof Date ? value.getTime() : typeof value === "number" ? value : Date.parse(value);
}

export function quietSince(task: Pick<AttentionTask, "activityAt" | "attentionAckAt">): number {
  const activity = ms(task.activityAt);
  const ack = task.attentionAckAt ? ms(task.attentionAckAt) : Number.NEGATIVE_INFINITY;
  return Math.max(activity, ack);
}

export function quietDays(task: Pick<AttentionTask, "activityAt" | "attentionAckAt">, nowMs: number): number {
  return Math.max(0, Math.floor((nowMs - quietSince(task)) / DAY_MS));
}

export function taskAttention(
  task: AttentionTask,
  settings: AttentionSettings,
  nowMs: number,
  currentSprintStart: number | null,
): TaskReason[] {
  if (task.archived || !OPEN.has(task.status)) return [];
  const reasons: TaskReason[] = [];
  const idle = nowMs - quietSince(task);
  if (task.status === "InProgress" && idle >= settings.inProgressQuietDays * DAY_MS) reasons.push("quiet-in-progress");
  if (task.status === "InReview" && idle >= settings.inReviewQuietDays * DAY_MS) reasons.push("quiet-in-review");
  if (task.carryCount >= settings.carrySprints) reasons.push("carried");
  if (
    currentSprintStart !== null &&
    task.sprintStartsOn === currentSprintStart &&
    task.assigneeCount === 0
  ) {
    reasons.push("unassigned-in-sprint");
  }
  return reasons;
}

export function attentionChip(reason: TaskReason, task: Pick<AttentionTask, "activityAt" | "attentionAckAt" | "carryCount">, nowMs: number): string {
  switch (reason) {
    case "quiet-in-progress":
      return `${quietDays(task, nowMs)} days`;
    case "quiet-in-review":
      return `In review ${quietDays(task, nowMs)} days`;
    case "carried":
      return `Moved ${task.carryCount} sprints running`;
    case "unassigned-in-sprint":
      return "No one on it";
  }
}

export function attentionReasonText(reason: TaskReason, task: Pick<AttentionTask, "activityAt" | "attentionAckAt" | "carryCount">, nowMs: number): string {
  switch (reason) {
    case "quiet-in-progress":
      return `In progress for ${quietDays(task, nowMs)} days with no change`;
    case "quiet-in-review":
      return `In review for ${quietDays(task, nowMs)} days with no change`;
    case "carried":
      return `Moved ${task.carryCount} sprints running`;
    case "unassigned-in-sprint":
      return "In this sprint with nobody on it";
  }
}

export type AttentionSprint = { number: number; startsOn: number; endsOn: number };

export type AttentionEpic = {
  id: string;
  startsAt: Instant | null;
  endsAt: Instant | null;
  archived?: boolean;
  closed?: boolean;
};

export type EpicTask = {
  status: string;
  dueAt: Instant | null;
  startsAt?: Instant | null;
  sprintStartsOn: number | null;
};

export type EpicAttention =
  | { reason: "past-end"; openCount: number; daysOver: number; suggestedEnd: AttentionSprint | null }
  | { reason: "no-tasks" };

export const NO_TASKS_AFTER_DAYS = 7;

function sprintOf(ms: number, sprints: readonly AttentionSprint[]): AttentionSprint | null {
  const day = utcDayMs(ms);
  return sprints.find((s) => day >= s.startsOn && day <= s.endsOn) ?? null;
}

function taskSprint(task: EpicTask, sprints: readonly AttentionSprint[]): AttentionSprint | null {
  if (task.sprintStartsOn !== null) return sprints.find((s) => s.startsOn === task.sprintStartsOn) ?? null;
  const date = task.dueAt ?? task.startsAt ?? null;
  return date === null ? null : sprintOf(ms(date), sprints);
}

export function suggestEpicEnd(
  openTasks: readonly EpicTask[],
  sprints: readonly AttentionSprint[],
  nowMs: number,
): AttentionSprint | null {
  let latest: AttentionSprint | null = null;
  for (const task of openTasks) {
    const s = taskSprint(task, sprints);
    if (s && (!latest || s.startsOn > latest.startsOn)) latest = s;
  }
  const current = sprintOf(nowMs, sprints);
  if (latest && current && latest.startsOn < current.startsOn) latest = current;
  return latest ?? current;
}

export function epicAttention(
  epic: AttentionEpic,
  tasks: readonly EpicTask[],
  sprints: readonly AttentionSprint[],
  nowMs: number,
): EpicAttention[] {
  if (epic.archived || epic.closed) return [];
  const out: EpicAttention[] = [];
  const today = utcDayMs(nowMs);
  const endDay = epic.endsAt ? utcDayMs(ms(epic.endsAt)) : null;
  const open = tasks.filter((t) => OPEN.has(t.status) || t.status === "Backlog");
  if (endDay !== null && endDay < today && open.length > 0) {
    out.push({
      reason: "past-end",
      openCount: open.length,
      daysOver: Math.floor((today - endDay) / DAY_MS),
      suggestedEnd: suggestEpicEnd(open, sprints, nowMs),
    });
  }
  const running = endDay === null || endDay >= today;
  if (epic.startsAt && running && tasks.length === 0 && ms(epic.startsAt) <= nowMs - NO_TASKS_AFTER_DAYS * DAY_MS) {
    out.push({ reason: "no-tasks" });
  }
  return out;
}

export type PastEndEpic = { id: string; title: string; openCount: number; daysOver: number; suggestedEnd: AttentionSprint | null };
export type NoTaskEpic = { id: string; title: string };

export type CheckInTask = AttentionTask & {
  id: string;
  title: string;
  assignees: readonly { id: string; name: string }[];
};

export type CheckInRow =
  | { kind: "epics-past-end"; epics: PastEndEpic[] }
  | { kind: "epics-no-tasks"; epics: NoTaskEpic[] }
  | { kind: "task"; reason: TaskReason; task: CheckInTask };

export function epicsPhrase(count: number, tail: string): string {
  return `${count} ${count === 1 ? "epic" : "epics"} ${tail}`;
}

export function buildCheckInRows(input: {
  tasks: readonly CheckInTask[];
  epics: readonly (AttentionEpic & { title: string; tasks: readonly EpicTask[] })[];
  sprints: readonly AttentionSprint[];
  settings: AttentionSettings;
  nowMs: number;
  currentSprintStart: number | null;
}): CheckInRow[] {
  const { tasks, epics, sprints, settings, nowMs, currentSprintStart } = input;
  const rows: CheckInRow[] = [];
  const pastEnd: PastEndEpic[] = [];
  const noTasks: NoTaskEpic[] = [];
  for (const epic of epics) {
    for (const hit of epicAttention(epic, epic.tasks, sprints, nowMs)) {
      if (hit.reason === "past-end") pastEnd.push({ id: epic.id, title: epic.title, ...hit });
      else noTasks.push({ id: epic.id, title: epic.title });
    }
  }
  if (pastEnd.length > 0) rows.push({ kind: "epics-past-end", epics: pastEnd });
  if (noTasks.length > 0) rows.push({ kind: "epics-no-tasks", epics: noTasks });
  for (const task of tasks) {
    const [reason] = taskAttention(task, settings, nowMs, currentSprintStart);
    if (reason) rows.push({ kind: "task", reason, task });
  }
  return rows;
}
