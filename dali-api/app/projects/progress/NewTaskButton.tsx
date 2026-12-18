import { Plus } from "lucide-react";
import { Button } from "~/components/ui/Button";
import { useOutreachOptional } from "~/alumni/components/outreach/outreach-context";
import { useProgress } from "./context";
import { useNewTask } from "./new-task";

export function NewTaskButton() {
  const { canEdit, boardKind } = useProgress();
  const newTask = useNewTask();
  const outreach = useOutreachOptional();
  if (!canEdit) return null;
  return (
    <Button size="sm" className="shrink-0 whitespace-nowrap" disabled={boardKind === "AlumniOutreach" && outreach?.initiatives.length === 0} onClick={() => newTask.open()} aria-keyshortcuts="C">
      <Plus className="h-3.5 w-3.5" aria-hidden />
      {boardKind === "AlumniOutreach" ? "Add alum" : "New task"}
      <kbd className="touch:hidden rounded-[4px] border border-current/35 px-1 font-mono text-[10px] leading-4 opacity-80">C</kbd>
    </Button>
  );
}
