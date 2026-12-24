/**
 * What a status means, whatever a page calls it. Every status in the app maps
 * onto one of these, and each has one dot color on boards, lists and records.
 *
 *   unset    nothing yet, or over: draft, backlog, ended, cleared
 *   queued   planned: to do, scheduled, interview
 *   active   moving: new, in progress, submitted, ready to send
 *   waiting  needs someone: in review, needs review, deciding
 *   done     finished or good: done, accepted, sent, live, open for applications
 *   stopped  ended badly, or late: rejected, cancelled, overdue
 */
export type StatusMeaning = "unset" | "queued" | "active" | "waiting" | "done" | "stopped";

export const STATUS_DOT: Record<StatusMeaning, string> = {
  unset: "bg-os-dot-unset",
  queued: "bg-os-dot-queued",
  active: "bg-os-dot-active",
  waiting: "bg-os-dot-waiting",
  done: "bg-os-dot-done",
  stopped: "bg-os-dot-stopped",
};
