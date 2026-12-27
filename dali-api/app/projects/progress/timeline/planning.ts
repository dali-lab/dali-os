export function isPlanShortcut(e: KeyboardEvent): "story" | "epic" | null {
  if (e.defaultPrevented || e.repeat || !e.shiftKey || e.metaKey || e.ctrlKey || e.altKey) return null;
  const key = e.key.toLowerCase();
  if (key === "s") return "story";
  if (key === "e") return "epic";
  return null;
}

export function storyTargetEpic(
  selected: { type: string; id: string } | null,
  epics: readonly { id: string; children: readonly { id: string }[] }[],
  tasks: readonly { id?: string; epicId: string | null; storyId: string | null }[],
): string | null {
  const has = (id: string | null | undefined): id is string => !!id && epics.some((e) => e.id === id);
  if (selected?.type === "epic" && has(selected.id)) return selected.id;
  if (selected?.type === "story") return epics.find((e) => e.children.some((c) => c.id === selected.id))?.id ?? null;
  if (selected?.type === "task") {
    const task = tasks.find((t) => t.id === selected.id);
    if (task && has(task.epicId)) return task.epicId;
    const viaStory = task?.storyId ? epics.find((e) => e.children.some((c) => c.id === task.storyId))?.id : null;
    if (viaStory) return viaStory;
  }
  return epics.length === 1 ? epics[0]!.id : null;
}
