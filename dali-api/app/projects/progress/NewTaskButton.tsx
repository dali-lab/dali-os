import { Plus } from "lucide-react";
import { Button } from "~/components/ui/Button";
import { useProgress } from "./context";
import { useNewTask } from "./new-task";

export function NewTaskButton() {
  const { canEdit } = useProgress();
  const newTask = useNewTask();
  if (!canEdit) return null;
  return (
    <Button size="sm" onClick={() => newTask.open()} aria-keyshortcuts="C">
      <Plus className="h-3.5 w-3.5" aria-hidden />
      New task
      <kbd className="rounded-[4px] border border-current/35 px-1 font-mono text-[10px] leading-4 opacity-80">C</kbd>
    </Button>
  );
}
