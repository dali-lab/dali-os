import { SkeletonRows } from "~/components/ui/Skeleton";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { Modal } from "~/components/Modal";
import { Combobox } from "~/components/ui/floating";
import type { TaskProject } from "~/components/doc/task/task-api";
import { boardKindOf, boardSections } from "~/components/doc/task/task-composer-state";
import { NEW_TASK_ANYWHERE_EVENT, newTaskHref } from "./events";

type Loaded = { projects: TaskProject[] };

export function pickerOptions(projects: TaskProject[]): { value: string; label: string }[] {
  return boardSections(projects, "").flatMap((section) => section.boards.map((b) => ({ value: b.id, label: b.name })));
}

export function hrefForChoice(projects: TaskProject[], id: string): string {
  return newTaskHref(id, boardKindOf(projects, id));
}

export function NewTaskAnywhere() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const onEvent = () => setOpen(true);
    window.addEventListener(NEW_TASK_ANYWHERE_EVENT, onEvent);
    return () => window.removeEventListener(NEW_TASK_ANYWHERE_EVENT, onEvent);
  }, []);

  useEffect(() => {
    if (!open || loaded) return;
    let alive = true;
    (async () => {
      try {
        const res = await fetch("/api/task-options", { credentials: "include" });
        if (!res.ok) throw new Error("failed");
        const j = (await res.json()) as Loaded;
        if (alive) setLoaded(j);
      } catch {
        if (alive) setFailed(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, [open, loaded]);

  if (!open) return null;
  const options = loaded ? pickerOptions(loaded.projects) : [];
  return (
    <Modal open onClose={() => setOpen(false)} labelledBy="new-task-anywhere-title" placement="top">
      <div className="flex flex-col gap-3">
        <h2 id="new-task-anywhere-title" className="text-lg font-medium text-foreground">
          New task
        </h2>
        <p className="text-sm text-muted-foreground">Choose where the task goes.</p>
        {failed && <p className="text-sm text-destructive">Projects could not be loaded.</p>}
        {!failed && !loaded && <SkeletonRows rows={1} lines={1} label="Loading your projects" />}
        {loaded && options.length === 0 && <p className="text-sm text-muted-foreground">You are not on a project yet.</p>}
        {options.length > 0 && (
          <Combobox
            ariaLabel="Project"
            value=""
            placeholder="Project"
            options={options}
            autoFocus
            onChange={(value) => {
              setOpen(false);
              navigate(hrefForChoice(loaded!.projects, value));
            }}
          />
        )}
      </div>
    </Modal>
  );
}
