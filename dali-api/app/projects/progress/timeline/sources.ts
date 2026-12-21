import { termCodeLabel } from "~/lib/display";
import { DAY_MS, utcDayMs } from "~/lib/lab-weeks.shared";
import { termLabWeeks } from "~/projects/lib/timeline-days";
import type { TimelineEpic } from "~/projects/lib/timeline-types";
import type { TaskStatus } from "~/projects/lib/task-board";
import { formatDay } from "../sprints";
import type { DependencyIndex } from "~/projects/lib/blocked";
import { matchesDependencies, type DependencyFilter } from "../state";
import type { LabMilestone, ProgressRollup } from "../types";
import { checklistState, formatDueOn, type ChecklistState, type ProjectChecklistItem } from "~/core/lib/milestones";
import type { TimelineColumn } from "./layout";
import {
  WEEK_HINT,
  epicHintFor,
  ratio,
  sprintRangeLabel,
  statusLabel,
  storyHintFor,
  toneOf,
  weekCountsLine,
  type Audience,
  type Count,
  type HoverModel,
  type StoryHoverTask,
  type Tone,
} from "./hover";

export type TermInput = { code: string; startsAt: string; endsAt: string };

export type SprintLite = { number: number; startsOn: number; endsOn: number };

export function dayRange(startMs: number, endMs: number): string {
  return `${formatDay(startMs)} to ${formatDay(endMs)}`;
}

export function columnsForTerm(term: TermInput, todayMs: number): TimelineColumn[] {
  const today = utcDayMs(todayMs);
  return termLabWeeks(term).map((w) => ({
    key: `${term.code}:${w.week}`,
    startMs: w.startMs,
    endMs: w.endMs,
    weight: 1,
    label: `Wk ${w.week}`,
    compactLabel: String(w.week),
    caption: dayRange(w.startMs, w.endMs),
    termCode: term.code,
    week: w.week,
    current: today >= w.startMs && today <= w.endMs,
    muted: false,
  }));
}

export function columnsForAllTerms(
  terms: readonly TermInput[],
  todayMs: number,
  teamSizes: Record<string, number> = {},
): TimelineColumn[] {
  const today = utcDayMs(todayMs);
  return terms
    .map((t) => ({ t, startMs: utcDayMs(Date.parse(t.startsAt)), endMs: utcDayMs(Date.parse(t.endsAt)) }))
    .sort((a, b) => a.startMs - b.startMs)
    .map(({ t, startMs, endMs }) => {
      const size = teamSizes[t.code];
      return {
        key: t.code,
        startMs,
        endMs,
        weight: 1,
        label: termCodeLabel(t.code),
        compactLabel: t.code,
        caption: [size ? `Team of ${size}` : null, dayRange(startMs, endMs)].filter(Boolean).join(" · "),
        termCode: t.code,
        week: null,
        current: today >= startMs && today <= endMs,
        muted: endMs < today,
      };
    });
}

export function carryLabel(columns: readonly TimelineColumn[], startMs: number, endMs: number): string | null {
  const hit = columns.filter((c) => c.week === null && c.termCode && endMs >= c.startMs && startMs <= c.endMs);
  if (hit.length < 2) return null;
  return `${hit[0]!.termCode} into ${hit[hit.length - 1]!.termCode}`;
}

export function pickTerm(terms: readonly TermInput[], todayMs: number, requested: string | null): TermInput | null {
  if (terms.length === 0) return null;
  const sorted = [...terms].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
  const asked = requested ? sorted.find((t) => t.code === requested) : null;
  if (asked) return asked;
  const today = utcDayMs(todayMs);
  const live = sorted.find((t) => today >= utcDayMs(Date.parse(t.startsAt)) && today <= utcDayMs(Date.parse(t.endsAt)));
  if (live) return live;
  const upcoming = sorted.find((t) => utcDayMs(Date.parse(t.startsAt)) > today);
  return upcoming ?? sorted[sorted.length - 1]!;
}

type EpicSpanInput = {
  startsAt: string | null;
  endsAt: string | null;
  stories: readonly { startsAt: string | null; endsAt: string | null }[];
};

/**
 * The epics whose span touches the term. An epic without dates falls back to
 * the min/max of its stories; one with no dates anywhere stays visible, since
 * "unscheduled" belongs to every term until someone places it.
 */
export function epicsInTerm<E extends EpicSpanInput>(epics: readonly E[], term: TermInput | null): E[] {
  if (!term) return [...epics];
  const termStart = Date.parse(term.startsAt);
  const termEnd = Date.parse(term.endsAt);
  return epics.filter((e) => {
    const starts = [e.startsAt, ...e.stories.map((s) => s.startsAt)].filter((d): d is string => !!d).map(Date.parse);
    const ends = [e.endsAt, ...e.stories.map((s) => s.endsAt)].filter((d): d is string => !!d).map(Date.parse);
    if (starts.length === 0 && ends.length === 0) return true;
    const start = Math.min(...(starts.length ? starts : ends));
    const end = Math.max(...(ends.length ? ends : starts));
    return end >= termStart && start <= termEnd;
  });
}

export function isUnscheduled(row: Pick<TimelineRow, "startMs" | "endMs">): boolean {
  return row.startMs === null && row.endMs === null;
}

export function unscheduledLast<R extends Pick<TimelineRow, "startMs" | "endMs">>(rows: readonly R[]): R[] {
  return [...rows.filter((r) => !isUnscheduled(r)), ...rows.filter(isUnscheduled)];
}

export type TimelineMilestone = {
  id: string;
  title: string;
  due: string | null;
  more: number;
  columnKey: string;
  hover: HoverModel;
  state: ChecklistState;
  entries: { id: string; title: string; checklist: ProjectChecklistItem[] }[];
};

export function milestonesForColumns(
  columns: readonly TimelineColumn[],
  milestones: readonly LabMilestone[],
  termCodeById: Record<string, string>,
): TimelineMilestone[] {
  const byColumn = new Map<string, LabMilestone[]>();
  for (const m of milestones) {
    const code = termCodeById[m.termId];
    const col = columns.find((c) => c.week === m.week && c.termCode === code);
    if (!col) continue;
    byColumn.set(col.key, [...(byColumn.get(col.key) ?? []), m]);
  }
  return [...byColumn].map(([columnKey, [first, ...rest]]) => ({
    id: first!.id,
    title: first!.title,
    due: first!.dueOn ? formatDueOn(first!.dueOn) : null,
    more: rest.length,
    columnKey,
    state: checklistState([first!, ...rest].flatMap((m) => m.checklist ?? [])),
    entries: [first!, ...rest].map((m) => ({ id: m.id, title: m.title, checklist: m.checklist ?? [] })),
    hover: {
      kind: "milestone" as const,
      kicker: rest.length > 0 ? `${rest.length + 1} MILESTONES · WEEK ${first!.week}` : `MILESTONE · WEEK ${first!.week}`,
      title: first!.title,
      dates: dayRange(first!.startsOn, first!.endsOn),
      notes: first!.notes,
      due: first!.dueOn ? formatDueOn(first!.dueOn) : null,
      also: rest.map((m) => m.title),
    },
  }));
}

export type CountTask = {
  id: string;
  status: TaskStatus;
  epicId: string | null;
  storyId: string | null;
};

export type TaskCounts = {
  epics: Record<string, Count>;
  stories: Record<string, Count>;
  unstoried: Record<string, Count>;
};

export function countTasks(
  tasks: readonly CountTask[],
  epics: readonly { id: string; stories: readonly { id: string }[] }[],
): TaskCounts {
  const out: TaskCounts = { epics: {}, stories: {}, unstoried: {} };
  const storyEpic = new Map<string, string>();
  for (const e of epics) {
    out.epics[e.id] = { done: 0, total: 0 };
    out.unstoried[e.id] = { done: 0, total: 0 };
    for (const s of e.stories) {
      storyEpic.set(s.id, e.id);
      out.stories[s.id] = { done: 0, total: 0 };
    }
  }
  const bump = (c: Count, t: CountTask) => {
    c.total += 1;
    if (t.status === "Done") c.done += 1;
  };
  for (const t of tasks) {
    if (t.status === "Cancelled") continue;
    const viaStory = t.storyId ? storyEpic.get(t.storyId) : undefined;
    if (viaStory) {
      bump(out.stories[t.storyId!]!, t);
      bump(out.epics[viaStory]!, t);
    } else if (!t.storyId && t.epicId && out.epics[t.epicId]) {
      bump(out.epics[t.epicId]!, t);
      bump(out.unstoried[t.epicId]!, t);
    }
  }
  return out;
}

export type TimelineRow = {
  id: string;
  kind: "epic" | "story" | "offering";
  title: string;
  startMs: number | null;
  endMs: number | null;
  tone: Tone;
  statusLabel: string;
  done: number;
  total: number;
  muted: boolean;
  dependsOn?: string[];
  children: TimelineRow[];
  hover: HoverModel;
};

export type RowTask = {
  id: string;
  title: string;
  status: TaskStatus;
  storyId: string | null;
  epicId: string | null;
  owner: string | null;
  sprintStartsOn: number | null;
  carryCount: number;
};

export type EpicRowsInput = {
  epics: readonly TimelineEpic[];
  counts: TaskCounts;
  rollups: { stories: Record<string, ProgressRollup>; epics: Record<string, ProgressRollup> };
  sprints: readonly SprintLite[];
  priorities: Record<string, string | null>;
  tasks: readonly RowTask[];
  audience: Audience;
  canEdit: boolean;
  mutedBeforeMs: number | null;
};

const PRIORITY_LABELS: Record<string, string> = {
  Must: "Must have",
  Should: "Should have",
  Could: "Could have",
  Wont: "Won't have",
};

function firstName(name: string | null): string | null {
  return name ? (name.split(" ")[0] ?? null) : null;
}

function fromSprint(task: RowTask, sprints: readonly SprintLite[]): string | null {
  if (task.carryCount <= 0 || task.sprintStartsOn === null) return null;
  const current = sprints.find((s) => s.startsOn === task.sprintStartsOn);
  const n = current ? current.number - task.carryCount : 0;
  return n >= 1 ? `From sprint ${n}` : null;
}

export function buildEpicRows(input: EpicRowsInput): TimelineRow[] {
  const { counts, rollups, sprints, audience } = input;
  const team = audience === "team";
  const tasksByStory = new Map<string, RowTask[]>();
  for (const t of input.tasks) {
    if (!t.storyId) continue;
    const list = tasksByStory.get(t.storyId) ?? [];
    list.push(t);
    tasksByStory.set(t.storyId, list);
  }

  return input.epics
    .filter((e) => rollups.epics[e.id]?.effective !== "Cancelled")
    .map((e): TimelineRow => {
      const status = rollups.epics[e.id]?.effective ?? "Backlog";
      const epicStart = e.startsAt ? Date.parse(e.startsAt) : null;
      const epicEnd = e.endsAt ? Date.parse(e.endsAt) : null;
      const epicCount = counts.epics[e.id] ?? { done: 0, total: 0 };

      const children = e.stories.map((s): TimelineRow => {
        const sStatus = rollups.stories[s.id]?.effective ?? "Backlog";
        const sStart = s.startsAt ? Date.parse(s.startsAt) : null;
        const sEnd = s.endsAt ? Date.parse(s.endsAt) : null;
        const sCount = counts.stories[s.id] ?? { done: 0, total: 0 };
        const sprintsLabel = sprintRangeLabel(sStart, sEnd, sprints);
        const priority = input.priorities[s.id];
        const hoverTasks: StoryHoverTask[] = team
          ? (tasksByStory.get(s.id) ?? []).map((t) => ({
              title: t.title,
              tone: toneOf(t.status),
              owner: firstName(t.owner),
              carried: fromSprint(t, sprints),
            }))
          : [];
        return {
          id: s.id,
          kind: "story",
          title: s.title,
          startMs: sStart,
          endMs: sEnd,
          tone: toneOf(sStatus),
          statusLabel: statusLabel(sStatus),
          done: sCount.done,
          total: sCount.total,
          muted: false,
          ...(s.dependsOn ? { dependsOn: s.dependsOn } : {}),
          children: [],
          hover: {
            kind: "story",
            kicker: `USER STORY · ${e.title.toUpperCase()}`,
            title: s.title,
            line: s.description ?? null,
            status: { tone: toneOf(sStatus), label: statusLabel(sStatus) },
            meta: [statusLabel(sStatus), sprintsLabel, priority ? (PRIORITY_LABELS[priority] ?? priority) : null]
              .filter(Boolean)
              .join(" · "),
            tasks: hoverTasks,
            hint: storyHintFor(audience),
          },
        };
      });

      const unstoried = counts.unstoried[e.id];
      const sprintsLabel = sprintRangeLabel(epicStart, epicEnd, sprints);
      const summary = [sprintsLabel, `${epicCount.done} of ${epicCount.total} tasks done`].filter(Boolean).join(" · ");
      return {
        id: e.id,
        kind: "epic",
        title: e.title,
        startMs: epicStart,
        endMs: epicEnd,
        tone: toneOf(status),
        statusLabel: statusLabel(status),
        done: epicCount.done,
        total: epicCount.total,
        muted: input.mutedBeforeMs !== null && epicEnd !== null && epicEnd < input.mutedBeforeMs,
        ...(e.dependsOn ? { dependsOn: e.dependsOn } : {}),
        children,
        hover: {
          kind: "epic",
          kicker: "EPIC",
          title: e.title,
          status: { tone: toneOf(status), label: statusLabel(status) },
          summary,
          stories: children.map((c) => ({ title: c.title, progress: ratio({ done: c.done, total: c.total }), tone: c.tone })),
          unstoried: team && unstoried && unstoried.total > 0 ? `Not in a story ${ratio(unstoried)}` : null,
          hint: epicHintFor(audience, input.canEdit),
        },
      };
    });
}

export type WeekTask = {
  status: TaskStatus;
  sprintStartsOn: number | null;
  carriedAt: string | null;
};

export function weekHover(
  column: TimelineColumn,
  sprint: SprintLite | null,
  tasks: readonly WeekTask[],
  audience: Audience,
): HoverModel {
  const base = {
    kind: "week" as const,
    kicker: column.week === null ? "TERM" : `WEEK ${column.week}`,
    title: column.week === null ? column.label : `Week ${column.week}`,
    dates: dayRange(column.startMs, column.endMs),
  };
  if (audience === "partner" || !sprint) return { ...base, counts: null, hint: null };
  const inSprint = tasks.filter((t) => t.sprintStartsOn === sprint.startsOn);
  const movedOn = tasks.filter((t) => {
    if (!t.carriedAt) return false;
    const at = Date.parse(t.carriedAt);
    return at >= sprint.endsOn && at < sprint.endsOn + 2 * DAY_MS;
  });
  return {
    ...base,
    counts: weekCountsLine({
      done: inSprint.filter((t) => t.status === "Done").length,
      movedOn: movedOn.length,
      cancelled: inSprint.filter((t) => t.status === "Cancelled").length,
    }),
    hint: WEEK_HINT,
  };
}

export function sprintForColumn(column: TimelineColumn, sprints: readonly SprintLite[]): SprintLite | null {
  return sprints.find((s) => s.startsOn <= column.endMs && s.endsOn >= column.startMs) ?? null;
}

export function withChecks(milestones: readonly LabMilestone[], checks: Record<string, boolean>): LabMilestone[] {
  if (Object.keys(checks).length === 0) return [...milestones];
  return milestones.map((m) =>
    m.checklist
      ? { ...m, checklist: m.checklist.map((c) => (c.id in checks ? { ...c, done: checks[c.id]! } : c)) }
      : m,
  );
}

export function filterRowsByDependencies(
  rows: readonly TimelineRow[],
  filter: DependencyFilter | null,
  index: DependencyIndex,
): TimelineRow[] {
  if (!filter) return [...rows];
  return rows.flatMap((epic) => {
    const epicMatches = matchesDependencies(epic.id, filter, index);
    const children = epicMatches ? epic.children : epic.children.filter((c) => matchesDependencies(c.id, filter, index));
    return epicMatches || children.length > 0 ? [{ ...epic, children }] : [];
  });
}
