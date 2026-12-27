import { utcDayMs } from "~/lib/lab-weeks.shared";
import type { YearColumn } from "~/education/lib/taskboard/year-columns";
import { formatDay } from "../sprints";
import { offeringTypeLabel, openTaskCount, openTasksLabel, sessionCounts, ymdToMs } from "../offerings";
import type { EducationTimelineData, ProgressTask } from "../types";
import type { HoverModel } from "./hover";
import type { TimelineColumn } from "./layout";
import { dayRange } from "./sources";

export const NO_OFFERING_ROW = "no-offering";

export type OfferingDot = { dateMs: number; held: boolean; label: string };

export type OfferingRow = {
  id: string;
  title: string;
  subtitle: string;
  startMs: number | null;
  endMs: number | null;
  bar: boolean;
  draft: boolean;
  muted: boolean;
  openTasks: number;
  dots: OfferingDot[];
  hover: HoverModel;
};

type RowOffering = EducationTimelineData["offerings"][number];

export const OFFERING_HINT = "Clicking shows this offering's tasks on the board.";

function span(o: RowOffering): { startMs: number | null; endMs: number | null } {
  const first = o.sessions[0]?.date ?? null;
  const last = o.sessions[o.sessions.length - 1]?.date ?? null;
  const start = o.startsOn ?? first;
  const end = o.endsOn ?? last ?? start;
  return { startMs: start ? ymdToMs(start) : null, endMs: end ? ymdToMs(end) : null };
}

export function overlapsWindow(o: RowOffering, fromMs: number, toMs: number): boolean {
  const { startMs, endMs } = span(o);
  if (startMs !== null && endMs !== null && startMs <= toMs && endMs >= fromMs) return true;
  return o.sessions.some((s) => {
    const ms = ymdToMs(s.date);
    return ms >= fromMs && ms <= toMs;
  });
}

export function buildOfferingRows(input: {
  offerings: readonly RowOffering[];
  tasks: readonly Pick<ProgressTask, "status" | "offeringId">[];
  todayMs: number;
  window?: { fromMs: number; toMs: number };
}): OfferingRow[] {
  const today = utcDayMs(input.todayMs);
  const rows = input.offerings
    .filter((o) => !input.window || overlapsWindow(o, input.window.fromMs, input.window.toMs))
    .map((o): OfferingRow => {
      const { startMs, endMs } = span(o);
      const open = openTaskCount(input.tasks, o.id);
      const type = offeringTypeLabel(o.type);
      const dates = o.sessions.map((s) => s.date);
      const counts = sessionCounts(dates, today);
      const draft = o.status === "Draft";
      return {
        id: o.id,
        title: o.title,
        subtitle: `${type} · ${openTasksLabel(open)}`,
        startMs,
        endMs,
        bar: o.type !== "Workshop" && startMs !== null && endMs !== null,
        draft,
        muted: endMs !== null && endMs < today,
        openTasks: open,
        dots: o.sessions.map((s) => {
          const ms = ymdToMs(s.date);
          return {
            dateMs: ms,
            held: ms < today,
            label: `${s.title ?? `Session ${s.sequence}`} · ${formatDay(ms)}`,
          };
        }),
        hover: {
          kind: "offering",
          kicker: type.toUpperCase(),
          title: o.title,
          dates: startMs !== null && endMs !== null ? (startMs === endMs ? formatDay(startMs) : dayRange(startMs, endMs)) : null,
          sessions: dates.length === 0 ? "No sessions yet" : `${counts.held} held · ${counts.upcoming} upcoming`,
          openTasks: openTasksLabel(open),
          draft,
          hint: OFFERING_HINT,
        },
      };
    });

  const none = openTaskCount(input.tasks, null);
  rows.push({
    id: NO_OFFERING_ROW,
    title: "No offering",
    subtitle: openTasksLabel(none),
    startMs: null,
    endMs: null,
    bar: false,
    draft: false,
    muted: false,
    openTasks: none,
    dots: [],
    hover: {
      kind: "offering",
      kicker: "TASKS",
      title: "No offering",
      dates: null,
      sessions: "Not tied to a session",
      openTasks: openTasksLabel(none),
      draft: false,
      hint: null,
    },
  });
  return rows;
}

export function yearTimelineColumns(columns: readonly YearColumn[], todayMs: number): TimelineColumn[] {
  const today = utcDayMs(todayMs);
  return columns.map((c) => {
    const startMs = ymdToMs(c.startsOn);
    const endMs = ymdToMs(c.endsOn);
    return {
      key: c.key,
      startMs,
      endMs,
      weight: Math.max(1, Math.round((endMs - startMs) / 86_400_000) + 1),
      label: c.label,
      compactLabel: c.label,
      caption: dayRange(startMs, endMs),
      termCode: c.kind === "Term" ? c.label : null,
      week: null,
      current: today >= startMs && today <= endMs,
      muted: endMs < today,
    };
  });
}
