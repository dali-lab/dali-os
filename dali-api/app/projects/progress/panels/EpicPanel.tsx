import { useEffect, useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "~/components/ui/Button";
import { DateField } from "~/components/ui/DateField";
import { Pill } from "~/components/ui/Pill";
import { ProgressBar } from "~/components/ui/ProgressBar";
import { TextInput } from "~/components/ui/TextInput";
import { TASK_STATUS_LABELS } from "~/projects/lib/task-board";
import type { BoardStoryOwner, TaskStatus } from "~/projects/lib/task-board";
import { useEpicManagement, useProgress } from "../context";
import { useSidePanel } from "../hooks";
import { useNewTask } from "../new-task";
import { flattenSprints } from "../sprints";
import { epicDatesBody } from "../timeline/actions";
import type { ProgressTask } from "../types";
import { dayOf, useSave } from "./autosave";
import {
  ArchiveMenuItem,
  ArchivedBanner,
  CommentThread,
  FIELD_CAPTION,
  MetricField,
  OwnerAvatar,
  OwnerField,
  PanelEyebrow,
  PanelRow,
  PanelSection,
  TextAreaField,
  TitleField,
} from "./fields";
import { PRIORITY_CHIPS, dayToMs, epicSprintLabel, snapEpicSpan, sprintSpan, taskProgress, type WeekTerm, type ArchivedBy } from "./model";
import type { EpicPanelProps } from "./props";
import { DependencyRows } from "./DependencyRows";
import { StatusOverride } from "./StatusOverride";

type EpicDetail = {
  description: string | null;
  statusOverride: TaskStatus | null;
  dependsOn?: string[];
  blocks?: string[];
  startsAt?: string | null;
  endsAt?: string | null;
  owner?: BoardStoryOwner | null;
  successMetric?: string | null;
  archivedAt?: string | null;
  archivedBy?: ArchivedBy;
};

const isOpen = (s: TaskStatus | undefined) => s !== "Done" && s !== "Cancelled";

export function EpicPanel({ id }: EpicPanelProps) {
  const { options, data, tasks, canEdit, timeline, currentUserId, currentUserName } = useProgress();
  const managed = useEpicManagement();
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
    setDetail((d) => (d ? { ...d, ...local } : d));
    await save(`/api/epics/${id}`, "POST", body);
  };
  const span = sprintSpan(own, sprints);
  const editable = canEdit && managed;
  const setArchived = (archived: boolean) =>
    void patch(
      { archived },
      {
        archivedAt: archived ? new Date().toISOString() : null,
        archivedBy: archived ? { id: currentUserId, name: currentUserName } : null,
      },
    );

  const dependencies = detail && (
    <DependencyRows
      candidates={options.epics
        .filter((e) => e.id !== id && !e.archived)
        .map((e) => ({ id: e.id, label: e.title, open: isOpen(data.rollups.epics[e.id]?.effective) }))}
      dependsOn={detail.dependsOn ?? []}
      blocks={detail.blocks ?? []}
      disabled={!canEdit}
      onChange={(dependsOn) => void patch({ dependsOn }, { dependsOn })}
      onOpen={openEpic}
      managed={managed}
      tone="epic"
    />
  );
  const description = (ariaLabel: string, placeholder: string) =>
    detail ? (
      <TextAreaField
        ariaLabel={ariaLabel}
        value={detail.description ?? ""}
        disabled={!canEdit}
        markdown
        placeholder={placeholder}
        onCommit={(next) => {
          const value = next.trim() ? next.trim() : null;
          if (value !== detail.description) void patch({ description: value }, { description: value });
        }}
      />
    ) : (
      <p className="text-xs text-muted-foreground">Loading</p>
    );
  const looseTasks = own.filter((t) => !t.storyId);
  const progress = taskProgress(own);

  return (
    <div className="flex min-w-0 flex-col gap-4" data-panel-body="epic">
      {managed && canEdit && detail && <ArchiveMenuItem archived={!!detail.archivedAt} onSet={setArchived} />}
      {managed && detail?.archivedAt && (
        <ArchivedBanner kind="epic" archivedAt={detail.archivedAt} archivedBy={detail.archivedBy} canRestore={canEdit} onRestore={() => setArchived(false)} />
      )}
      <div className="flex flex-col gap-1">
        <PanelEyebrow tone="epic">Epic</PanelEyebrow>
        <TitleField value={epic.title} disabled={!canEdit} onCommit={(title) => void patch({ title }, {})} />
      </div>

      <div className="flex flex-col gap-2">
        <PanelRow label="Status">
          <StatusOverride
            rollup={rollup}
            disabled={!canEdit}
            hint={editable ? "Set from its stories. You can set it by hand." : undefined}
            onSet={(next) => void patch({ statusOverride: next }, { statusOverride: next })}
          />
        </PanelRow>
        {managed ? (
          <>
            <PanelRow label="Sprints">
              {detail ? (
                <EpicWeeks
                  startsAt={detail.startsAt ?? null}
                  endsAt={detail.endsAt ?? null}
                  terms={timeline?.terms.length ? timeline.terms : options.termSpans}
                  disabled={!editable}
                  onChange={(dates) => void patch(dates, dates)}
                />
              ) : (
                <span className="text-xs text-muted-foreground">Loading</span>
              )}
            </PanelRow>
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
            {dependencies}
            <PanelRow label="Progress">
              <div className="flex min-w-0 flex-1 items-center gap-2.5">
                <ProgressBar pct={progress.total ? (progress.done / progress.total) * 100 : 0} className="w-24 shrink-0" />
                <span className="text-sm text-foreground">{progress.label}</span>
              </div>
            </PanelRow>
          </>
        ) : (
          <>
            <PanelRow label="Sprints">
              <span className="text-sm text-foreground">{span ?? "Not planned"}</span>
            </PanelRow>
            <PanelRow label="Progress">
              <span className="text-sm text-foreground">{progress.label}</span>
            </PanelRow>
            {dependencies}
          </>
        )}
      </div>

      {managed ? (
        <div className="flex flex-col gap-3 rounded-lg bg-os-well p-3" data-epic-outcome>
          <div className="flex flex-col gap-1.5">
            <span className={FIELD_CAPTION}>Outcome</span>
            {description("Outcome", "What changes for people when this is done?")}
          </div>
          <div className="flex flex-col gap-1.5">
            <span className={FIELD_CAPTION}>Success metric</span>
            {detail && (
              <MetricField
                value={detail.successMetric ?? null}
                disabled={!editable}
                onCommit={(successMetric) => void patch({ successMetric }, { successMetric })}
              />
            )}
          </div>
        </div>
      ) : (
        <PanelSection title="Description">{description("Description", "No description.")}</PanelSection>
      )}

      <PanelSection title="Stories" count={managed ? stories.length : undefined}>
        <ul className="flex flex-col gap-1">
          {stories.map((s) =>
            managed ? (
              <StoryRow key={s.id} story={s} tasks={tasks} onOpen={() => openStory(s.id)} />
            ) : (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() => openStory(s.id)}
                  className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1 text-left text-sm hover:bg-muted/40"
                >
                  <span className="min-w-0 truncate text-foreground">{s.title}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {TASK_STATUS_LABELS[data.rollups.stories[s.id]?.effective ?? "Backlog"]}
                  </span>
                </button>
              </li>
            ),
          )}
          {stories.length === 0 && <li className="text-xs text-muted-foreground">No stories yet.</li>}
        </ul>
        {editable && !detail?.archivedAt && <AddStoryRow onAdd={(title) => save(`/api/epics/${id}/stories`, "POST", { title })} />}
      </PanelSection>

      <PanelSection title="Tasks without a story" count={managed ? looseTasks.length : undefined}>
        <ul className="flex flex-col gap-1">
          {looseTasks.map((t) => (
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

      {managed && (
        <PanelSection title="Activity">
          <CommentThread url={`/api/epics/${id}/comments`} canPost={canEdit} />
        </PanelSection>
      )}
    </div>
  );
}

function EpicWeeks({
  startsAt,
  endsAt,
  terms,
  disabled,
  onChange,
}: {
  startsAt: string | null;
  endsAt: string | null;
  terms: readonly WeekTerm[];
  disabled: boolean;
  onChange: (dates: { startsAt: string; endsAt: string }) => void;
}) {
  const label = epicSprintLabel(startsAt, endsAt, terms) ?? "Not scheduled";
  const current = startsAt && endsAt ? { startMs: Date.parse(startsAt), endMs: Date.parse(endsAt) } : null;
  const pick = (edge: "start" | "end", day: string) => {
    if (day) onChange(epicDatesBody(snapEpicSpan(edge, dayToMs(day), current, terms)));
  };
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="text-sm font-semibold text-foreground">{label}</span>
      {!disabled && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <DateField mode="date" ariaLabel="Starts" value={dayOf(startsAt)} onChange={(v) => pick("start", v)} />
            <span className="text-xs text-muted-foreground">to</span>
            <DateField mode="date" ariaLabel="Ends" value={dayOf(endsAt)} onChange={(v) => pick("end", v)} />
          </div>
          <p className="text-xs text-muted-foreground">Pick dates, or drag its bar on the timeline.</p>
        </>
      )}
    </div>
  );
}

function StoryRow({
  story,
  tasks,
  onOpen,
}: {
  story: { id: string; title: string; priority?: keyof typeof PRIORITY_CHIPS | null; owner?: BoardStoryOwner | null };
  tasks: readonly ProgressTask[];
  onOpen: () => void;
}) {
  const progress = taskProgress(tasks.filter((t) => t.storyId === story.id));
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        data-story-row={story.id}
        className="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-sm hover:bg-os-hover"
      >
        <span className="min-w-0 flex-1 truncate text-foreground">{story.title}</span>
        <OwnerAvatar owner={story.owner} />
        {story.priority && (
          <Pill size="xs" className="shrink-0">
            {PRIORITY_CHIPS[story.priority]}
          </Pill>
        )}
        <ProgressBar
          pct={progress.total ? (progress.done / progress.total) * 100 : 0}
          tone={progress.total > 0 && progress.done === progress.total ? "success" : "accent"}
          className="w-12 shrink-0"
        />
        <span className="w-9 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
          {progress.done}/{progress.total}
        </span>
      </button>
    </li>
  );
}

function AddStoryRow({ onAdd }: { onAdd: (title: string) => Promise<boolean> }) {
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    const title = draft.trim();
    if (!title || busy) return;
    setBusy(true);
    const ok = await onAdd(title);
    setBusy(false);
    if (ok) setDraft("");
  };
  return (
    <div className="flex items-center gap-2 px-2">
      <Plus className="h-3.5 w-4 shrink-0 text-muted-foreground" aria-hidden />
      <TextInput
        variant="bare"
        aria-label="Add story"
        value={draft}
        disabled={busy}
        maxLength={200}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            void submit();
          } else if (e.key === "Escape") {
            setDraft("");
          }
        }}
        placeholder="Add story"
        className="h-7 flex-1 text-sm"
      />
    </div>
  );
}
