import { prisma } from "~/lib/db.server";
import { withEvents } from "~/lib/events/emit.server";
import { boardSprints, type SprintAnchorKind } from "~/lib/board-sprints.shared";
import { easternToday, labWeekOf, labWeeks, utcDayMs } from "~/lib/lab-weeks.shared";
import { loadMeetingDates } from "./sprint-boundaries.server";
import { loadProjectRollups } from "./rollup-status.server";
import { updateEpic } from "./epics.server";
import { updateStory } from "./stories.server";
import type { TaskStatus } from "./task-board";

const CLOSED: readonly TaskStatus[] = ["Done", "Cancelled"];

export type CarryoverEpic = {
  id: string;
  title: string;
  startsAt: string | null;
  endsAt: string;
  startWeek: number | null;
  endWeek: number | null;
  openStories: number;
  openTasks: number;
};

export type CarryoverList = {
  sourceTerm: string | null;
  targetTerm: string | null;
  epics: CarryoverEpic[];
};

export class CarryoverSelectionError extends Error {
  constructor() {
    super("Choose epics from the list to bring over.");
    this.name = "CarryoverSelectionError";
  }
}

type TermRow = { id: string; code: string; sortKey: number; startDate: Date; endDate: Date };

function currentTermOf(terms: readonly TermRow[], todayMs: number): TermRow | null {
  const inside = terms.filter((t) => todayMs >= utcDayMs(t.startDate.getTime()) && todayMs <= utcDayMs(t.endDate.getTime()));
  if (inside.length > 0) return inside[inside.length - 1]!;
  return terms.find((t) => utcDayMs(t.startDate.getTime()) > todayMs) ?? null;
}

function inTerm(day: Date, term: TermRow): boolean {
  const d = utcDayMs(day.getTime());
  return d >= utcDayMs(term.startDate.getTime()) && d <= utcDayMs(term.endDate.getTime());
}

function weekOf(day: Date | null, term: TermRow): number | null {
  if (!day) return null;
  return labWeekOf(utcDayMs(day.getTime()), { startMs: utcDayMs(term.startDate.getTime()), endMs: utcDayMs(term.endDate.getTime()) })?.week ?? null;
}

async function firstSprintStart(projectId: string, term: TermRow): Promise<number> {
  const span = { startMs: utcDayMs(term.startDate.getTime()), endMs: utcDayMs(term.endDate.getTime()) };
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { sprintAnchor: true, sprintWeekday: true, sprintMeetingId: true },
  });
  const anchor = (project?.sprintAnchor ?? "Monday") as SprintAnchorKind;
  const meetingDates =
    anchor === "Meeting" && project?.sprintMeetingId
      ? await loadMeetingDates(project.sprintMeetingId, span.startMs, span.endMs)
      : [];
  const sprints = boardSprints(span, { anchor, weekday: project?.sprintWeekday ?? null, meetingDates });
  if (sprints[0]) return sprints[0].startsOn;
  return labWeeks(span).find((w) => w.week >= 1)?.startMs ?? span.startMs;
}

type Plan = { source: TermRow | null; target: TermRow | null; epics: CarryoverEpic[] };

async function plan(projectId: string, now: Date): Promise<Plan> {
  const terms = await prisma.term.findMany({
    orderBy: { sortKey: "asc" },
    select: { id: true, code: true, sortKey: true, startDate: true, endDate: true },
  });
  const target = currentTermOf(terms, easternToday(now));
  if (!target) return { source: null, target: null, epics: [] };

  const dated = await prisma.epic.findMany({
    where: { projectId, archivedAt: null, endsAt: { not: null } },
    orderBy: { position: "asc" },
    select: { id: true, title: true, startsAt: true, endsAt: true },
  });
  const earlier = terms.filter((t) => t.sortKey < target.sortKey).reverse();
  const source = earlier.find((t) => dated.some((e) => inTerm(e.endsAt!, t))) ?? null;
  if (!source) return { source: null, target, epics: [] };

  const rollups = await loadProjectRollups(projectId);
  const candidates = dated.filter(
    (e) => inTerm(e.endsAt!, source) && !CLOSED.includes(rollups.epics.get(e.id)?.effective ?? "Backlog"),
  );
  if (candidates.length === 0) return { source, target, epics: [] };

  const ids = candidates.map((e) => e.id);
  const [stories, taskCounts] = await Promise.all([
    prisma.userStory.findMany({ where: { epicId: { in: ids }, archivedAt: null }, select: { id: true, epicId: true } }),
    prisma.task.groupBy({
      by: ["epicId"],
      where: { epicId: { in: ids }, archivedAt: null, status: { notIn: [...CLOSED] } },
      _count: { _all: true },
    }),
  ]);
  const openStories = new Map<string, number>();
  for (const s of stories) {
    if (CLOSED.includes(rollups.stories.get(s.id)?.effective ?? "Backlog")) continue;
    openStories.set(s.epicId, (openStories.get(s.epicId) ?? 0) + 1);
  }
  const openTasks = new Map(taskCounts.map((g) => [g.epicId, g._count._all]));

  return {
    source,
    target,
    epics: candidates.map((e) => ({
      id: e.id,
      title: e.title,
      startsAt: e.startsAt?.toISOString() ?? null,
      endsAt: e.endsAt!.toISOString(),
      startWeek: weekOf(e.startsAt, source),
      endWeek: weekOf(e.endsAt, source),
      openStories: openStories.get(e.id) ?? 0,
      openTasks: openTasks.get(e.id) ?? 0,
    })),
  };
}

export async function listCarryover(projectId: string, now: Date = new Date()): Promise<CarryoverList> {
  const { source, target, epics } = await plan(projectId, now);
  return { sourceTerm: source?.code ?? null, targetTerm: target?.code ?? null, epics };
}

function shift(d: Date | null, offsetMs: number): Date | null {
  return d ? new Date(d.getTime() + offsetMs) : null;
}

export async function applyCarryover(
  a: { projectId: string; epicIds: string[]; archiveRest: boolean; actorId: string; request?: Request },
  now: Date = new Date(),
): Promise<{ moved: number; archived: number }> {
  const { target, epics } = await plan(a.projectId, now);
  const listed = new Set(epics.map((e) => e.id));
  const chosen = new Set(a.epicIds);
  if ([...chosen].some((id) => !listed.has(id))) throw new CarryoverSelectionError();
  const rest = a.archiveRest ? epics.filter((e) => !chosen.has(e.id)).map((e) => e.id) : [];
  if (chosen.size === 0 && rest.length === 0) return { moved: 0, archived: 0 };

  const startMs = chosen.size > 0 && target ? await firstSprintStart(a.projectId, target) : 0;
  const moving = await prisma.epic.findMany({
    where: { id: { in: [...chosen] } },
    select: {
      id: true,
      startsAt: true,
      endsAt: true,
      stories: { select: { id: true, startsAt: true, endsAt: true } },
    },
  });
  const ctx = { projectId: a.projectId, actorId: a.actorId, request: a.request };

  await withEvents(async (tx) => {
    for (const epic of moving) {
      const base = epic.startsAt ?? epic.endsAt!;
      const offset = startMs - utcDayMs(base.getTime());
      await updateEpic(
        { ...ctx, epicId: epic.id, fields: { startsAt: shift(epic.startsAt, offset), endsAt: shift(epic.endsAt, offset) } },
        tx,
      );
      for (const story of epic.stories) {
        if (!story.startsAt && !story.endsAt) continue;
        await updateStory(
          {
            ...ctx,
            storyId: story.id,
            fields: {
              ...(story.startsAt ? { startsAt: shift(story.startsAt, offset) } : {}),
              ...(story.endsAt ? { endsAt: shift(story.endsAt, offset) } : {}),
            },
          },
          tx,
        );
      }
    }
    const archivedAt = new Date(now);
    for (const id of rest) {
      await updateEpic({ ...ctx, epicId: id, fields: { archivedAt } }, tx);
    }
  });
  return { moved: moving.length, archived: rest.length };
}
