import type { TaskStatus } from "~/projects/lib/task-board";

/** Tasks outside Backlog need a deadline, so an undated draft starts there and
 *  moves to To do once dated. A status the author picked always wins. */
export function composerStatus(picked: TaskStatus | null, dueDate: string): TaskStatus {
  return picked ?? (dueDate ? "Todo" : "Backlog");
}

export function composerNeedsDate(status: TaskStatus, dueDate: string): boolean {
  return status !== "Backlog" && !dueDate;
}
