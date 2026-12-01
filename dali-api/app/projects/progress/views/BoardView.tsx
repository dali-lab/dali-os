import type { BoardViewProps } from "./props";

export function BoardView({ tasks, sprint }: BoardViewProps) {
  return (
    <div data-view="board" className="rounded-lg border border-dashed border-border p-6 text-sm text-muted-foreground">
      Board: {tasks.length} tasks, sprint {sprint.selected?.number ?? "none"}
    </div>
  );
}
