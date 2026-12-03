import type { Tone } from "./hover";

export const TONE_DOT: Record<Tone, string> = {
  backlog: "bg-[var(--os-status-backlog-edge)]",
  todo: "bg-[var(--os-status-todo-edge)]",
  progress: "bg-[var(--os-status-progress-edge)]",
  review: "bg-[var(--os-status-review-edge)]",
  done: "bg-[var(--os-status-done-edge)]",
  cancelled: "bg-[var(--os-status-cancelled-edge)]",
};

export const TONE_FILL: Record<Tone, string> = {
  backlog: "bg-[var(--os-status-backlog-fill)]",
  todo: "bg-[var(--os-status-todo-fill)]",
  progress: "bg-[var(--os-status-progress-fill)]",
  review: "bg-[var(--os-status-review-fill)]",
  done: "bg-[var(--os-status-done-fill)]",
  cancelled: "bg-[var(--os-status-cancelled-fill)]",
};

export const TONE_EDGE: Record<Tone, string> = {
  backlog: "border-[var(--os-status-backlog-edge)]",
  todo: "border-[var(--os-status-todo-edge)]",
  progress: "border-[var(--os-status-progress-edge)]",
  review: "border-[var(--os-status-review-edge)]",
  done: "border-[var(--os-status-done-edge)]",
  cancelled: "border-[var(--os-status-cancelled-edge)]",
};

export const TONE_INK: Record<Tone, string> = {
  backlog: "text-[var(--os-status-backlog-ink)]",
  todo: "text-[var(--os-status-todo-ink)]",
  progress: "text-[var(--os-status-progress-ink)]",
  review: "text-[var(--os-status-review-ink)]",
  done: "text-[var(--os-status-done-ink)]",
  cancelled: "text-[var(--os-status-cancelled-ink)]",
};
