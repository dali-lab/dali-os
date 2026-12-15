import { TASK_STATUS_LABELS, type TaskStatus } from "~/projects/lib/task-board";

export type StatusLabelKind = "Standard" | "CoreBoard" | "EducationBoard" | "AlumniOutreach";

const OUTREACH_LABELS: Record<TaskStatus, string> = {
  Backlog: "Backlog",
  Todo: "Not asked",
  InProgress: "Asked",
  InReview: "Replied",
  Done: "Confirmed",
  Cancelled: "Declined",
};

export function statusLabelsFor(kind: string | null | undefined): Record<TaskStatus, string> {
  return kind === "AlumniOutreach" ? OUTREACH_LABELS : TASK_STATUS_LABELS;
}

export function statusLabelFor(kind: string | null | undefined, status: TaskStatus): string {
  return statusLabelsFor(kind)[status];
}
