import { useCallback } from "react";
import { useToast } from "~/components/ui/toast";
import type { TaskStatus } from "~/projects/lib/task-board";
import { sendJson, type SaveMethod } from "./panels/autosave";

export type CreatedTask = {
  id: string;
  dueAt: string | null;
  dueAtDefault: boolean;
  sprintStartsOn: string | null;
};

export async function sendOrThrow(url: string, method: SaveMethod, body?: unknown): Promise<Record<string, unknown>> {
  const result = await sendJson(url, method, body);
  if (!result.ok) throw new Error(result.error);
  return result.data as Record<string, unknown>;
}

export async function createProjectTask(projectId: string, body: Record<string, unknown>): Promise<CreatedTask> {
  const data = await sendOrThrow(`/api/projects/${encodeURIComponent(projectId)}/tasks`, "POST", body);
  return {
    id: String(data.id),
    dueAt: typeof data.dueAt === "string" ? data.dueAt : null,
    dueAtDefault: data.dueAtDefault === true,
    sprintStartsOn: typeof data.sprintStartsOn === "string" ? data.sprintStartsOn : null,
  };
}

export type StatusMoveHooks = {
  onAssigned?: (userId: string) => void;
  onUndo?: () => void;
  onUndone?: () => void;
  onUndoFailed?: (message: string) => void;
};

export function useMoveTaskStatus() {
  const toast = useToast();
  return useCallback(
    async (
      task: { id: string; title: string },
      body: { status: TaskStatus; orderedIds?: string[] },
      hooks: StatusMoveHooks = {},
    ): Promise<string | null> => {
      const result = await sendOrThrow(`/api/tasks/${task.id}/move`, "POST", body);
      const assignedId = typeof result.autoAssignedUserId === "string" ? result.autoAssignedUserId : null;
      if (assignedId) {
        hooks.onAssigned?.(assignedId);
        toast.success(`${task.title} is now assigned to you.`, {
          actions: [
            {
              label: "Undo",
              onClick: () => {
                hooks.onUndo?.();
                sendOrThrow(`/api/tasks/${task.id}`, "PATCH", { assigneeIds: [] })
                  .then(() => hooks.onUndone?.())
                  .catch((e) => hooks.onUndoFailed?.(e instanceof Error ? e.message : "Undo failed"));
              },
            },
          ],
        });
      }
      return assignedId;
    },
    [toast],
  );
}
