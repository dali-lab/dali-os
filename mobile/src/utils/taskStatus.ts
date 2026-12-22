import type { TaskStatus } from '../types/project';

export const TASK_STATUSES: TaskStatus[] = ['Backlog', 'Todo', 'InProgress', 'InReview', 'Done', 'Cancelled'];

interface StatusMeta {
  label: string;
  dot: string;
  soft: string;
  text: string;
}

export const STATUS_META: Record<TaskStatus, StatusMeta> = {
  Backlog: { label: 'Backlog', dot: 'bg-[#8FA3B5]', soft: 'bg-slate-100', text: 'text-slate-600' },
  Todo: { label: 'To do', dot: 'bg-[#7C5CE0]', soft: 'bg-[#ECE7FB]', text: 'text-[#4A32A0]' },
  InProgress: { label: 'In progress', dot: 'bg-[#00A3A1]', soft: 'bg-[#DDF4F4]', text: 'text-[#137A7A]' },
  InReview: { label: 'In review', dot: 'bg-[#E0930B]', soft: 'bg-[#FCEFD6]', text: 'text-[#7A4D00]' },
  Done: { label: 'Done', dot: 'bg-[#2BA173]', soft: 'bg-[#E3F2EC]', text: 'text-[#2F7A5F]' },
  Cancelled: { label: 'Cancelled', dot: 'bg-[#A9B9C9]', soft: 'bg-slate-100', text: 'text-slate-500' },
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
