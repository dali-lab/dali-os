import { createContext, useContext, useMemo, type ReactNode } from "react";
import { useFeatureFlag } from "~/components/FeatureFlags";
import { boardPolicy } from "~/projects/lib/board-policy";
import type { TaskBoardOptions } from "~/projects/lib/task-board";
import { mergeTaskFields, type ProgressBoardData, type ProgressShellProps, type ProgressTask, type ProgressTimelineData } from "./types";

export type ProgressContextValue = {
  data: ProgressBoardData;
  boardKind: ProgressBoardData["boardKind"];
  projectId: string;
  tasks: ProgressTask[];
  options: TaskBoardOptions;
  canEdit: boolean;
  currentUserId: string;
  currentUserName: string;
  timeline: ProgressTimelineData | null;
};

const ProgressContext = createContext<ProgressContextValue | null>(null);

export function ProgressProvider({ value, children }: { value: ProgressShellProps; children: ReactNode }) {
  const { data, tasks, options, canEdit, currentUserId, currentUserName, timeline } = value;
  const merged = useMemo(() => mergeTaskFields(tasks, data.taskFields), [tasks, data.taskFields]);
  const ctx = useMemo<ProgressContextValue>(
    () => ({
      data,
      boardKind: data.boardKind,
      projectId: data.projectId,
      tasks: merged,
      options,
      canEdit,
      currentUserId,
      currentUserName,
      timeline,
    }),
    [data, merged, options, canEdit, currentUserId, currentUserName, timeline],
  );
  return <ProgressContext.Provider value={ctx}>{children}</ProgressContext.Provider>;
}

export function useProgress(): ProgressContextValue {
  const ctx = useContext(ProgressContext);
  if (!ctx) throw new Error("useProgress must be used inside ProgressProvider");
  return ctx;
}

export function useEpicManagement(): boolean {
  const { boardKind } = useProgress();
  const flag = useFeatureFlag("epic-story-management");
  return flag && boardPolicy(boardKind).epicManagement;
}
