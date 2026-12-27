import { useCallback } from "react";
import { useRevalidator } from "react-router";
import { useOptimisticBoardMove } from "~/components/board/useOptimisticBoardMove";
import type { TaskStatus } from "~/projects/lib/task-board";
import { useProgress } from "../context";
import type { FlatSprint } from "../sprints";
import type { ProgressTask } from "../types";
import { createProjectTask, sendOrThrow as send, useMoveTaskStatus } from "../task-client";
import type { DropPlan } from "./model";

export function useBoardActions(allTasks: ProgressTask[], sprint: FlatSprint | null) {
  const { projectId, options, data, currentUserId, currentUserName } = useProgress();
  const moveStatus = useMoveTaskStatus();
  const revalidator = useRevalidator();
  const { items, move, error, setError, setItems } = useOptimisticBoardMove<ProgressTask>(allTasks);

  const refresh = useCallback(() => {
    if (revalidator.state === "idle") void revalidator.revalidate();
  }, [revalidator]);

  const nameOf = useCallback(
    (id: string) => {
      if (id === currentUserId) return currentUserName;
      return (
        data.members.find((m) => m.id === id)?.name ??
        items.flatMap((t) => t.assignees).find((a) => a.id === id)?.name ??
        ""
      );
    },
    [data.members, items, currentUserId, currentUserName],
  );

  const sprintIso = sprint ? new Date(sprint.startsOn).toISOString() : null;

  const moveToStatus = useCallback(
    (task: ProgressTask, status: TaskStatus, orderedIds: string[]) => {
      const needsSprint = !!sprint && status !== "Backlog" && task.sprintStartsOn !== sprint.startsOn;
      const nextPosition = Math.max(-1, ...items.filter((t) => t.status === status).map((t) => t.position)) + 1;
      move(
        (cur) =>
          cur.map((t) =>
            t.id === task.id
              ? {
                  ...t,
                  status,
                  position: nextPosition,
                  sprintStartsOn: status === "Backlog" ? null : needsSprint ? sprint!.startsOn : t.sprintStartsOn,
                }
              : t,
          ),
        async () => {
          if (needsSprint) await send(`/api/tasks/${task.id}`, "PATCH", { sprintStartsOn: sprintIso });
          await moveStatus(
            task,
            { status, orderedIds: orderedIds.includes(task.id) ? orderedIds : [...orderedIds, task.id] },
            {
              onAssigned: (assignedId) => {
                const assignee = { id: assignedId, name: nameOf(assignedId) };
                setItems((cur) => cur.map((t) => (t.id === task.id ? { ...t, assignees: [assignee] } : t)));
              },
              onUndo: () => setItems((cur) => cur.map((t) => (t.id === task.id ? { ...t, assignees: [] } : t))),
              onUndone: refresh,
              onUndoFailed: setError,
            },
          );
          refresh();
        },
      );
    },
    [items, move, moveStatus, nameOf, refresh, setError, setItems, sprint, sprintIso],
  );

  const drop = useCallback(
    (task: ProgressTask, plan: DropPlan, orderedIds: string[]) => {
      if (plan.type === "status") return moveToStatus(task, plan.status, orderedIds);
      if (plan.type === "story") {
        const story = options.stories.find((s) => s.id === plan.storyId);
        return move(
          (cur) =>
            cur.map((t) =>
              t.id === task.id ? { ...t, storyId: plan.storyId, epicId: story ? story.epicId : t.epicId } : t,
            ),
          async () => {
            await send(`/api/tasks/${task.id}`, "PATCH", { storyId: plan.storyId });
            refresh();
          },
        );
      }
      if (plan.type === "offering") {
        return move(
          (cur) => cur.map((t) => (t.id === task.id ? { ...t, offeringId: plan.offeringId } : t)),
          async () => {
            await send(`/api/tasks/${task.id}`, "PATCH", { offeringId: plan.offeringId });
            refresh();
          },
        );
      }
      move(
        (cur) =>
          cur.map((t) =>
            t.id === task.id
              ? { ...t, assignees: plan.assigneeIds.map((id) => ({ id, name: nameOf(id) })) }
              : t,
          ),
        async () => {
          await send(`/api/tasks/${task.id}`, "PATCH", { assigneeIds: plan.assigneeIds });
          refresh();
        },
      );
    },
    [move, moveToStatus, nameOf, options.stories, refresh],
  );

  const toBacklog = useCallback(
    (task: ProgressTask) => moveToStatus(task, "Backlog", []),
    [moveToStatus],
  );

  const split = useCallback(
    async (task: ProgressTask) => {
      setError(null);
      try {
        await createProjectTask(projectId, {
          title: `${task.title} (continued)`,
          status: "Todo",
          ...(task.storyId ? { storyId: task.storyId } : {}),
          ...(task.offeringId ? { offeringId: task.offeringId } : {}),
          ...(task.assignees.length > 0 ? { assigneeIds: task.assignees.map((a) => a.id) } : {}),
          ...(sprintIso ? { sprintStartsOn: sprintIso } : {}),
        });
        await send(`/api/tasks/${task.id}/move`, "POST", { status: "Done" });
        refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not split the task");
      }
    },
    [projectId, refresh, setError, sprintIso],
  );

  return { items, error, setError, drop, moveToStatus, toBacklog, split };
}
