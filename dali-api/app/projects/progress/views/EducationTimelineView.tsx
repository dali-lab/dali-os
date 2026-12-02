import { useMemo } from "react";
import { utcDayMs } from "~/lib/lab-weeks.shared";
import { useProgress } from "../context";
import { OfferingTimeline } from "../timeline/OfferingTimeline";
import { buildOfferingRows, yearTimelineColumns } from "../timeline/offerings";
import { applyOfferingToBoardParams } from "../timeline/params";
import { columnsForTerm, pickTerm } from "../timeline/sources";
import { useTimelineParams } from "../timeline/TimelineControls";

export function EducationTimelineView() {
  const { timeline, data, tasks } = useProgress();
  const { zoom, termParam, write } = useTimelineParams();
  const education = timeline?.education ?? null;
  const terms = timeline?.terms ?? [];
  const term = pickTerm(terms, data.todayMs, termParam);

  const columns = useMemo(() => {
    if (!education) return [];
    if (zoom === "year") return yearTimelineColumns(education.columns, data.todayMs);
    return term ? columnsForTerm(term, data.todayMs) : [];
  }, [education, zoom, term, data.todayMs]);

  const rows = useMemo(() => {
    if (!education) return [];
    const window =
      zoom === "term" && term
        ? { fromMs: utcDayMs(Date.parse(term.startsAt)), toMs: utcDayMs(Date.parse(term.endsAt)) }
        : undefined;
    return buildOfferingRows({ offerings: education.offerings, tasks, todayMs: data.todayMs, window });
  }, [education, zoom, term, tasks, data.todayMs]);

  return (
    <div data-view="timeline" className="min-w-0">
      <OfferingTimeline
        columns={columns}
        rows={rows}
        todayMs={data.todayMs}
        onSelect={(id) => write((p) => applyOfferingToBoardParams(p, id))}
        emptyText="No timeline for this year yet. Terms appear here once they are set up."
      />
    </div>
  );
}
