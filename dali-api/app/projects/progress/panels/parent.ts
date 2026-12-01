import type { SelectOption } from "~/components/ui/floating";
import type { TaskBoardOptions } from "~/projects/lib/task-board";

export const NO_PARENT = "none";

export type ParentIds = { storyId: string; epicId: string };

export function parentOptions(options: Pick<TaskBoardOptions, "stories" | "epics">): SelectOption[] {
  const epicTitle = new Map(options.epics.map((e) => [e.id, e.title]));
  return [
    { value: NO_PARENT, label: "No parent" },
    ...options.stories.map((s) => ({
      value: `story:${s.id}`,
      label: s.title,
      description: epicTitle.has(s.epicId) ? `in ${epicTitle.get(s.epicId)}` : undefined,
    })),
    ...options.epics.map((e) => ({ value: `epic:${e.id}`, label: e.title, description: "Epic" })),
  ];
}

export function parentValue(ids: ParentIds): string {
  if (ids.storyId) return `story:${ids.storyId}`;
  if (ids.epicId) return `epic:${ids.epicId}`;
  return NO_PARENT;
}

export function parentIds(value: string, stories: Pick<TaskBoardOptions, "stories">["stories"]): ParentIds {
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
    if (!story) return "No parent";
    const epic = options.epics.find((e) => e.id === story.epicId);
    return epic ? `${story.title} in ${epic.title}` : story.title;
  }
  if (ids.epicId) return options.epics.find((e) => e.id === ids.epicId)?.title ?? "No parent";
  return "No parent";
}
