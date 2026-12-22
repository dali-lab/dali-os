import { Plus } from "lucide-react";
import { Button } from "~/components/ui/Button";
import { useOutreachOptional } from "~/alumni/components/outreach/outreach-context";
import { useProgress } from "./context";
import { useNewTask } from "./new-task";

export const KEYCAP_CLASS = "inline-flex size-5 items-center justify-center rounded-[4px] bg-os-container font-mono text-xs font-semibold text-os-fg touch:hidden";

export function NewTaskButton() {
  const { canEdit, boardKind } = useProgress();
  const newTask = useNewTask();
  const outreach = useOutreachOptional();
  if (!canEdit) return null;
  return (
    <Button aria-label={boardKind === "Standard" ? "New task, story or epic" : undefined} size="sm" className="shrink-0 whitespace-nowrap" disabled={boardKind === "AlumniOutreach" && outreach?.initiatives.length === 0} onClick={() => newTask.open()} aria-keyshortcuts="C">
      <Plus className="h-3.5 w-3.5" aria-hidden />
      {boardKind === "AlumniOutreach" ? "Add alum" : boardKind === "Standard" ? "New" : "New task"}
      <kbd className={KEYCAP_CLASS} aria-hidden>C</kbd>
    </Button>
  );
}
