import type { AttentionSettings } from "~/projects/lib/attention";
import type { ProjectChecklistItem } from "~/core/lib/milestones";
import type { BoardSprint, SprintAnchorKind } from "~/lib/board-sprints.shared";
import type { YearColumn } from "~/education/lib/taskboard/year-columns";
import type { TimelineEpic } from "~/projects/lib/timeline-types";
import type { TaskBoardOptions, TaskCardModel, TaskStatus } from "~/projects/lib/task-board";

export type BoardKind = "Standard" | "CoreBoard" | "EducationBoard" | "AlumniOutreach";

export type ProgressTerm = {
  id: string;
  code: string;
  startMs: number;
  endMs: number;
  runs: boolean;
  sprints: BoardSprint[];
};

export type LabMilestone = {
  id: string;
  termId: string;
  week: number;
  kind: string;
  title: string;
  notes: string | null;
  startsOn: number;
  endsOn: number;
  dueOn?: string | null;
  checklist?: ProjectChecklistItem[];
};

export type ProgressRollup = { computed: TaskStatus; override: TaskStatus | null; effective: TaskStatus };

export type ProgressTaskFields = {
  sprintStartsOn: number | null;
  carryCount: number;
  carriedAt: string | null;
  completedAt: string | null;
  dueAtDefault: boolean;
  offeringId: string | null;
  attentionAckAt?: string | null;
  outreach: { alumId: string | null; lastContactedAt: string | null } | null;
};

export type ProgressTask = TaskCardModel & ProgressTaskFields;

export type ProgressMember = { id: string; name: string; photoUrl: string | null };

export type MeetingOption = { id: string; title: string };

export type ProgressBoardData = {
  boardKind: BoardKind;
  projectId: string;
  projectName: string;
  teamSizes: Record<string, number>;
  anchor: SprintAnchorKind;
  weekday: number | null;
  meetingId: string | null;
  todayMs: number;
  terms: ProgressTerm[];
  currentTermId: string | null;
  currentSprintStart: number | null;
  canEditSettings: boolean;
  meetingOptions: MeetingOption[];
  labMilestones: LabMilestone[];
  members: ProgressMember[];
  rollups: { stories: Record<string, ProgressRollup>; epics: Record<string, ProgressRollup> };
  taskFields: Record<string, ProgressTaskFields>;
  educationTerm?: { code: string; startMs: number; endMs: number } | null;
  attention?: ProgressAttention | null;
};

export type ProgressAttention = {
  settings: AttentionSettings;
  nowMs: number;
  autoClosed: { id: string; title: string }[];
  epics: { id: string; title: string; startsAt: string | null; endsAt: string | null }[];
};

export const EMPTY_TASK_FIELDS: ProgressTaskFields = {
  sprintStartsOn: null,
  carryCount: 0,
  carriedAt: null,
  completedAt: null,
  dueAtDefault: false,
  offeringId: null,
  outreach: null,
};

export function mergeTaskFields(
  tasks: readonly TaskCardModel[],
  fields: Record<string, ProgressTaskFields>,
): ProgressTask[] {
  return tasks.map((t) => ({ ...t, ...(fields[t.id] ?? EMPTY_TASK_FIELDS) }));
}

export type EducationTimelineData = {
  academicYear: number;
  columns: YearColumn[];
  offerings: {
    id: string;
    title: string;
    type: string;
    status: string;
    iconEmoji: string | null;
    startsOn: string | null;
    endsOn: string | null;
    sessions: { id: string; sequence: number; title: string | null; date: string }[];
  }[];
};

export type ProgressTimelineData = {
  education?: EducationTimelineData;
  epics: TimelineEpic[];
  terms: { code: string; startsAt: string; endsAt: string }[];
  storyPriorities?: Record<string, string | null>;
  teamSizes?: Record<string, number>;
};

export type ProgressShellProps = {
  data: ProgressBoardData;
  tasks: TaskCardModel[];
  options: TaskBoardOptions;
  canEdit: boolean;
  currentUserId: string;
  currentUserName: string;
  timeline: ProgressTimelineData | null;
};
