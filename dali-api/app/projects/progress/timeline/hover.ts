import { TASK_STATUS_LABELS, type TaskStatus } from "~/projects/lib/task-board";

export type Audience = "team" | "partner";

export type Tone = "backlog" | "todo" | "progress" | "review" | "done" | "cancelled";

const TONES: Record<TaskStatus, Tone> = {
  Backlog: "backlog",
  Todo: "todo",
  InProgress: "progress",
  InReview: "review",
  Done: "done",
  Cancelled: "cancelled",
};

export const STATUS_BY_TONE: Record<Tone, TaskStatus> = {
  backlog: "Backlog",
  todo: "Todo",
  progress: "InProgress",
  review: "InReview",
  done: "Done",
  cancelled: "Cancelled",
};

export function toneOf(status: TaskStatus): Tone {
  return TONES[status];
}

export function statusLabel(status: TaskStatus): string {
  return TASK_STATUS_LABELS[status];
}

export type HoverStatus = { tone: Tone; label: string };

export type EpicHover = {
  kind: "epic";
  kicker: string;
  title: string;
  status: HoverStatus;
  summary: string;
  stories: { title: string; progress: string; tone: Tone }[];
  unstoried: string | null;
  hint: string | null;
};

export type StoryHoverTask = { title: string; tone: Tone; owner: string | null; carried: string | null };

export type StoryHover = {
  kind: "story";
  kicker: string;
  title: string;
  line: string | null;
  status: HoverStatus;
  meta: string;
  tasks: StoryHoverTask[];
  hint: string | null;
};

export type MilestoneHover = {
  kind: "milestone";
  kicker: string;
  title: string;
  dates: string;
  notes: string | null;
  due?: string | null;
  also?: string[];
  footer?: string;
};

export type WeekHover = {
  kind: "week";
  kicker: string;
  title: string;
  dates: string;
  counts: string | null;
  hint: string | null;
};

export type OfferingHover = {
  kind: "offering";
  kicker: string;
  title: string;
  dates: string | null;
  sessions: string;
  openTasks: string;
  draft: boolean;
  hint: string | null;
};

export type AttentionHover = {
  kind: "attention";
  kicker: string;
  title: string;
  body: string;
};

export type HoverModel = EpicHover | StoryHover | MilestoneHover | WeekHover | OfferingHover | AttentionHover;

export type Count = { done: number; total: number };

export function ratio(c: Count | undefined): string {
  return c ? `${c.done}/${c.total}` : "0/0";
}

export function sprintRangeLabel(
  startMs: number | null,
  endMs: number | null,
  sprints: readonly { number: number; startsOn: number; endsOn: number }[],
): string | null {
  if (startMs === null || endMs === null) return null;
  const hit = sprints.filter((s) => s.endsOn >= startMs && s.startsOn <= endMs).map((s) => s.number);
  if (hit.length === 0) return null;
  const lo = Math.min(...hit);
  const hi = Math.max(...hit);
  return lo === hi ? `Sprint ${lo}` : `Sprints ${lo} to ${hi}`;
}

export function epicHintFor(audience: Audience, canEdit: boolean): string | null {
  if (audience === "partner") return null;
  return canEdit ? "Clicking opens the epic. The ends drag to change its weeks." : "Clicking opens the epic.";
}

export function storyHintFor(audience: Audience): string | null {
  return audience === "partner" ? null : "Clicking opens the story panel.";
}

export function weekCountsLine(c: { done: number; movedOn: number; cancelled: number }): string | null {
  const parts = [
    c.done ? `${c.done} done` : null,
    c.movedOn ? `${c.movedOn} moved on` : null,
    c.cancelled ? `${c.cancelled} cancelled` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

export const WEEK_HINT = "Clicking shows this week on the board.";
