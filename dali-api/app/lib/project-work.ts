import { formatDay } from "~/lib/display";
import { DAY_MS, easternToday, utcDayMs } from "~/lib/lab-weeks.shared";
import { APPLICATION_TZ, zonedDayEndUtc } from "~/lib/timezone";
import { DEFAULT_ATTENTION_SETTINGS } from "~/projects/lib/attention";
import { isOverdue } from "~/projects/progress/state";

export const OPEN_WORK_STATUSES = ["Todo", "InProgress", "InReview"] as const;

export type ProjectWorkItem = {
  id: string;
  title: string;
  projectId: string;
  projectName: string;
  status: (typeof OPEN_WORK_STATUSES)[number];
  dueAt: string | null;
  activityAt: string;
  link: string;
  /** Known once it's marked done: an assignee outside the project can finish a task but not reopen it. */
  canReopen?: boolean;
};

export type ProjectWorkMeta = {
  kind: "overdue" | "stale" | "review" | "due" | "none";
  warn: boolean;
  text: string;
};

/** When a task due on this day is late: the end of that day in Eastern time. */
export function taskDeadline(dueAt: Date): Date {
  return zonedDayEndUtc(dueAt.getUTCFullYear(), dueAt.getUTCMonth() + 1, dueAt.getUTCDate(), APPLICATION_TZ);
}

// One line per card, most pressing first: overdue beats stale beats review.
// Thresholds match the project status bar (computeProjectStatus).
export function projectWorkMeta(
  item: Pick<ProjectWorkItem, "status" | "dueAt" | "activityAt">,
  now: Date = new Date(),
  staleDays: number = DEFAULT_ATTENTION_SETTINGS.inProgressQuietDays,
): ProjectWorkMeta {
  const nowMs = now.getTime();
  if (item.dueAt && isOverdue(item, easternToday(now))) {
    return { kind: "overdue", warn: true, text: `Overdue · was due ${formatDay(item.dueAt, "UTC")}` };
  }
  if (item.status === "InProgress") {
    const idle = Math.floor((nowMs - new Date(item.activityAt).getTime()) / DAY_MS);
    if (idle >= staleDays) {
      return { kind: "stale", warn: true, text: `No updates in ${idle} days` };
    }
  }
  if (item.status === "InReview") return { kind: "review", warn: false, text: "In review" };
  if (item.dueAt) return { kind: "due", warn: false, text: `Due ${formatDay(item.dueAt, "UTC")}` };
  return { kind: "none", warn: false, text: "No due date" };
}

const DUE_GROUPS = ["Overdue", "Next 7 days", "Later", "No due date"] as const;

function dueGroup(dueAt: string | null, today: number): (typeof DUE_GROUPS)[number] {
  if (!dueAt) return "No due date";
  if (isOverdue({ dueAt, status: "Todo" }, today)) return "Overdue";
  return utcDayMs(new Date(dueAt).getTime()) < today + 7 * DAY_MS ? "Next 7 days" : "Later";
}

/** Rows under when they are due, empty groups left out. Rows keep their order inside a group. */
export function groupByDue<T>(rows: T[], dueAt: (row: T) => string | null, now: Date = new Date()) {
  const today = easternToday(now);
  return DUE_GROUPS.map((label) => ({
    label,
    rows: rows.filter((row) => dueGroup(dueAt(row), today) === label),
  })).filter((group) => group.rows.length > 0);
}
