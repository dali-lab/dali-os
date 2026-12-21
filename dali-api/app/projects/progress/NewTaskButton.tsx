import { useEffect, useRef } from "react";
import { ChevronDown, Plus } from "lucide-react";
import { Button, buttonClasses } from "~/components/ui/Button";
import { Menu, MenuItem } from "~/components/ui/floating";
import { useOutreachOptional } from "~/alumni/components/outreach/outreach-context";
import { isEditingTarget } from "~/lib/shortcuts";
import { cn } from "~/lib/cn";
import { useEpicManagement, useProgress } from "./context";
import { useListMode, useProgressView } from "./hooks";
import { useNewTask } from "./new-task";
import { isPlanShortcut, requestCreate } from "./timeline/planning";

const KBD = "touch:hidden rounded-[4px] border border-current/35 px-1 font-mono text-[10px] leading-4 opacity-80";

export function NewTaskButton() {
  const { canEdit, boardKind } = useProgress();
  const newTask = useNewTask();
  const outreach = useOutreachOptional();
  const planning = useEpicManagement();
  if (!canEdit) return null;
  if (planning) return <NewSplitButton onTask={() => newTask.open()} />;
  return (
    <Button size="sm" className="shrink-0 whitespace-nowrap" disabled={boardKind === "AlumniOutreach" && !!outreach?.initiatives.every((i) => i.archived)} onClick={() => newTask.open()} aria-keyshortcuts="C">
      <Plus className="h-3.5 w-3.5" aria-hidden />
      {boardKind === "AlumniOutreach" ? "Add alum" : "New task"}
      <kbd className={KBD}>C</kbd>
    </Button>
  );
}

function NewSplitButton({ onTask }: { onTask: () => void }) {
  const { projectId } = useProgress();
  const { view, setView } = useProgressView();
  const { mode } = useListMode();
  const answersHere = view === "timeline" || (view === "list" && mode === "plan");
  const create = (kind: "epic" | "story") => {
    if (!answersHere) setView("timeline");
    requestCreate(kind, projectId);
  };
  const createRef = useRef(create);
  createRef.current = create;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const kind = isPlanShortcut(e);
      if (!kind || isEditingTarget(e.target) || document.querySelector('[role="dialog"]')) return;
      e.preventDefault();
      createRef.current(kind);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const segment = buttonClasses("primary", "sm", "shrink-0 whitespace-nowrap");
  return (
    <div className="inline-flex shrink-0 items-center" data-new-split>
      <button type="button" className={cn(segment, "rounded-r-none!")} onClick={onTask} aria-keyshortcuts="C">
        <Plus className="h-3.5 w-3.5" aria-hidden />
        New task
        <kbd className={KBD}>C</kbd>
      </button>
      <Menu
        align="right"
        ariaLabel="New"
        trigger={
          <button type="button" aria-label="More to create" className={cn(segment, "rounded-l-none! border-l border-os-on-accent/20 px-1.5!")}>
            <ChevronDown className="h-3.5 w-3.5" aria-hidden />
          </button>
        }
      >
        <MenuItem onSelect={onTask}>Task</MenuItem>
        <MenuItem shortcut="⇧S" onSelect={() => setTimeout(() => create("story"))}>Story</MenuItem>
        <MenuItem shortcut="⇧E" onSelect={() => setTimeout(() => create("epic"))}>Epic</MenuItem>
      </Menu>
    </div>
  );
}
