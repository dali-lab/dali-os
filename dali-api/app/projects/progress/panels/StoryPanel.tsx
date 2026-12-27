import { useEffect, useMemo, useState } from "react";
import { PANEL_FIELD, PanelFact } from "~/components/PanelField";
import { Skeleton, SkeletonText } from "~/components/ui/Skeleton";
import { Select } from "~/components/ui/floating";
import { type BoardStoryOwner, type TaskStatus } from "~/projects/lib/task-board";
import type { ChecklistItem } from "~/projects/lib/task-checklist";
import { useEpicManagement, useProgress } from "../context";
import { useSidePanel } from "../hooks";
import { useNewTask } from "../new-task";
import { flattenSprints } from "../sprints";
import { sendJson, useSave, useSavedDraft } from "./autosave";
import {
  AddFieldRow,
  ArchiveMenuItem,
  ArchivedBanner,
  ChecklistField,
  CommentThread,
  MetricField,
  OwnerField,
  checklistCount,
  PanelAdd,
  PanelEyebrow,
  PanelListRow,
  PanelRow,
  PanelSection,
  PanelTrigger,
  ProgressFact,
  TextAreaField,
  TitleField,
} from "./fields";
import { STORY_TEMPLATE, notesToSave, previousFields, sprintSpan, taskProgress, type ArchivedBy } from "./model";
import { epicOptions } from "./parent";
import type { StoryPanelProps } from "./props";
import { TaskStatusPill } from "../PropertyChip";
import { DependencyRows, pickItems } from "./DependencyRows";
import { SprintsField } from "./SprintsField";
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
  startsAt?: string | null;
  endsAt?: string | null;
  successMetric?: string | null;
  owner?: BoardStoryOwner | null;
  archivedAt?: string | null;
  archivedBy?: ArchivedBy;
};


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
  const [checklist, saveChecklist] = useSavedDraft(detail?.checklist ?? []);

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

  const movedOrArchivedElsewhere =
    !!story && !!detail && (detail.epicId !== story.epicId || !!detail.archivedAt !== !!story.archived);
  useEffect(() => {
    if (!movedOrArchivedElsewhere) return;
    let alive = true;
    void sendJson(`/api/stories/${id}`, "GET").then((res) => {
      if (!alive || !res.ok) return;
      const { epicId, epicTitle, dependsOn, blocks, archivedAt, archivedBy } = res.data as StoryDetail;
      setDetail((d) => (d ? { ...d, epicId, epicTitle, dependsOn, blocks, archivedAt, archivedBy } : d));
    });
    return () => {
      alive = false;
    };
    // Only the board's own reload can show a change made outside this panel.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, story?.epicId, story?.archived]);

  const own = useMemo(() => tasks.filter((t) => t.storyId === id), [tasks, id]);
  const sprints = useMemo(() => flattenSprints(data.terms), [data.terms]);
  const rollup = data.rollups.stories[id];

  if (!story) return <p className="text-sm text-muted-foreground">This story is not on this board.</p>;
  if (missing) return <p className="text-sm text-muted-foreground">This story could not be loaded.</p>;

  const patch = async (body: Record<string, unknown>, local: Partial<StoryDetail>) => {
    const previous = detail ? previousFields(detail, local) : {};
    setDetail((d) => (d ? { ...d, ...local } : d));
    const saved = await save(`/api/stories/${id}`, "POST", body);
    if (!saved) setDetail((d) => (d ? { ...d, ...previous } : d));
    return saved;
  };
  const progress = taskProgress(own);
  const span = sprintSpan(own, sprints);
  const showDoneWhen = !!detail && (checklist.length > 0 || added.includes("doneWhen"));
  const showMetric = managed && !!detail && (!!detail.successMetric?.trim() || added.includes("successMetric"));
  const editable = canEdit && managed;
  const epicId = detail?.epicId ?? story.epicId;
  const archivedParent =
    !!story.archived || !!detail?.archivedAt || !!options.epics.find((e) => e.id === epicId)?.archived;
  const siblings = options.stories
    .filter((s) => s.id !== id && s.epicId === epicId && !s.archived)
    .map((s) => ({ id: s.id, label: s.title, status: data.rollups.stories[s.id]?.effective ?? ("Backlog" as const) }));
  const setArchived = (archived: boolean) =>
    patch(
      { archived },
      {
        archivedAt: archived ? new Date().toISOString() : null,
        archivedBy: archived ? { id: currentUserId, name: currentUserName } : null,
      },
    );

  return (
    <div className="flex min-w-0 flex-col gap-4" data-panel-body="story">
      {managed && canEdit && detail && <ArchiveMenuItem kind="story" archived={!!detail.archivedAt} onSet={setArchived} />}
      {managed && detail?.archivedAt && (
        <ArchivedBanner kind="story" archivedAt={detail.archivedAt} archivedBy={detail.archivedBy} canRestore={canEdit} onRestore={() => void setArchived(false)} />
      )}
      <div className="flex flex-col gap-1">
        <PanelEyebrow>Story</PanelEyebrow>
        <TitleField value={story.title} disabled={!canEdit} onCommit={(title) => void patch({ title }, { title })} />
      </div>

      <div className="flex flex-col gap-0.5">
        <PanelRow label="Status">
          <StatusOverride
            rollup={rollup}
            disabled={!canEdit}
            hint={editable ? "Set from its tasks. You can set it by hand." : undefined}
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
          ) : detail ? (
            <SprintsField
              startsAt={detail.startsAt ?? null}
              endsAt={detail.endsAt ?? null}
              fallback={span}
              sprints={sprints}
              milestones={data.labMilestones}
              todayMs={data.todayMs}
              disabled={!editable}
              onChange={(dates) => void patch(dates, dates)}
              onClear={() => void patch({ startsAt: null, endsAt: null }, { startsAt: null, endsAt: null })}
            />
          ) : (
            <Skeleton className="h-3 w-24" />
          )}
        </PanelRow>
        {managed && (
          <PanelRow label="Part of">
            <Select
              ariaLabel="Part of"
              value={epicId}
              disabled={!editable || !detail}
              buttonClassName={PANEL_FIELD}
              bare
              trigger={
                <PanelTrigger editable={editable} add="Add to an epic">
                  <span className="truncate">{options.epics.find((e) => e.id === epicId)?.title ?? detail?.epicTitle}</span>
                </PanelTrigger>
              }
              searchable
              searchPlaceholder="Search epics"
              options={epicOptions(options.epics, epicId)}
              onChange={(next) => {
                if (next !== epicId) void patch({ epicId: next }, { epicId: next, dependsOn: [], blocks: [] });
              }}
            />
          </PanelRow>
        )}
        {detail && (
          <DependencyRows
            options={siblings.map((s) => ({ value: s.id, label: s.label }))}
            dependsOn={detail.dependsOn ?? []}
            blockedBy={pickItems(siblings, detail.dependsOn ?? [])}
            blocks={pickItems(siblings, detail.blocks ?? [])}
            disabled={!canEdit}
            onChange={(dependsOn) => void patch({ dependsOn }, { dependsOn })}
            onOpen={openStory}
          />
        )}
        <PanelRow label="Progress">
          <ProgressFact {...progress} />
        </PanelRow>
      </div>

      {detail && (
        <AddFieldRow
          fields={[
            ...(!showDoneWhen && canEdit ? [{ key: "doneWhen" as const, label: "Done when" }] : []),
            ...(managed && !showMetric && editable ? [{ key: "successMetric" as const, label: "Success metric" }] : []),
          ]}
          onAdd={(key) => setAdded((cur) => [...cur, key])}
        />
      )}

      <PanelSection title="Description">
        {detail ? (
          <TextAreaField
            ariaLabel="Description"
            value={detail.notes ?? ""}
            disabled={!canEdit}
            markdown
            rows={detail.notes ? 1 : 3}
            placeholder={canEdit ? STORY_TEMPLATE : "No description."}
            onCommit={(draft) => {
              const next = notesToSave(draft, detail.notes);
              if (next !== undefined) void patch({ notes: next }, { notes: next });
            }}
          />
        ) : (
          <SkeletonText lines={2} label="Loading the description" />
        )}
      </PanelSection>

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

      {showDoneWhen && detail && (
        <PanelSection title="Done when" count={checklistCount(checklist)}>
          <ChecklistField
            items={checklist}
            disabled={!canEdit}
            onChange={(next) => {
              setAdded((cur) => (cur.includes("doneWhen") ? cur : [...cur, "doneWhen"]));
              saveChecklist(next, async () => {
                const saved = await save(`/api/stories/${id}/checklist`, "PUT", { checklist: next });
                if (saved) setDetail((d) => (d ? { ...d, checklist: next } : d));
                return saved;
              });
            }}
          />
        </PanelSection>
      )}

      <PanelSection title="Tasks" count={own.length}>
        <ul className="flex flex-col">
          {own.map((t) => (
            <PanelListRow key={t.id} title={t.title} onOpen={() => openTask(t.id)}>
              <TaskStatusPill status={t.status} />
            </PanelListRow>
          ))}
          {own.length === 0 && <li className="text-xs text-muted-foreground">No tasks yet.</li>}
        </ul>
        {canEdit && !archivedParent && (
          <PanelAdd onClick={() => newTask.open({ storyId: id })}>Add task</PanelAdd>
        )}
      </PanelSection>

      <PanelSection title="Activity" ruled>
        <CommentThread url={`/api/stories/${id}/comments`} canPost={canEdit} />
      </PanelSection>
    </div>
  );
}

