import { useMemo, useState, type ReactNode } from "react";
import { useRevalidator } from "react-router";
import { usePersistedState } from "~/hooks/usePersistedState";
import { useDialog } from "~/components/ui/dialog";
import { useToast } from "~/components/ui/toast";
import { useEpicManagement, useProgress } from "../context";
import { useBoardFilters, useDisplayPrefs, useProgressView, useSidePanel } from "../hooks";
import { applyPlanFilters } from "../state";
import { useDependencyIndex } from "../dependencies";
import { useNewTask } from "../new-task";
import { flattenSprints, sprintSpanLabel } from "../sprints";
import { useAttention } from "../attention";
import { useCheckInActions } from "../board/useCheckInActions";
import { CarryoverDialog } from "../timeline/CarryoverDialog";
import { PlanTimeline, type TimelineOverrun, type TimelinePlanning } from "../timeline/PlanTimeline";
import {
  createEpic,
  createStory,
  deleteItem,
  moveStoryToEpic,
  renameItem,
  reorderEpics,
  reorderStories,
  rescheduleEpic,
  setArchived,
  setMilestoneCheck,
} from "../timeline/actions";
import { planEmptyBody, useCarryoverPreview } from "../timeline/carryover-preview";
import { useCreateRequest } from "../timeline/planning";
import { isWeekZoom } from "../timeline/layout";
import { applyWeekToBoardParams } from "../timeline/params";
import { useTimelineParams } from "../timeline/TimelineControls";
import {
  buildEpicRows,
  columnsForAllTerms,
  columnsForTerm,
  countTasks,
  epicsInTerm,
  filterRowsByDependencies,
  milestonesForColumns,
  pickTerm,
  sprintForColumn,
  unscheduledLast,
  weekHover,
  withChecks,
} from "../timeline/sources";
import { EducationTimelineView } from "./EducationTimelineView";
import type { TimelineViewProps } from "./props";
import { TimelineEmpty } from "./TimelineEmptyState";

export function TimelineView(props: TimelineViewProps) {
  const { boardKind } = useProgress();
  return boardKind === "EducationBoard" ? <EducationTimelineView /> : <PlanTimelineView {...props} />;
}

function usePlanning({ zoom, bringOverHere }: { zoom: string; bringOverHere: boolean }): {
  value: TimelinePlanning | undefined;
  dialog: ReactNode;
} {
  const { timeline, projectId, options, tasks } = useProgress();
  const enabled = useEpicManagement();
  const [request, clearRequest] = useCreateRequest(projectId);
  const [bringOver, setBringOver] = useState(false);
  const [reloadPreview, setReloadPreview] = useState(0);
  const preview = useCarryoverPreview(projectId, enabled && bringOverHere, reloadPreview);
  const revalidator = useRevalidator();
  const dialog = useDialog();
  const toast = useToast();
  const newTask = useNewTask();

  if (!enabled) return { value: undefined, dialog: null };

  const fail = (fallback: string) => (e: unknown) => toast.error(e instanceof Error ? e.message : fallback);
  const run = (work: Promise<void>, fallback: string) =>
    work.then(() => revalidator.revalidate()).catch(fail(fallback));
  const create = async (work: Promise<void>, fallback: string) => {
    try {
      await work;
      await revalidator.revalidate();
      return true;
    } catch (e) {
      fail(fallback)(e);
      return false;
    }
  };

  const value: TimelinePlanning = {
    epics: (timeline?.epics ?? []).map((e) => ({ id: e.id, title: e.title })),
    stories: options.stories,
    tasks,
    emptyTitle: zoom === "term" ? "No epics this term" : "No epics yet",
    emptyBody: planEmptyBody(preview),
    request,
    onRequestHandled: clearRequest,
    onCreateEpic: (title) => create(createEpic(projectId, title), "The epic could not be added."),
    onCreateStory: (epicId, title) => create(createStory(epicId, title), "The story could not be added."),
    onRename: (kind, id, title) => run(renameItem(kind, id, title), "That name could not be saved."),
    onReorderEpics: (ids) => run(reorderEpics(projectId, ids), "The epics could not be reordered."),
    onReorderStories: (epicId, ids) => run(reorderStories(epicId, ids), "The stories could not be reordered."),
    onMoveToEpic: (storyId, epicId) => run(moveStoryToEpic(storyId, epicId), "The story could not be moved."),
    onAddTask: (storyId, epicId) => newTask.open({ storyId, epicId }),
    onBringOver: preview && preview.count > 0 ? () => setBringOver(true) : undefined,
    onArchive: (row) => {
      const kind = row.kind === "epic" ? "epic" : "story";
      const noun = kind === "epic" ? "Epic" : "Story";
      setArchived(kind, row.id, true)
        .then(() => {
          revalidator.revalidate();
          toast.success(`${noun} archived.`, {
            actions: [
              {
                label: "Undo",
                onClick: () => run(setArchived(kind, row.id, false), `The ${kind} could not be restored.`),
              },
            ],
          });
        })
        .catch(fail(`The ${kind} could not be archived.`));
    },
    onDelete: async (row, note) => {
      const kind = row.kind === "epic" ? "epic" : "story";
      const ok = await dialog.confirm({
        title: `Delete “${row.title}”?`,
        description: `${note} This can't be undone.`,
        confirmLabel: "Delete",
        tone: "destructive",
      });
      if (ok) run(deleteItem(kind, row.id), `The ${kind} could not be deleted.`);
    },
  };
  return {
    value,
    dialog: (
      <CarryoverDialog
        projectId={projectId}
        open={bringOver}
        onClose={() => {
          setBringOver(false);
          setReloadPreview((n) => n + 1);
        }}
      />
    ),
  };
}

function PlanTimelineView(_props: TimelineViewProps) {
  const { timeline, data, tasks, canEdit } = useProgress();
  const { panel, openEpic, openStory } = useSidePanel();
  const { zoom, termParam, epicScope, write } = useTimelineParams();
  const { unified } = useProgressView();
  const { filters } = useBoardFilters();
  const { prefs } = useDisplayPrefs();
  const dependencyIndex = useDependencyIndex();
  const [weekPx, setWeekPx] = usePersistedState<number | null>(`dali.progress.weekWidth.${data.projectId}`, null, isWeekZoom);
  const revalidator = useRevalidator();
  const dialog = useDialog();
  const toast = useToast();

  const sprints = useMemo(() => flattenSprints(data.terms), [data.terms]);
  const terms = timeline?.terms ?? [];
  const term = pickTerm(terms, data.todayMs, termParam);
  const teamSizes = timeline?.teamSizes ?? data.teamSizes;

  const columns = useMemo(() => {
    if (zoom === "all") return columnsForAllTerms(terms, data.todayMs, teamSizes);
    return term ? columnsForTerm(term, data.todayMs) : [];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoom, terms.length, term?.code, data.todayMs, teamSizes]);

  const allRows = useMemo(() => {
    const scoped =
      zoom === "term" && (unified || epicScope === "term")
        ? epicsInTerm(timeline?.epics ?? [], term)
        : (timeline?.epics ?? []);
    const epics = unified ? applyPlanFilters(scoped, tasks, filters, data.todayMs) : scoped;
    const mutedBeforeMs = zoom === "all" ? (columns.find((c) => c.current)?.startMs ?? null) : null;
    const built = buildEpicRows({
      epics,
      counts: countTasks(tasks, epics),
      rollups: data.rollups,
      sprints,
      tasks: tasks.map((t) => ({
        id: t.id,
        title: t.title,
        status: t.status,
        storyId: t.storyId,
        epicId: t.epicId,
        owner: t.assignees[0]?.name ?? null,
        sprintStartsOn: t.sprintStartsOn,
        carryCount: t.carryCount,
      })),
      audience: "team",
      mutedBeforeMs,
    });
    return unified ? unscheduledLast(built) : built;
  }, [timeline, tasks, data.rollups, sprints, zoom, columns, epicScope, term, unified, filters, data.todayMs]);
  const rows = useMemo(
    () => filterRowsByDependencies(allRows, filters.dependencies, dependencyIndex),
    [allRows, filters.dependencies, dependencyIndex],
  );

  const attention = useAttention();
  const checkIn = useCheckInActions();
  const overruns = useMemo(() => {
    const out = new Map<string, TimelineOverrun>();
    if (!attention) return out;
    for (const epic of attention.attention.epics) {
      const hit = attention.epicHits.get(epic.id)?.find((h) => h.reason === "past-end");
      if (!hit || hit.reason !== "past-end") continue;
      const planned = sprintSpanLabel(
        epic.startsAt ? Date.parse(epic.startsAt) : null,
        epic.endsAt ? Date.parse(epic.endsAt) : null,
        sprints,
      );
      const open = `${hit.openCount} ${hit.openCount === 1 ? "task is" : "tasks are"} still open.`;
      const target = { id: epic.id, title: epic.title };
      const suggested = hit.suggestedEnd;
      out.set(epic.id, {
        weeksOver: Math.max(1, Math.ceil(hit.daysOver / 7)),
        hover: {
          kind: "attention",
          kicker: "Needs a look",
          title: `${epic.title} ran past its end`,
          body: `Planned for ${planned}. ${open}`,
        },
        ...(canEdit
          ? {
              onExtend: suggested ? () => void checkIn.extendEpic(target, suggested) : undefined,
              extendLabel: suggested ? `Extend to sprint ${suggested.number}` : undefined,
              onMarkDone: () => void checkIn.markEpicDone(target),
            }
          : {}),
      });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attention, sprints, canEdit]);

  const termCodeById = useMemo(() => Object.fromEntries(data.terms.map((t) => [t.id, t.code])), [data.terms]);
  const [checks, setChecks] = useState<Record<string, boolean>>({});
  const labMilestones = useMemo(() => withChecks(data.labMilestones, checks), [data.labMilestones, checks]);
  const milestones = useMemo(
    () => (zoom === "term" && (!unified || prefs.showMilestones) ? milestonesForColumns(columns, labMilestones, termCodeById) : []),
    [zoom, columns, labMilestones, termCodeById, unified, prefs.showMilestones],
  );

  function toggleCheck(itemId: string, done: boolean) {
    setChecks((prev) => ({ ...prev, [itemId]: done }));
    setMilestoneCheck(data.projectId, itemId, done)
      .then(() => revalidator.revalidate())
      .catch((e: unknown) => {
        setChecks((prev) => ({ ...prev, [itemId]: !done }));
        toast.error(e instanceof Error ? e.message : "That item could not be saved.");
      });
  }

  const todayTerm = pickTerm(terms, data.todayMs, null);
  const planning = usePlanning({
    zoom,
    bringOverHere: canEdit && rows.length === 0 && !!term && term.code === todayTerm?.code,
  });

  if (!timeline) {
    return (
      <div data-view="timeline">
        <TimelineEmpty />
      </div>
    );
  }

  return (
    <div data-view="timeline" className="min-w-0">
    <PlanTimeline
      columns={columns}
      rows={rows}
      milestones={milestones}
      todayMs={data.todayMs}
      audience="team"
      selected={panel}
      panelOpen={panel !== null}
      editable={canEdit}
      columnHover={(c) => weekHover(c, sprintForColumn(c, sprints), tasks, "team")}
      onOpen={(kind, id) => (kind === "epic" ? openEpic(id) : kind === "story" ? openStory(id) : undefined)}
      onColumnClick={(c) => {
        const sprint = sprintForColumn(c, sprints);
        if (c.week !== null && sprint) write((p) => applyWeekToBoardParams(p, sprint.startsOn, data.currentSprintStart));
      }}
      onToggleCheck={canEdit ? toggleCheck : undefined}
      onReschedule={(id, span) => {
        rescheduleEpic(id, span)
          .then(() => revalidator.revalidate())
          .catch((e: unknown) => toast.error(e instanceof Error ? e.message : "The epic could not be rescheduled."));
      }}
      onAddStory={async (epicId) => {
        const title = await dialog.prompt({ title: "Add story", label: "Story name" });
        if (!title?.trim()) return;
        try {
          await createStory(epicId, title.trim());
          revalidator.revalidate();
        } catch (e) {
          toast.error(e instanceof Error ? e.message : "The story could not be added.");
        }
      }}
      emptyArt="timeline-bars"
      emptyText="Epics and their stories appear here once the team plans them."
      planning={planning.value}
      groupUnscheduled={unified}
      expandAll={unified && prefs.expandStories}
      dependencies={dependencyIndex}
      overruns={overruns}
      weekPx={weekPx}
      onWeekPxChange={setWeekPx}
      fill
    />
    {planning.dialog}
    </div>
  );
}
