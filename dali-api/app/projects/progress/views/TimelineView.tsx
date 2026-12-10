import { useMemo } from "react";
import { useRevalidator } from "react-router";
import { useDialog } from "~/components/ui/dialog";
import { useToast } from "~/components/ui/toast";
import { useProgress } from "../context";
import { useSidePanel } from "../hooks";
import { flattenSprints } from "../sprints";
import { PlanTimeline } from "../timeline/PlanTimeline";
import { createStory, rescheduleEpic } from "../timeline/actions";
import { applyWeekToBoardParams } from "../timeline/params";
import { useTimelineParams } from "../timeline/TimelineControls";
import {
  buildEpicRows,
  columnsForAllTerms,
  columnsForTerm,
  countTasks,
  epicsInTerm,
  milestonesForColumns,
  pickTerm,
  sprintForColumn,
  weekHover,
} from "../timeline/sources";
import { EducationTimelineView } from "./EducationTimelineView";
import type { TimelineViewProps } from "./props";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";

export function TimelineView(props: TimelineViewProps) {
  const { boardKind } = useProgress();
  return boardKind === "EducationBoard" ? <EducationTimelineView /> : <PlanTimelineView {...props} />;
}

function PlanTimelineView(_props: TimelineViewProps) {
  const { timeline, data, tasks, canEdit } = useProgress();
  const { panel, openEpic, openStory } = useSidePanel();
  const { zoom, termParam, epicScope, write } = useTimelineParams();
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

  const rows = useMemo(() => {
    const epics =
      zoom === "term" && epicScope === "term"
        ? epicsInTerm(timeline?.epics ?? [], term)
        : (timeline?.epics ?? []);
    const mutedBeforeMs = zoom === "all" ? (columns.find((c) => c.current)?.startMs ?? null) : null;
    return buildEpicRows({
      epics,
      counts: countTasks(tasks, epics),
      rollups: data.rollups,
      sprints,
      priorities: timeline?.storyPriorities ?? {},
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
      canEdit,
      mutedBeforeMs,
    });
  }, [timeline, tasks, data.rollups, sprints, canEdit, zoom, columns, epicScope, term]);

  const termCodeById = useMemo(() => Object.fromEntries(data.terms.map((t) => [t.id, t.code])), [data.terms]);
  const milestones = useMemo(
    () => (zoom === "term" ? milestonesForColumns(columns, data.labMilestones, termCodeById) : []),
    [zoom, columns, data.labMilestones, termCodeById],
  );

  if (!timeline) {
    return (
      <div data-view="timeline">
        <EmptyState art="timeline-bars" title="No timeline for this board yet">
          Epics and their stories appear here once the team plans them.
        </EmptyState>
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
    />
    </div>
  );
}
