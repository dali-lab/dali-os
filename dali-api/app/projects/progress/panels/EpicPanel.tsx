import { useEffect, useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "~/components/ui/Button";
import { TASK_STATUS_LABELS } from "~/projects/lib/task-board";
import type { TaskStatus } from "~/projects/lib/task-board";
import { useProgress } from "../context";
import { useSidePanel } from "../hooks";
import { useNewTask } from "../new-task";
import { flattenSprints } from "../sprints";
import { useSave } from "./autosave";
import { PanelEyebrow, PanelRow, PanelSection, TextAreaField, TitleField } from "./fields";
import { sprintSpan, taskProgress } from "./model";
import type { EpicPanelProps } from "./props";
import { DependencyRows } from "./DependencyRows";
import { StatusOverride } from "./StatusOverride";

type EpicDetail = {
  description: string | null;
  statusOverride: TaskStatus | null;
  dependsOn?: string[];
  blocks?: string[];
};

const isOpen = (s: TaskStatus | undefined) => s !== "Done" && s !== "Cancelled";

export function EpicPanel({ id }: EpicPanelProps) {
  const { options, data, tasks, canEdit } = useProgress();
  const epic = options.epics.find((e) => e.id === id);
  const { openEpic, openStory, openTask } = useSidePanel();
  const newTask = useNewTask();
  const save = useSave();
  const [detail, setDetail] = useState<EpicDetail | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    let alive = true;
    setDetail(null);
    (async () => {
      try {
        const res = await fetch(`/api/epics/${id}`, { credentials: "include" });
        if (!alive) return;
        if (!res.ok) {
          setMissing(true);
          return;
        }
        setDetail((await res.json()) as EpicDetail);
      } catch {
        if (alive) setMissing(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, [id]);

  const stories = useMemo(() => options.stories.filter((s) => s.epicId === id), [options.stories, id]);
  const own = useMemo(() => tasks.filter((t) => t.epicId === id), [tasks, id]);
  const sprints = useMemo(() => flattenSprints(data.terms), [data.terms]);
  const rollup = data.rollups.epics[id];

  if (!epic) return <p className="text-sm text-muted-foreground">This epic is not on this board.</p>;
  if (missing) return <p className="text-sm text-muted-foreground">This epic could not be loaded.</p>;

  const patch = async (body: Record<string, unknown>, local: Partial<EpicDetail>) => {
    setDetail((d) => (d ? { ...d, ...local } : d));
    await save(`/api/epics/${id}`, "POST", body);
  };
  const span = sprintSpan(own, sprints);

  return (
    <div className="flex min-w-0 flex-col gap-4" data-panel-body="epic">
      <div className="flex flex-col gap-1">
        <PanelEyebrow tone="epic">Epic</PanelEyebrow>
        <TitleField value={epic.title} disabled={!canEdit} onCommit={(title) => void patch({ title }, {})} />
      </div>

      <div className="flex flex-col gap-2">
        <PanelRow label="Status">
          <StatusOverride
            rollup={rollup}
            disabled={!canEdit}
            onSet={(next) => void patch({ statusOverride: next }, { statusOverride: next })}
          />
        </PanelRow>
        <PanelRow label="Sprints">
          <span className="text-sm text-foreground">{span ?? "Not planned"}</span>
        </PanelRow>
        <PanelRow label="Progress">
          <span className="text-sm text-foreground">{taskProgress(own).label}</span>
        </PanelRow>
        {detail && (
          <DependencyRows
            candidates={options.epics
              .filter((e) => e.id !== id)
              .map((e) => ({ id: e.id, label: e.title, open: isOpen(data.rollups.epics[e.id]?.effective) }))}
            dependsOn={detail.dependsOn ?? []}
            blocks={detail.blocks ?? []}
            disabled={!canEdit}
            onChange={(dependsOn) => void patch({ dependsOn }, { dependsOn })}
            onOpen={openEpic}
          />
        )}
      </div>

      <PanelSection title="Description">
        {detail ? (
          <TextAreaField
            ariaLabel="Description"
            value={detail.description ?? ""}
            disabled={!canEdit}
            markdown
            placeholder="No description."
            onCommit={(next) => {
              const description = next.trim() ? next.trim() : null;
              if (description !== detail.description) void patch({ description }, { description });
            }}
          />
        ) : (
          <p className="text-xs text-muted-foreground">Loading</p>
        )}
      </PanelSection>

      <PanelSection title="Stories">
        <ul className="flex flex-col gap-1">
          {stories.map((s) => {
            const status = data.rollups.stories[s.id]?.effective ?? "Backlog";
            return (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() => openStory(s.id)}
                  className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1 text-left text-sm hover:bg-muted/40"
                >
                  <span className="min-w-0 truncate text-foreground">{s.title}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">{TASK_STATUS_LABELS[status]}</span>
                </button>
              </li>
            );
          })}
          {stories.length === 0 && <li className="text-xs text-muted-foreground">No stories yet.</li>}
        </ul>
        {canEdit && (
          <Button variant="secondary" size="sm" className="self-start" onClick={() => newTask.open({ kind: "story", epicId: id })}>
            <Plus className="h-3.5 w-3.5" aria-hidden />
            Add story
          </Button>
        )}
      </PanelSection>

      <PanelSection title="Tasks without a story">
        <ul className="flex flex-col gap-1">
          {own
            .filter((t) => !t.storyId)
            .map((t) => (
              <li key={t.id}>
                <button
                  type="button"
                  onClick={() => openTask(t.id)}
                  className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1 text-left text-sm hover:bg-muted/40"
                >
                  <span className="min-w-0 truncate text-foreground">{t.title}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">{TASK_STATUS_LABELS[t.status]}</span>
                </button>
              </li>
            ))}
        </ul>
        {canEdit && (
          <Button variant="secondary" size="sm" className="self-start" onClick={() => newTask.open({ epicId: id })}>
            <Plus className="h-3.5 w-3.5" aria-hidden />
            Add task
          </Button>
        )}
      </PanelSection>
    </div>
  );
}
