import { useEffect, useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "~/components/ui/Button";
import { Select } from "~/components/ui/floating";
import { TASK_STATUS_LABELS, type BoardStoryOwner, type TaskStatus } from "~/projects/lib/task-board";
import type { ChecklistItem } from "~/projects/lib/task-checklist";
import { useEpicManagement, useProgress } from "../context";
import { useSidePanel } from "../hooks";
import { useNewTask } from "../new-task";
import { flattenSprints } from "../sprints";
import { useSave } from "./autosave";
import {
  AddFieldRow,
  ArchiveMenuItem,
  ArchivedBanner,
  ChecklistField,
  CommentThread,
  MetricField,
  OwnerField,
  PANEL_VALUE,
  PanelEyebrow,
  PanelRow,
  PanelSection,
  TextAreaField,
  TitleField,
} from "./fields";
import { STORY_TEMPLATE, notesToSave, previousFields, sprintSpan, taskProgress, type ArchivedBy } from "./model";
import { epicOptions } from "./parent";
import type { StoryPanelProps } from "./props";
import { DependencyRows } from "./DependencyRows";
import { StatusOverride } from "./StatusOverride";

type StoryField = "doneWhen" | "successMetric";

type StoryDetail = {
  title: string;
  notes: string | null;
  checklist: ChecklistItem[];
  statusOverride: TaskStatus | null;
  epicId: string;
  epicTitle: string;
  dependsOn?: string[];
  blocks?: string[];
  successMetric?: string | null;
  owner?: BoardStoryOwner | null;
  archivedAt?: string | null;
  archivedBy?: ArchivedBy;
};

const isOpen = (s: TaskStatus | undefined) => s !== "Done" && s !== "Cancelled";

export function StoryPanel({ id }: StoryPanelProps) {
  const { options, data, tasks, canEdit, currentUserId, currentUserName } = useProgress();
  const managed = useEpicManagement();
  const story = options.stories.find((s) => s.id === id);
  const { openStory, openTask } = useSidePanel();
  const newTask = useNewTask();
  const save = useSave();
  const [detail, setDetail] = useState<StoryDetail | null>(null);
  const [missing, setMissing] = useState(false);
  const [added, setAdded] = useState<StoryField[]>([]);

  useEffect(() => {
    let alive = true;
    setDetail(null);
    setAdded([]);
    (async () => {
      try {
        const res = await fetch(`/api/stories/${id}`, { credentials: "include" });
        if (!alive) return;
        if (!res.ok) {
          setMissing(true);
          return;
        }
        const body = (await res.json()) as StoryDetail;
        setDetail({ ...body, checklist: body.checklist ?? [] });
      } catch {
        if (alive) setMissing(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, [id]);

  const own = useMemo(() => tasks.filter((t) => t.storyId === id), [tasks, id]);
  const sprints = useMemo(() => flattenSprints(data.terms), [data.terms]);
  const rollup = data.rollups.stories[id];

  if (!story) return <p className="text-sm text-muted-foreground">This story is not on this board.</p>;
  if (missing) return <p className="text-sm text-muted-foreground">This story could not be loaded.</p>;

  const patch = async (body: Record<string, unknown>, local: Partial<StoryDetail>) => {
    const previous = detail ? previousFields(detail, local) : {};
    setDetail((d) => (d ? { ...d, ...local } : d));
    if (!(await save(`/api/stories/${id}`, "POST", body))) setDetail((d) => (d ? { ...d, ...previous } : d));
  };
  const progress = taskProgress(own);
  const span = sprintSpan(own, sprints);
  const showDoneWhen = !!detail && (detail.checklist.length > 0 || added.includes("doneWhen"));
  const showMetric = managed && !!detail && (!!detail.successMetric?.trim() || added.includes("successMetric"));
  const editable = canEdit && managed;
  const epicId = detail?.epicId ?? story.epicId;
  const archivedParent =
    !!story.archived || !!detail?.archivedAt || !!options.epics.find((e) => e.id === epicId)?.archived;
  const setArchived = (archived: boolean) =>
    void patch(
      { archived },
      {
        archivedAt: archived ? new Date().toISOString() : null,
        archivedBy: archived ? { id: currentUserId, name: currentUserName } : null,
      },
    );

  return (
    <div className="flex min-w-0 flex-col gap-4" data-panel-body="story">
      {managed && canEdit && detail && <ArchiveMenuItem archived={!!detail.archivedAt} onSet={setArchived} />}
      {managed && detail?.archivedAt && (
        <ArchivedBanner kind="story" archivedAt={detail.archivedAt} archivedBy={detail.archivedBy} canRestore={canEdit} onRestore={() => setArchived(false)} />
      )}
      {managed && (
        <PanelRow label="Epic">
          <Select
            ariaLabel="Epic"
            value={epicId}
            disabled={!editable || !detail}
            buttonClassName={PANEL_VALUE}
            searchable
            searchPlaceholder="Search epics"
            options={epicOptions(options.epics, epicId)}
            onChange={(next) => {
              if (next !== epicId) void patch({ epicId: next }, { epicId: next });
            }}
          />
        </PanelRow>
      )}
      <div className="flex flex-col gap-1">
        <PanelEyebrow tone="story">User story</PanelEyebrow>
        <TitleField value={story.title} disabled={!canEdit} onCommit={(title) => void patch({ title }, { title })} />
      </div>

      <div className="flex flex-col gap-2">
        <PanelRow label="Status">
          <StatusOverride
            rollup={rollup}
            disabled={!canEdit}
            hint={editable ? "Set from its tasks. You can set it by hand." : undefined}
            onSet={(next) => void patch({ statusOverride: next }, { statusOverride: next })}
          />
        </PanelRow>
        <PanelRow label="Sprints">
          <span className="text-sm text-foreground">{span ?? "Not planned"}</span>
        </PanelRow>
        {managed && (
          <PanelRow label="Owner">
            {detail ? (
              <OwnerField
                owner={detail.owner ?? null}
                disabled={!editable}
                onChange={(owner) => void patch({ ownerId: owner?.id ?? null }, { owner })}
              />
            ) : (
              <span className="text-xs text-muted-foreground">Loading</span>
            )}
          </PanelRow>
        )}
        <PanelRow label="Progress">
          <span className="text-sm text-foreground">{progress.label}</span>
        </PanelRow>
        {detail && (
          <DependencyRows
            candidates={options.stories
              .filter((s) => s.id !== id && s.epicId === epicId && !s.archived)
              .map((s) => ({ id: s.id, label: s.title, open: isOpen(data.rollups.stories[s.id]?.effective) }))}
            dependsOn={detail.dependsOn ?? []}
            blocks={detail.blocks ?? []}
            disabled={!canEdit}
            onChange={(dependsOn) => void patch({ dependsOn }, { dependsOn })}
            onOpen={openStory}
            managed={managed}
            tone="story"
          />
        )}
      </div>

      <PanelSection title="Description">
        {detail ? (
          <TextAreaField
            ariaLabel="Description"
            value={detail.notes ?? ""}
            disabled={!canEdit}
            markdown
            rows={4}
            placeholder={canEdit ? STORY_TEMPLATE : "No description."}
            onCommit={(draft) => {
              const next = notesToSave(draft, detail.notes);
              if (next !== undefined) void patch({ notes: next }, { notes: next });
            }}
          />
        ) : (
          <p className="text-xs text-muted-foreground">Loading</p>
        )}
      </PanelSection>

      {showDoneWhen && detail && (
        <PanelSection title="Done when">
          <ChecklistField
            items={detail.checklist}
            disabled={!canEdit}
            onChange={async (next) => {
              setAdded((cur) => (cur.includes("doneWhen") ? cur : [...cur, "doneWhen"]));
              setDetail({ ...detail, checklist: next });
              await save(`/api/stories/${id}/checklist`, "PUT", { checklist: next });
            }}
          />
        </PanelSection>
      )}

      {showMetric && detail && (
        <PanelSection title="Success metric">
          <MetricField
            value={detail.successMetric ?? null}
            disabled={!editable}
            onCommit={(successMetric) => {
              setAdded((cur) => (cur.includes("successMetric") ? cur : [...cur, "successMetric"]));
              void patch({ successMetric }, { successMetric });
            }}
          />
        </PanelSection>
      )}

      {detail && (
        <AddFieldRow
          fields={[
            ...(!showDoneWhen && canEdit ? [{ key: "doneWhen" as const, label: "Done when" }] : []),
            ...(managed && !showMetric && editable ? [{ key: "successMetric" as const, label: "Success metric" }] : []),
          ]}
          onAdd={(key) => setAdded((cur) => [...cur, key])}
        />
      )}

      <PanelSection title="Tasks">
        <ul className="flex flex-col gap-1">
          {own.map((t) => (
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
          {own.length === 0 && <li className="text-xs text-muted-foreground">No tasks yet.</li>}
        </ul>
        {canEdit && !archivedParent && (
          <Button variant="secondary" size="sm" className="self-start" onClick={() => newTask.open({ storyId: id })}>
            <Plus className="h-3.5 w-3.5" aria-hidden />
            Add task
          </Button>
        )}
      </PanelSection>

      <PanelSection title="Activity">
        <CommentThread url={`/api/stories/${id}/comments`} canPost={canEdit} />
      </PanelSection>
    </div>
  );
}

