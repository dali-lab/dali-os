import { useEffect, useMemo, useState } from "react";
import { PanelFact } from "~/components/PanelField";
import { ProgressBar } from "~/components/ui/ProgressBar";
import { Skeleton, SkeletonText } from "~/components/ui/Skeleton";
import type { BoardStoryOwner, TaskStatus } from "~/projects/lib/task-board";
import { useEpicManagement, useProgress } from "../context";
import { useSidePanel } from "../hooks";
import { useNewTask } from "../new-task";
import { flattenSprints } from "../sprints";
import { NameField } from "../timeline/NameField";
import type { ProgressTask } from "../types";
import { sendJson, useSave, useSavedDraft } from "./autosave";
import {
  AddFieldRow,
  ArchiveMenuItem,
  ArchivedBanner,
  CommentThread,
  MetricField,
  OwnerAvatar,
  OwnerField,
  PanelAdd,
  PanelEyebrow,
  PanelListRow,
  PanelRow,
  PanelSection,
  ProgressFact,
  TextAreaField,
  TitleField,
} from "./fields";
import { previousFields, sprintSpan, taskProgress, type ArchivedBy } from "./model";
import type { EpicPanelProps } from "./props";
import { TaskStatusPill } from "../PropertyChip";
import { DependencyRows, pickItems } from "./DependencyRows";
import { SprintsField } from "./SprintsField";
import { StatusOverride } from "./StatusOverride";

type EpicField = "outcome" | "successMetric";

type EpicDetail = {
  description: string | null;
  statusOverride: TaskStatus | null;
  dependsOn?: string[];
  blocks?: string[];
  owner?: BoardStoryOwner | null;
  successMetric?: string | null;
  archivedAt?: string | null;
  archivedBy?: ArchivedBy;
};


export function EpicPanel({ id }: EpicPanelProps) {
  const { options, data, tasks, canEdit, currentUserId, currentUserName } = useProgress();
  const managed = useEpicManagement();
  const epic = options.epics.find((e) => e.id === id);
  const { openEpic, openStory, openTask } = useSidePanel();
  const newTask = useNewTask();
  const save = useSave();
  const [detail, setDetail] = useState<EpicDetail | null>(null);
  const [missing, setMissing] = useState(false);
  const [added, setAdded] = useState<EpicField[]>([]);
  const [dates, saveDates] = useSavedDraft({ startsAt: epic?.startsAt ?? null, endsAt: epic?.endsAt ?? null });

  useEffect(() => {
    let alive = true;
    setDetail(null);
    setAdded([]);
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

  const archivedElsewhere = !!epic && !!detail && !!detail.archivedAt !== !!epic.archived;
  useEffect(() => {
    if (!archivedElsewhere) return;
    let alive = true;
    void sendJson(`/api/epics/${id}`, "GET").then((res) => {
      if (!alive || !res.ok) return;
      const { archivedAt, archivedBy } = res.data as EpicDetail;
      setDetail((d) => (d ? { ...d, archivedAt, archivedBy } : d));
    });
    return () => {
      alive = false;
    };
    // Only the board's own reload can show a change made outside this panel.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, epic?.archived]);

  const stories = useMemo(
    () => options.stories.filter((s) => s.epicId === id && (epic?.archived || !s.archived)),
    [options.stories, id, epic?.archived],
  );
  const own = useMemo(() => tasks.filter((t) => t.epicId === id), [tasks, id]);
  const sprints = useMemo(() => flattenSprints(data.terms), [data.terms]);
  const rollup = data.rollups.epics[id];

  if (!epic) return <p className="text-sm text-muted-foreground">This epic is not on this board.</p>;
  if (missing) return <p className="text-sm text-muted-foreground">This epic could not be loaded.</p>;

  const patch = async (body: Record<string, unknown>, local: Partial<EpicDetail>) => {
    const previous = detail ? previousFields(detail, local) : {};
    setDetail((d) => (d ? { ...d, ...local } : d));
    const saved = await save(`/api/epics/${id}`, "POST", body);
    if (!saved) setDetail((d) => (d ? { ...d, ...previous } : d));
    return saved;
  };
  const setDates = (next: typeof dates) => saveDates(next, () => save(`/api/epics/${id}`, "POST", next));
  const span = sprintSpan(own, sprints);
  const editable = canEdit && managed;
  const setArchived = (archived: boolean) =>
    patch(
      { archived },
      {
        archivedAt: archived ? new Date().toISOString() : null,
        archivedBy: archived ? { id: currentUserId, name: currentUserName } : null,
      },
    );

  const siblings = options.epics
    .filter((e) => e.id !== id && !e.archived)
    .map((e) => ({ id: e.id, label: e.title, status: data.rollups.epics[e.id]?.effective ?? ("Backlog" as const) }));
  const dependencies = detail && (
    <DependencyRows
      options={siblings.map((e) => ({ value: e.id, label: e.label }))}
      dependsOn={detail.dependsOn ?? []}
      blockedBy={pickItems(siblings, detail.dependsOn ?? [])}
      blocks={pickItems(siblings, detail.blocks ?? [])}
      disabled={!canEdit}
      onChange={(dependsOn) => void patch({ dependsOn }, { dependsOn })}
      onOpen={openEpic}
    />
  );
  const description = (ariaLabel: string, placeholder: string, onEdit?: () => void) =>
    detail ? (
      <TextAreaField
        ariaLabel={ariaLabel}
        value={detail.description ?? ""}
        disabled={!canEdit}
        markdown
        placeholder={placeholder}
        onCommit={(next) => {
          onEdit?.();
          const value = next.trim() ? next.trim() : null;
          if (value !== detail.description) void patch({ description: value }, { description: value });
        }}
      />
    ) : (
      <SkeletonText lines={2} label="Loading the description" />
    );
  const showOutcome = !!detail && (!!detail.description?.trim() || added.includes("outcome"));
  const showMetric = !!detail && (!!detail.successMetric?.trim() || added.includes("successMetric"));
  const looseTasks = own.filter((t) => !t.storyId);
  const progress = taskProgress(own);

  return (
    <div className="flex min-w-0 flex-col gap-4" data-panel-body="epic">
      {managed && canEdit && detail && <ArchiveMenuItem kind="epic" archived={!!detail.archivedAt} onSet={setArchived} />}
      {managed && detail?.archivedAt && (
        <ArchivedBanner kind="epic" archivedAt={detail.archivedAt} archivedBy={detail.archivedBy} canRestore={canEdit} onRestore={() => void setArchived(false)} />
      )}
      <div className="flex flex-col gap-1">
        <PanelEyebrow>Epic</PanelEyebrow>
        <TitleField value={epic.title} disabled={!canEdit} onCommit={(title) => void patch({ title }, {})} />
      </div>

      <div className="flex flex-col gap-0.5">
        <PanelRow label="Status">
          <StatusOverride
            rollup={rollup}
            disabled={!canEdit}
            hint={editable ? "Set from its stories. You can set it by hand." : undefined}
            onSet={(next) => void patch({ statusOverride: next }, { statusOverride: next })}
          />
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
              <Skeleton className="h-3 w-24" />
            )}
          </PanelRow>
        )}
        <PanelRow label="Sprints">
          {!managed ? (
            <PanelFact>{span}</PanelFact>
          ) : (
            <SprintsField
              {...dates}
              sprints={sprints}
              milestones={data.labMilestones}
              todayMs={data.todayMs}
              disabled={!editable}
              onChange={setDates}
              onClear={() => setDates({ startsAt: null, endsAt: null })}
            />
          )}
        </PanelRow>
        {dependencies}
        <PanelRow label="Progress">
          <ProgressFact {...progress} />
        </PanelRow>
      </div>

      {managed ? (
        <>
          {detail && (
            <AddFieldRow
              fields={[
                ...(!showOutcome && canEdit ? [{ key: "outcome" as const, label: "Outcome" }] : []),
                ...(!showMetric && editable ? [{ key: "successMetric" as const, label: "Success metric" }] : []),
              ]}
              onAdd={(key) => setAdded((cur) => [...cur, key])}
            />
          )}
          {showOutcome && (
            <PanelSection title="Outcome">
              {description("Outcome", "What changes for people when this is done?", () =>
                setAdded((cur) => (cur.includes("outcome") ? cur : [...cur, "outcome"])),
              )}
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
        </>
      ) : (
        <PanelSection title="Description">{description("Description", "No description.")}</PanelSection>
      )}

      <PanelSection title="Stories" count={stories.length}>
        <ul className="flex flex-col">
          {stories.map((s) =>
            managed ? (
              <StoryRow key={s.id} story={s} tasks={tasks} onOpen={() => openStory(s.id)} />
            ) : (
              <PanelListRow key={s.id} title={s.title} onOpen={() => openStory(s.id)}>
                <TaskStatusPill status={data.rollups.stories[s.id]?.effective ?? "Backlog"} />
              </PanelListRow>
            ),
          )}
          {stories.length === 0 && <li className="text-xs text-muted-foreground">No stories yet.</li>}
        </ul>
        {editable && !detail?.archivedAt && <AddStoryRow onAdd={(title) => save(`/api/epics/${id}/stories`, "POST", { title })} />}
      </PanelSection>

      <PanelSection title="Tasks without a story" count={looseTasks.length}>
        <ul className="flex flex-col">
          {looseTasks.length === 0 && <li className="text-xs text-muted-foreground">No tasks outside a story.</li>}
          {looseTasks.map((t) => (
            <PanelListRow key={t.id} title={t.title} onOpen={() => openTask(t.id)}>
              <TaskStatusPill status={t.status} />
            </PanelListRow>
          ))}
        </ul>
        {canEdit && !epic.archived && !detail?.archivedAt && (
          <PanelAdd onClick={() => newTask.open({ epicId: id })}>Add task</PanelAdd>
        )}
      </PanelSection>

      {managed && (
        <PanelSection title="Activity" ruled>
          <CommentThread url={`/api/epics/${id}/comments`} canPost={canEdit} />
        </PanelSection>
      )}
    </div>
  );
}

function StoryRow({
  story,
  tasks,
  onOpen,
}: {
  story: { id: string; title: string; owner?: BoardStoryOwner | null };
  tasks: readonly ProgressTask[];
  onOpen: () => void;
}) {
  const progress = taskProgress(tasks.filter((t) => t.storyId === story.id));
  return (
    <PanelListRow title={story.title} onOpen={onOpen} data-story-row={story.id}>
        <OwnerAvatar owner={story.owner} />
        <ProgressBar
          label="Tasks done"
          pct={progress.total ? (progress.done / progress.total) * 100 : 0}
          tone={progress.total > 0 && progress.done === progress.total ? "success" : "accent"}
          className="w-12 shrink-0"
        />
        <span className="w-9 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
          {progress.done}/{progress.total}
        </span>
    </PanelListRow>
  );
}

function AddStoryRow({ onAdd }: { onAdd: (title: string) => Promise<boolean> }) {
  const [adding, setAdding] = useState(false);
  if (!adding) {
    return <PanelAdd onClick={() => setAdding(true)}>Add story</PanelAdd>;
  }
  return (
    <div className="flex items-center gap-2 px-2">
      <NameField label="New story" placeholder="Story name" onSubmit={onAdd} onClose={() => setAdding(false)} />
    </div>
  );
}
