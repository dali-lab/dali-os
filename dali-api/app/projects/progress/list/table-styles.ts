import type { PillTone } from "~/components/ui/Pill";
import type { TaskStatus } from "~/projects/lib/task-board";

export const TH = "whitespace-nowrap px-3 py-2.5 text-left text-xs font-semibold text-os-muted first:pl-4 last:pr-4";
export const TD = "px-3 py-2.5 text-sm first:pl-4 last:pr-4";

export const STATUS_TONES: Record<TaskStatus, PillTone> = {
  Backlog: "neutral",
  Todo: "neutral",
  InProgress: "accent",
  InReview: "warning",
  Done: "success",
  Cancelled: "neutral",
};
