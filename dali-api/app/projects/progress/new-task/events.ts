export const NEW_TASK_EVENT = "dali:new-task";
export const NEW_TASK_ANYWHERE_EVENT = "dali:new-task-anywhere";

export function requestNewTask(): void {
  if (typeof window === "undefined") return;
  const handledOnBoard = !window.dispatchEvent(new CustomEvent(NEW_TASK_EVENT, { cancelable: true }));
  if (!handledOnBoard) window.dispatchEvent(new Event(NEW_TASK_ANYWHERE_EVENT));
}

export const NEW_TASK_PARAM = "new";

export function boardNewTaskHref(target: { kind: "project"; id: string } | { kind: "core" }): string {
  return target.kind === "core" ? `/core?${NEW_TASK_PARAM}=1` : `/projects/${target.id}?tab=progress&${NEW_TASK_PARAM}=1`;
}
