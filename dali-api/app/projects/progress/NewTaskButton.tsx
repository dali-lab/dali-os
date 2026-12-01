import { Plus } from "lucide-react";
import { Button } from "~/components/ui/Button";
import { useProgress } from "./context";
import { useNewTask } from "./new-task";

export function NewTaskButton() {
  const { canEdit, boardKind } = useProgress();
  const newTask = useNewTask();
  if (!canEdit) return null;
  return (
    <Button size="sm" onClick={() => newTask.open()} aria-keyshortcuts="C">
      <Plus className="h-3.5 w-3.5" aria-hidden />
      {boardKind === "AlumniOutreach" ? "Add alum" : "New task"}
      <kbd className="rounded bg-white/20 px-1 text-[10px] font-medium">C</kbd>
    </Button>
  );
}
