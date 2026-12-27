import type { SelectOption } from "~/components/ui/floating";
import type { TaskBoardOptions } from "~/projects/lib/task-board";
import type { SidePanelState } from "../state";

export const NO_PARENT = "none";

export type ParentIds = { storyId: string; epicId: string };

type ParentChoices = {
  epics: readonly { id: string; title: string; archived?: boolean }[];
  stories: readonly { id: string; title: string; epicId: string; archived?: boolean }[];
};

export function parentOptions(options: ParentChoices): SelectOption[] {
  const epicTitle = new Map(options.epics.map((e) => [e.id, e.title]));
  const stories = options.stories.filter((s) => !s.archived);
  const storyOption = (s: (typeof stories)[number]): SelectOption => {
    const parent = epicTitle.get(s.epicId);
    return {
      value: `story:${s.id}`,
      label: s.title,
      indent: 1,
      edge: "story",
      context: parent ? { text: "Story in ", accent: parent } : { text: "Story" },
    };
  };
  const epics = options.epics.filter((e) => !e.archived);
  const listed = new Set(epics.map((e) => e.id));
  return [
    { value: NO_PARENT, label: "None" },
    ...epics.flatMap((e): SelectOption[] => [
      { value: `epic:${e.id}`, label: e.title, edge: "epic", hint: "Epic", context: { text: "Epic" } },
      ...stories.filter((s) => s.epicId === e.id).map(storyOption),
    ]),
    ...stories.filter((s) => !listed.has(s.epicId)).map(storyOption),
  ];
}

export function epicOptions(
  epics: readonly { id: string; title: string; archived?: boolean }[],
  keep?: string | null,
): SelectOption[] {
  return epics
    .filter((e) => !e.archived || e.id === keep)
    .map((e) => ({ value: e.id, label: e.title, edge: "epic" as const }));
}

export function parentValue(ids: ParentIds): string {
  if (ids.storyId) return `story:${ids.storyId}`;
  if (ids.epicId) return `epic:${ids.epicId}`;
  return NO_PARENT;
}

export function parentIds(value: string, stories: readonly { id: string; epicId: string }[]): ParentIds {
  if (value.startsWith("story:")) {
    const storyId = value.slice(6);
    const story = stories.find((s) => s.id === storyId);
    return { storyId, epicId: story?.epicId ?? "" };
  }
  if (value.startsWith("epic:")) return { storyId: "", epicId: value.slice(5) };
  return { storyId: "", epicId: "" };
}

export function parentLabel(ids: ParentIds, options: Pick<TaskBoardOptions, "stories" | "epics">): string {
  if (ids.storyId) {
    const story = options.stories.find((s) => s.id === ids.storyId);
    if (!story) return "None";
    const epic = options.epics.find((e) => e.id === story.epicId);
    return epic ? `${story.title} in ${epic.title}` : story.title;
  }
  if (ids.epicId) return options.epics.find((e) => e.id === ids.epicId)?.title ?? "None";
  return "None";
}

export function parentArchived(ids: ParentIds, options: Pick<TaskBoardOptions, "stories" | "epics">): boolean {
  if (ids.storyId) return !!options.stories.find((s) => s.id === ids.storyId)?.archived;
  if (ids.epicId) return !!options.epics.find((e) => e.id === ids.epicId)?.archived;
  return false;
}

export type PanelCrumb = { kind: "epic" | "story" | "task"; id: string; title: string; current: boolean };

export function panelCrumbs(
  panel: NonNullable<SidePanelState>,
  tasks: readonly { id: string; storyId: string | null; epicId: string | null }[],
  options: Pick<TaskBoardOptions, "stories" | "epics">,
): PanelCrumb[] {
  const epicCrumb = (id: string | null | undefined, current: boolean): PanelCrumb[] => {
    const epic = id ? options.epics.find((e) => e.id === id) : undefined;
    return epic ? [{ kind: "epic", id: epic.id, title: epic.title, current }] : [];
  };
  if (panel.type === "epic") return epicCrumb(panel.id, true);
  if (panel.type === "story") {
    const story = options.stories.find((s) => s.id === panel.id);
    if (!story) return [];
    return [...epicCrumb(story.epicId, false), { kind: "story", id: story.id, title: story.title, current: true }];
  }
  const task = tasks.find((t) => t.id === panel.id);
  if (!task) return [];
  const story = task.storyId ? options.stories.find((s) => s.id === task.storyId) : undefined;
  if (!story) return epicCrumb(task.epicId, false);
  return [...epicCrumb(story.epicId, false), { kind: "story", id: story.id, title: story.title, current: false }];
}
