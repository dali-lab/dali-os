import { useEffect, useState } from "react";
import type { OfferingOption, TaskStatus } from "~/projects/lib/task-board";

export type TaskBoardKind = "Standard" | "CoreBoard" | "EducationBoard";
export type TaskProjectSection = "lab" | "yours" | "all";
export type TaskProject = { id: string; name: string; kind?: TaskBoardKind; section?: TaskProjectSection };
export type TaskPerson = { userId: string; name: string; domainId?: string | null; photoUrl?: string | null };
export type TaskEpicOption = { id: string; title: string };
export type TaskStoryOption = { id: string; title: string; epicId: string; epicTitle: string };
export type TaskOfferingOption = OfferingOption & { defaultDueAt: string };
export type ComposerOptions = {
  members: TaskPerson[];
  viewerId: string;
  kind: TaskBoardKind;
  sprint: { number: number; startsOn: string } | null;
  defaultDueAt: string | null;
  epics: TaskEpicOption[];
  stories: TaskStoryOption[];
  offerings: TaskOfferingOption[];
};

async function failure(res: Response | null, fallback: string): Promise<Error> {
  const body = (await res?.json().catch(() => null)) as { error?: string } | null;
  return new Error(body?.error ?? fallback);
}

function send(url: string, method: string, body: unknown): Promise<Response | null> {
  return fetch(url, {
    method,
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).catch(() => null);
}

/** Task dates are date-only values stored as UTC midnight. */
export function dueDateToIso(date: string): string | null {
  return date ? `${date}T00:00:00.000Z` : null;
}

export function dueIsoToDate(iso: string | null): string {
  return iso ? iso.slice(0, 10) : "";
}

export async function createTask(input: {
  projectId: string;
  title: string;
  status: TaskStatus;
  dueDate: string;
  assigneeIds?: string[];
  epicId?: string;
  storyId?: string;
  offeringId?: string;
  sprintStartsOn?: string;
}): Promise<{ id: string }> {
  const res = await send(`/api/projects/${encodeURIComponent(input.projectId)}/tasks`, "POST", {
    title: input.title,
    status: input.status,
    dueAt: dueDateToIso(input.dueDate),
    ...(input.assigneeIds?.length ? { assigneeIds: input.assigneeIds } : {}),
    ...(input.epicId ? { epicId: input.epicId } : {}),
    ...(input.storyId ? { storyId: input.storyId } : {}),
    ...(input.offeringId ? { offeringId: input.offeringId } : {}),
    ...(input.sprintStartsOn ? { sprintStartsOn: input.sprintStartsOn } : {}),
  });
  if (!res?.ok) throw await failure(res, "Couldn't add the task.");
  return (await res.json()) as { id: string };
}

export async function patchTask(taskId: string, patch: { assigneeIds?: string[]; dueAt?: string | null; domainId?: string | null }): Promise<void> {
  const res = await send(`/api/tasks/${encodeURIComponent(taskId)}`, "PATCH", patch);
  if (!res?.ok) throw await failure(res, "Couldn't save the task.");
}

export async function moveTask(taskId: string, status: TaskStatus): Promise<void> {
  const res = await send(`/api/tasks/${encodeURIComponent(taskId)}/move`, "POST", { status });
  if (!res?.ok) throw await failure(res, "Couldn't change the status.");
}

async function getJson<T>(url: string, pick: (json: never) => T, fallback: T): Promise<T> {
  const res = await fetch(url, { credentials: "include" }).catch(() => null);
  if (!res?.ok) return fallback;
  return pick((await res.json()) as never);
}

const NO_PROJECTS: TaskProject[] = [];
const NO_PEOPLE: TaskPerson[] = [];

/** Projects the viewer can add tasks to. Empty until loaded, or while off. */
export function useTaskProjects(enabled: boolean): TaskProject[] {
  const [projects, setProjects] = useState(NO_PROJECTS);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    void getJson("/api/task-options", (json: { projects: TaskProject[] }) => json.projects, NO_PROJECTS).then((next) => {
      if (active) setProjects(next);
    });
    return () => {
      active = false;
    };
  }, [enabled]);
  return enabled ? projects : NO_PROJECTS;
}

const boards = new Map<string, Promise<ComposerOptions | null>>();

function loadBoard(projectId: string): Promise<ComposerOptions | null> {
  const known = boards.get(projectId);
  if (known) return known;
  const load = getJson<ComposerOptions | null>(
    `/api/task-options?projectId=${encodeURIComponent(projectId)}`,
    (json: ComposerOptions) => ({
      ...json,
      epics: json.epics ?? [],
      stories: json.stories ?? [],
      offerings: json.offerings ?? [],
    }),
    null,
  );
  boards.set(projectId, load);
  void load.then((options) => {
    if (!options) boards.delete(projectId);
  });
  return load;
}

/** A board's team and composer defaults, shared by every block on the same
 *  board. Null until loaded, or when the viewer can't read them. */
export function useProjectOptions(projectId: string | null): ComposerOptions | null {
  const [loaded, setLoaded] = useState<{ projectId: string; options: ComposerOptions | null } | null>(null);
  useEffect(() => {
    if (!projectId) return;
    let active = true;
    void loadBoard(projectId).then((options) => {
      if (active) setLoaded({ projectId, options });
    });
    return () => {
      active = false;
    };
  }, [projectId]);
  return loaded && loaded.projectId === projectId ? loaded.options : null;
}

/** A project's assignable team, shared by every block on the same project. */
export function useProjectTeam(projectId: string | null): TaskPerson[] {
  return useProjectOptions(projectId)?.members ?? NO_PEOPLE;
}
