import { useCallback } from "react";
import { useRevalidator } from "react-router";
import { useToast } from "~/components/ui/toast";
import { useOptimisticBoardMove } from "~/components/board/useOptimisticBoardMove";
import type { TaskStatus } from "~/projects/lib/task-board";
import { useProgress } from "../context";
import type { FlatSprint } from "../sprints";
import type { ProgressTask } from "../types";
import type { DropPlan } from "./model";

async function send(url: string, method: string, body?: unknown): Promise<Record<string, unknown>> {
  const res = await fetch(url, {
    method,
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new Error(typeof json.error === "string" ? json.error : `Request failed: ${res.status}`);
  return json;
}

export type NewCardInput = {
  title: string;
  status: TaskStatus;
  storyId: string | null;
  ownerIds: string[];
};

export function useBoardActions(allTasks: ProgressTask[], sprint: FlatSprint | null) {
  const { projectId, options, data, currentUserId, currentUserName } = useProgress();
  const toast = useToast();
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
          const result = await send(`/api/tasks/${task.id}/move`, "POST", {
            status,
            orderedIds: orderedIds.includes(task.id) ? orderedIds : [...orderedIds, task.id],
          });
          const assignedId = typeof result.autoAssignedUserId === "string" ? result.autoAssignedUserId : null;
          if (assignedId) {
            const assignee = { id: assignedId, name: nameOf(assignedId) };
            setItems((cur) => cur.map((t) => (t.id === task.id ? { ...t, assignees: [assignee] } : t)));
            toast.success(`${task.title} is now assigned to you.`, {
              actions: [
                {
                  label: "Undo",
                  onClick: () => {
                    setItems((cur) => cur.map((t) => (t.id === task.id ? { ...t, assignees: [] } : t)));
                    send(`/api/tasks/${task.id}`, "PATCH", { assigneeIds: [] })
                      .then(refresh)
                      .catch((e) => setError(e instanceof Error ? e.message : "Undo failed"));
                  },
                },
              ],
            });
          }
          refresh();
        },
      );
    },
    [items, move, nameOf, refresh, setError, setItems, sprint, sprintIso, toast],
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

  const addTask = useCallback(
    async (input: NewCardInput): Promise<boolean> => {
      setError(null);
      try {
        const created = await send(`/api/projects/${projectId}/tasks`, "POST", {
          title: input.title,
          status: input.status,
          ...(input.storyId ? { storyId: input.storyId } : {}),
          ...(sprintIso ? { sprintStartsOn: sprintIso } : {}),
        });
        const id = String(created.id);
        if (input.ownerIds.length > 0) {
          await send(`/api/tasks/${id}`, "PATCH", { assigneeIds: input.ownerIds });
        }
        const story = options.stories.find((s) => s.id === input.storyId);
        const now = new Date().toISOString();
        const card: ProgressTask = {
          id,
          title: input.title,
          description: null,
          status: input.status,
          priority: "Normal",
          position: Math.max(-1, ...items.filter((t) => t.status === input.status).map((t) => t.position)) + 1,
          dueAt: typeof created.dueAt === "string" ? created.dueAt : null,
          startsAt: null,
          epicId: story?.epicId ?? null,
          storyId: input.storyId,
          dependsOn: [],
          checklist: null,
          assignees: input.ownerIds.map((oid) => ({ id: oid, name: nameOf(oid) })),
          domain: null,
          githubIssueUrl: null,
          githubIssueNumber: null,
          files: [],
          commentCount: 0,
          createdBy: { id: currentUserId, name: currentUserName },
          createdAt: now,
          activityAt: now,
          hasUnread: false,
          sprintStartsOn: sprint?.startsOn ?? null,
          carryCount: 0,
          carriedAt: null,
          completedAt: null,
          dueAtDefault: created.dueAtDefault === true,
          offeringId: null,
        };
        setItems((cur) => [...cur, card]);
        refresh();
        return true;
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not add the task");
        return false;
      }
    },
    [currentUserId, currentUserName, items, nameOf, options.stories, projectId, refresh, setError, setItems, sprint, sprintIso],
  );

  const toBacklog = useCallback(
    (task: ProgressTask) => moveToStatus(task, "Backlog", []),
    [moveToStatus],
  );

  const split = useCallback(
    async (task: ProgressTask) => {
      setError(null);
      try {
        const created = await send(`/api/projects/${projectId}/tasks`, "POST", {
          title: `${task.title} (continued)`,
          status: "Todo",
          ...(task.storyId ? { storyId: task.storyId } : {}),
          ...(sprintIso ? { sprintStartsOn: sprintIso } : {}),
        });
        if (task.assignees.length > 0) {
          await send(`/api/tasks/${String(created.id)}`, "PATCH", { assigneeIds: task.assignees.map((a) => a.id) });
        }
        await send(`/api/tasks/${task.id}/move`, "POST", { status: "Done" });
        refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not split the task");
      }
    },
    [projectId, refresh, setError, sprintIso],
  );

  return { items, error, setError, drop, moveToStatus, addTask, toBacklog, split };
}
