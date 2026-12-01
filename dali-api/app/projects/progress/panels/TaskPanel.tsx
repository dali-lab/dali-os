import { useProgress } from "../context";
import type { TaskPanelProps } from "./props";

export function TaskPanel({ id }: TaskPanelProps) {
  const { tasks } = useProgress();
  const task = tasks.find((t) => t.id === id);
  return <p className="text-sm text-muted-foreground">{task ? task.title : "This task is not on this board."}</p>;
}
