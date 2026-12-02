import { useMemo, useState } from "react";
import { Segmented } from "~/components/ui/Segmented";
import type { TimelineEpic } from "~/projects/components/EpicsTimeline";
import { formatDay } from "../sprints";
import { PlanTimeline } from "./PlanTimeline";
import {
  buildEpicRows,
  columnsForAllTerms,
  columnsForTerm,
  milestonesForColumns,
  pickTerm,
  sprintForColumn,
  weekHover,
  type TermInput,
} from "./sources";
import type { PartnerProgress, ThisWeekSummary } from "./this-week";
import type { TimelineZoom } from "./params";

export function ThisWeekCards({ summary }: { summary: ThisWeekSummary }) {
  const next = summary.nextMilestone;
  const cards = [
    { key: "finished", title: `Finished this week · ${summary.finished}` },
    { key: "progress", title: `Being worked on · ${summary.inProgress}` },
    {
      key: "next",
      title: `Coming up · ${next ? next.title : "Nothing scheduled"}`,
      caption: next ? `Week ${next.week}, ${formatDay(next.startsOn)}` : null,
    },
  ];
  return (
    <div className="grid gap-3 sm:grid-cols-3" data-this-week>
      {cards.map((c) => (
        <div key={c.key} data-card={c.key} className="rounded-os-card bg-os-card p-4">
          <p className="text-sm font-medium text-foreground">{c.title}</p>
          {"caption" in c && c.caption && <p className="mt-1 text-xs text-muted-foreground">{c.caption}</p>}
        </div>
      ))}
    </div>
  );
}

export function PartnerRoadmap({
  epics,
  terms,
  progress,
  onOpenEpic,
}: {
  epics: TimelineEpic[];
  terms: TermInput[];
  progress: PartnerProgress;
  onOpenEpic: (epicId: string) => void;
}) {
  const [zoom, setZoom] = useState<TimelineZoom>("term");
  const [termCode, setTermCode] = useState<string | null>(null);
  const term = pickTerm(terms, progress.todayMs, termCode);
  const columns = useMemo(
    () => (zoom === "all" ? columnsForAllTerms(terms, progress.todayMs) : term ? columnsForTerm(term, progress.todayMs) : []),
    [zoom, terms, term, progress.todayMs],
  );
  const rows = useMemo(
    () =>
      buildEpicRows({
        epics,
        counts: { ...progress.counts, unstoried: {} },
        rollups: progress.rollups,
        sprints: progress.sprints,
        priorities: {},
        tasks: [],
        audience: "partner",
        canEdit: false,
        mutedBeforeMs: zoom === "all" ? (columns.find((c) => c.current)?.startMs ?? null) : null,
      }),
    [epics, progress, zoom, columns],
  );
  const milestones = useMemo(
    () =>
      zoom === "term"
        ? milestonesForColumns(
            columns,
            progress.labMilestones,
            Object.fromEntries(progress.labMilestones.map((m) => [m.termId, progress.milestoneTermCode ?? ""])),
          )
        : [],
    [zoom, columns, progress.labMilestones, progress.milestoneTermCode],
  );
  const epicOfStory = useMemo(
    () => new Map(epics.flatMap((e) => e.stories.map((s) => [s.id, e.id] as const))),
    [epics],
  );

  return (
    <div className="flex flex-col gap-4">
      <ThisWeekCards summary={progress.thisWeek} />
      <div className="flex flex-wrap items-center gap-2">
        {terms.length > 1 && (
          <Segmented
            ariaLabel="Roadmap zoom"
            value={zoom}
            onChange={setZoom}
            options={[
              { value: "term", label: "Term" },
              { value: "all", label: "All terms" },
            ]}
          />
        )}
        {zoom === "term" && terms.length > 1 && (
          <Segmented
            ariaLabel="Roadmap term"
            value={term?.code ?? ""}
            onChange={setTermCode}
            options={terms.map((t) => ({ value: t.code, label: t.code }))}
          />
        )}
      </div>
      <PlanTimeline
        columns={columns}
        rows={rows}
        milestones={milestones}
        todayMs={progress.todayMs}
        audience="partner"
        selected={null}
        panelOpen={false}
        editable={false}
        columnHover={(c) => weekHover(c, sprintForColumn(c, progress.sprints), [], "partner")}
        onOpen={(kind, id) => onOpenEpic(kind === "epic" ? id : (epicOfStory.get(id) ?? id))}
        emptyText="Nothing on the roadmap yet. Work will appear here once the team plans it."
      />
    </div>
  );
}
