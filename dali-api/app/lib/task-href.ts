export type TaskLinkTarget = {
  id: string;
  projectId: string;
  projectKind?: string | null;
};

export function boardBasePath(projectId: string, kind?: string | null): string {
  if (kind === "CoreBoard") return "/core";
  if (kind === "EducationBoard") return "/education/taskboard";
  return `/projects/${projectId}`;
}

export function taskHref(task: TaskLinkTarget): string {
  return `${boardBasePath(task.projectId, task.projectKind)}?side=task:${encodeURIComponent(task.id)}`;
}

export function boardPathFor(kind: string | null | undefined, projectPageUrl: string): string {
  const taskId = new URL(projectPageUrl, "http://x").searchParams.get("task");
  const base = boardBasePath("", kind);
  return taskId ? `${base}?task=${encodeURIComponent(taskId)}` : base;
}

export function taskIdFromLink(link: string | null | undefined): string | null {
  if (!link) return null;
  try {
    const params = new URL(link, "http://x").searchParams;
    const side = params.get("side");
    if (side?.startsWith("task:")) return side.slice("task:".length) || null;
    return params.get("task");
  } catch {
    return null;
  }
}
