import { useMemo } from "react";
import {
  blockersOf,
  buildDependencyIndex,
  type DependencyIndex,
  type DependencyNode,
} from "~/projects/lib/blocked";
import type { TaskBoardOptions } from "~/projects/lib/task-board";
import { useProgress } from "./context";
import type { ProgressBoardData, ProgressTask, ProgressTimelineData } from "./types";

export function progressDependencyIndex(input: {
  tasks: readonly Pick<ProgressTask, "id" | "title" | "status" | "dependsOn">[];
  options: Pick<TaskBoardOptions, "epics" | "stories">;
  timeline: ProgressTimelineData | null;
  rollups: ProgressBoardData["rollups"];
}): DependencyIndex {
  const { tasks, options, timeline, rollups } = input;
  const nodes: DependencyNode[] = tasks.map((t) => ({
    id: t.id,
    title: t.title,
    status: t.status,
    dependsOn: t.dependsOn ?? [],
  }));
  const epicDeps = new Map<string, string[]>();
  const storyDeps = new Map<string, string[]>();
  for (const e of timeline?.epics ?? []) {
    epicDeps.set(e.id, e.dependsOn ?? []);
    for (const s of e.stories) storyDeps.set(s.id, s.dependsOn ?? []);
  }
  for (const e of options.epics) {
    nodes.push({
      id: e.id,
      title: e.title,
      status: rollups.epics[e.id]?.effective ?? "Backlog",
      dependsOn: epicDeps.get(e.id) ?? [],
      archived: e.archived,
    });
  }
  for (const s of options.stories) {
    nodes.push({
      id: s.id,
      title: s.title,
      status: rollups.stories[s.id]?.effective ?? "Backlog",
      dependsOn: storyDeps.get(s.id) ?? [],
      archived: s.archived,
    });
  }
  return buildDependencyIndex(nodes);
}

export function useDependencyIndex(): DependencyIndex {
  const { tasks, options, timeline, data } = useProgress();
  return useMemo(
    () => progressDependencyIndex({ tasks, options, timeline, rollups: data.rollups }),
    [tasks, options, timeline, data.rollups],
  );
}

export function useBlockers(): (id: string) => DependencyNode[] {
  const index = useDependencyIndex();
  return useMemo(
    () => (id) => {
      const node = index.get(id);
      return node ? blockersOf(node, index) : [];
    },
    [index],
  );
}

type BlockerCandidate = Pick<ProgressTask, "id" | "title" | "status" | "storyId" | "epicId">;

export function blockedByOptions(input: {
  tasks: readonly BlockerCandidate[];
  stories: readonly { id: string; epicId: string }[];
  selfId?: string;
  storyId: string | null;
  epicId: string | null;
  selected: readonly string[];
}): { value: string; label: string; description?: string }[] {
  const { tasks, stories, selfId, storyId, selected } = input;
  const epicOfStory = (id: string | null) => stories.find((s) => s.id === id)?.epicId ?? null;
  const epicId = input.epicId ?? epicOfStory(storyId);
  const keep = new Set(selected);
  const rank = (t: BlockerCandidate): 0 | 1 | 2 =>
    storyId && t.storyId === storyId ? 0 : epicId && (t.epicId ?? epicOfStory(t.storyId)) === epicId ? 1 : 2;
  const notes = ["In this story", "In this epic", undefined] as const;
  return tasks
    .filter((t) => t.id !== selfId && (keep.has(t.id) || (t.status !== "Done" && t.status !== "Cancelled")))
    .map((t, index) => ({ t, index, rank: rank(t) }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map(({ t, rank: r }) => ({ value: t.id, label: t.title, description: notes[r] }));
}
