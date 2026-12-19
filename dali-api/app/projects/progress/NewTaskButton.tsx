import { Plus } from "lucide-react";
import { Button } from "~/components/ui/Button";
import { useOutreachOptional } from "~/alumni/components/outreach/outreach-context";
import { useProgress } from "./context";
import { useNewTask } from "./new-task";

/** Borderless keycap: a translucent wash of the on-accent ink with that same ink as the letter, so it reads on the accent fill in both themes. Hidden on touch devices, which have no keyboard to press C on. */
export const KEYCAP_CLASS = "rounded-[4px] bg-[color-mix(in_srgb,var(--color-os-on-accent)_18%,transparent)] px-1 font-mono text-[10px] leading-4 text-os-on-accent touch:hidden";

export function NewTaskButton() {
  const { canEdit, boardKind } = useProgress();
  const newTask = useNewTask();
  const outreach = useOutreachOptional();
  if (!canEdit) return null;
  return (
    <Button size="sm" className="shrink-0 whitespace-nowrap" disabled={boardKind === "AlumniOutreach" && outreach?.initiatives.length === 0} onClick={() => newTask.open()} aria-keyshortcuts="C">
      <Plus className="h-3.5 w-3.5" aria-hidden />
      {boardKind === "AlumniOutreach" ? "Add alum" : "New task"}
      <kbd className={KEYCAP_CLASS}>C</kbd>
    </Button>
  );
}
