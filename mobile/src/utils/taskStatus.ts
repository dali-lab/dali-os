import type { StatusColor } from '../theme';
import type { TaskStatus } from '../types/project';

export const TASK_STATUSES: TaskStatus[] = ['Backlog', 'Todo', 'InProgress', 'InReview', 'Done', 'Cancelled'];

export const STATUS_META: Record<TaskStatus, { label: string; color: StatusColor }> = {
  Backlog: { label: 'Backlog', color: 'unset' },
  Todo: { label: 'To do', color: 'queued' },
  InProgress: { label: 'In progress', color: 'active' },
  InReview: { label: 'In review', color: 'waiting' },
  Done: { label: 'Done', color: 'done' },
  Cancelled: { label: 'Cancelled', color: 'stopped' },
};

const NEXT_STEP: Record<TaskStatus, { status: TaskStatus; label: string } | null> = {
  Backlog: { status: 'Todo', label: 'Move to To do' },
  Todo: { status: 'InProgress', label: 'Start task' },
  InProgress: { status: 'InReview', label: 'Send to review' },
  InReview: { status: 'Done', label: 'Mark as done' },
  Done: null,
  Cancelled: null,
};

export function nextStep(status: TaskStatus) {
  return NEXT_STEP[status];
}

export function isClosed(status: TaskStatus) {
  return status === 'Done' || status === 'Cancelled';
}
