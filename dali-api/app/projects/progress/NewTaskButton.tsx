import { useEffect, useRef } from "react";
import { Plus } from "lucide-react";
import { PageRowButton, PageRowControls, usePageRowScoped, type PageTabControl } from "~/components/os-page";
import { useOutreachOptional } from "~/alumni/components/outreach/outreach-context";
import { isEditingTarget } from "~/lib/shortcuts";
import { useEpicManagement, useProgress } from "./context";
import { useProgressView } from "./hooks";
import { newMenuOrder, type NewMenuItem } from "./toolbar-options";
import { useNewTask } from "./new-task";
import { isPlanShortcut } from "./timeline/planning";

const MENU_ITEMS: Record<NewMenuItem, { label: string; shortcut?: string }> = {
  task: { label: "Task", shortcut: "C" },
  story: { label: "Story", shortcut: "⇧S" },
  epic: { label: "Epic", shortcut: "⇧E" },
};

/** The board's main action: in the page's tab row when it has one, else where it is placed. */
export function NewTaskButton() {
  const { canEdit, boardKind, options } = useProgress();
  const newTask = useNewTask();
  const outreach = useOutreachOptional();
  const planning = useEpicManagement();
  const scoped = usePageRowScoped();
  const { side } = useProgressView();
  const create = (kind: "epic" | "story") => {
    const noEpics = options.epics.every((e) => e.archived);
    newTask.openPlan(noEpics ? "epic" : kind);
  };
  const createRef = useRef(create);
  createRef.current = create;
  const canPlan = canEdit && !!planning;

  useEffect(() => {
    if (!canPlan) return;
    const onKey = (e: KeyboardEvent) => {
      const kind = isPlanShortcut(e);
      if (!kind || isEditingTarget(e.target) || document.querySelector('[role="dialog"]')) return;
      e.preventDefault();
      createRef.current(kind);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canPlan]);

  if (!canEdit) return null;
  const alumni = boardKind === "AlumniOutreach";
  const control: PageTabControl = {
    key: "new-task",
    label: alumni ? "Add alum" : "New task",
    icon: Plus,
    primary: true,
    shrinks: true,
    shortcut: "C",
    disabled: alumni && !!outreach?.initiatives.every((i) => i.archived),
    onClick: () => newTask.open(),
    more: planning
      ? newMenuOrder(side).map((item) => ({
          key: item,
          ...MENU_ITEMS[item],
          onSelect: () => (item === "task" ? newTask.open() : setTimeout(() => create(item))),
        }))
      : undefined,
  };
  return scoped ? <PageRowControls controls={[control]} /> : <PageRowButton control={control} iconOnly={false} />;
}
