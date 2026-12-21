import { useCallback, useState } from "react";
import { useRevalidator } from "react-router";
import { useDialog } from "~/components/ui/dialog";
import { useToast } from "~/components/ui/toast";
import { DAY_MS } from "~/lib/lab-weeks.shared";
import type { AttentionSprint } from "~/projects/lib/attention";
import { useProgress } from "../context";
import { createProjectTask, sendOrThrow } from "../task-client";

export type CheckInTarget = { id: string; title: string };

export function useCheckInActions() {
  const { projectId, data } = useProgress();
  const revalidator = useRevalidator();
  const toast = useToast();
  const dialog = useDialog();
  const [resolved, setResolved] = useState<ReadonlySet<string>>(new Set());

  const run = useCallback(
    async (key: string, work: () => Promise<unknown>, success?: string) => {
      try {
        await work();
        setResolved((cur) => new Set(cur).add(key));
        if (success) toast.success(success);
        if (revalidator.state === "idle") void revalidator.revalidate();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "That did not save.");
      }
    },
    [revalidator, toast],
  );

  const post = (url: string, body?: unknown) => sendOrThrow(url, "POST", body);

  return {
    resolved,
    ask: (task: CheckInTarget, name: string) =>
      run(`task:${task.id}`, () => post(`/api/tasks/${task.id}/nudge`), `Asked ${name} about ${task.title}.`),
    stillOnIt: (task: CheckInTarget) => run(`task:${task.id}`, () => post(`/api/tasks/${task.id}/attention-ack`)),
    move: (task: CheckInTarget, status: "Todo" | "Done") =>
      run(`task:${task.id}`, () => post(`/api/tasks/${task.id}/move`, { status })),
    assign: (task: CheckInTarget, userId: string) =>
      run(`task:${task.id}`, () => sendOrThrow(`/api/tasks/${task.id}`, "PATCH", { assigneeIds: [userId] })),
    undoAutoClose: (task: CheckInTarget) =>
      run(`closed:${task.id}`, () => post(`/api/tasks/${task.id}/undo-auto-close`)),
    undoAllAutoClosed: (tasks: readonly CheckInTarget[]) =>
      run(
        "closed:all",
        () => Promise.all(tasks.map((t) => post(`/api/tasks/${t.id}/undo-auto-close`))),
        "Brought those tasks back to the backlog.",
      ),
    extendEpic: (epic: CheckInTarget, sprint: AttentionSprint) =>
      run(`epic:${epic.id}`, () => post(`/api/epics/${epic.id}`, { endsAt: new Date(sprint.endsOn).toISOString() })),
    markEpicDone: (epic: CheckInTarget) =>
      run(`epic:${epic.id}`, () => post(`/api/epics/${epic.id}`, { statusOverride: "Done" })),
    pushEpicBack: (epic: CheckInTarget) => {
      const span = data.attention?.epics.find((e) => e.id === epic.id);
      const shift = (iso: string | null) => (iso ? new Date(Date.parse(iso) + 7 * DAY_MS).toISOString() : null);
      return run(`epic:${epic.id}`, () =>
        post(`/api/epics/${epic.id}`, { startsAt: shift(span?.startsAt ?? null), endsAt: shift(span?.endsAt ?? null) }),
      );
    },
    addEpicTask: async (epic: CheckInTarget) => {
      const title = await dialog.prompt({ title: `Add a task to ${epic.title}`, label: "Task title" });
      if (!title?.trim()) return;
      await run(
        `epic:${epic.id}`,
        () => createProjectTask(projectId, { title: title.trim(), status: "Todo", epicId: epic.id }),
        "Task added.",
      );
    },
  };
}

export type CheckInActions = ReturnType<typeof useCheckInActions>;
