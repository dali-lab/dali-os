import { boardBasePath } from "~/lib/task-href";
import { boardPolicy } from "~/projects/lib/board-policy";

export const NEW_TASK_EVENT = "dali:new-task";
export const NEW_TASK_ANYWHERE_EVENT = "dali:new-task-anywhere";

export function requestNewTask(): void {
  if (typeof window === "undefined") return;
  const handledOnBoard = !window.dispatchEvent(new CustomEvent(NEW_TASK_EVENT, { cancelable: true }));
  if (!handledOnBoard) window.dispatchEvent(new Event(NEW_TASK_ANYWHERE_EVENT));
}

export const NEW_TASK_PARAM = "new";

export function newTaskHref(projectId: string, kind?: string | null): string {
  const tab = boardPolicy(kind).kind === "Standard" ? "tab=progress&" : "";
  return `${boardBasePath(projectId, kind)}?${tab}${NEW_TASK_PARAM}=1`;
}
