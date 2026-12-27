import { useMemo } from "react";
import { useProgress } from "../context";
import { PlanList } from "../list/PlanList";
import { epicsInTerm, pickTerm } from "../timeline/sources";
import { useTimelineParams } from "../timeline/TimelineControls";
import type { ProgressTask } from "../types";

export function OutlineView({ tasks, filtered }: { tasks: ProgressTask[]; filtered: boolean }) {
  const { timeline, data } = useProgress();
  const { zoom, termParam } = useTimelineParams();
  const hidden = useMemo(() => {
    if (!timeline || zoom !== "term") return undefined;
    const term = pickTerm(timeline.terms, data.todayMs, termParam);
    const keep = new Set(epicsInTerm(timeline.epics, term).map((e) => e.id));
    return new Set(timeline.epics.filter((e) => !keep.has(e.id)).map((e) => e.id));
  }, [timeline, zoom, termParam, data.todayMs]);
  return <PlanList tasks={tasks} filtered={filtered} hiddenEpicIds={hidden} />;
}
