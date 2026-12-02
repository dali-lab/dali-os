import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { Modal } from "~/components/Modal";
import { Combobox } from "~/components/ui/floating";
import { useFeatureFlag } from "~/components/FeatureFlags";
import { NEW_TASK_ANYWHERE_EVENT, boardNewTaskHref } from "./events";

type Choice = { id: string; name: string };
type Loaded = { projects: Choice[]; core: boolean };

export const CORE_CHOICE = "core";

export function pickerOptions(loaded: Loaded): { value: string; label: string }[] {
  return [
    ...(loaded.core ? [{ value: CORE_CHOICE, label: "Core taskboard" }] : []),
    ...loaded.projects.map((p) => ({ value: p.id, label: p.name })),
  ];
}

export function hrefForChoice(value: string): string {
  return value === CORE_CHOICE ? boardNewTaskHref({ kind: "core" }) : boardNewTaskHref({ kind: "project", id: value });
}

export function NewTaskAnywhere() {
  const enabled = useFeatureFlag("product-tracking");
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    const onEvent = () => setOpen(true);
    window.addEventListener(NEW_TASK_ANYWHERE_EVENT, onEvent);
    return () => window.removeEventListener(NEW_TASK_ANYWHERE_EVENT, onEvent);
  }, [enabled]);

  useEffect(() => {
    if (!open || loaded) return;
    let alive = true;
    (async () => {
      try {
        const res = await fetch("/api/new-task/projects", { credentials: "include" });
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

  if (!enabled || !open) return null;
  const options = loaded ? pickerOptions(loaded) : [];
  return (
    <Modal open onClose={() => setOpen(false)} labelledBy="new-task-anywhere-title" placement="top">
      <div className="flex flex-col gap-3">
        <h2 id="new-task-anywhere-title" className="font-heading text-lg font-medium text-foreground">
          New task
        </h2>
        <p className="text-sm text-muted-foreground">Choose where the task goes.</p>
        {failed && <p className="text-sm text-destructive">Projects could not be loaded.</p>}
        {!failed && !loaded && <p className="text-sm text-muted-foreground">Loading projects</p>}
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
              navigate(hrefForChoice(value));
            }}
          />
        )}
      </div>
    </Modal>
  );
}
