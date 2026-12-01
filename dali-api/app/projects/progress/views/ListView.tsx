import type { ListViewProps } from "./props";

export function ListView({ tasks }: ListViewProps) {
  return (
    <div data-view="list" className="rounded-lg border border-dashed border-border p-6 text-sm text-muted-foreground">
      List: {tasks.length} tasks
    </div>
  );
}
