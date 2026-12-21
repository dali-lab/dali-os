import { prisma } from "~/lib/db.server";
import { currentTerm } from "~/lib/roles";
import { utcDayMs } from "~/lib/lab-weeks.shared";
import { OFFERING_SELECT, toOfferingOption } from "./offering-options";
import { educationDefaultMs } from "~/projects/progress/deadline";
import { ymdToMs } from "~/projects/progress/offerings";
import type { OfferingOption } from "./task-board";
import {
  currentSprintStart,
  endOfLabWeek,
  loadBoardSprintContext,
  sprintAt,
  type BoardSprintContext,
} from "./task-sprint.server";

export type ComposerOffering = OfferingOption & { defaultDueAt: string };

export type ComposerBoardOptions = {
  kind: string;
  sprint: { number: number; startsOn: string } | null;
  defaultDueAt: string | null;
  stories: { id: string; title: string; epicTitle: string }[];
  offerings: ComposerOffering[];
};

const dayIso = (ms: number) => new Date(utcDayMs(ms)).toISOString();

function sprintDefaults(ctx: BoardSprintContext) {
  const sprint = sprintAt(ctx, currentSprintStart(ctx));
  return {
    sprint: sprint ? { number: sprint.number, startsOn: dayIso(sprint.startsOn) } : null,
    defaultDueAt: dayIso(sprint ? sprint.dueDefault : endOfLabWeek(ctx.todayMs)),
  };
}

async function loadOfferings(todayMs: number, request?: Request): Promise<ComposerOffering[]> {
  const term = await currentTerm(request);
  const rows = await prisma.educationOffering.findMany({
    where: { status: { not: "Archived" }, OR: [{ endsAt: null }, { endsAt: { gte: new Date() } }] },
    orderBy: [{ startsAt: "asc" }, { title: "asc" }],
    select: OFFERING_SELECT,
  });
  const window = term ? { startDate: term.startDate, endDate: term.endDate } : null;
  return rows.map((row) => {
    const offering = toOfferingOption(row, window);
    return { ...offering, defaultDueAt: dayIso(educationDefaultMs(offering.sessions.map(ymdToMs), todayMs)) };
  });
}

async function loadStories(projectId: string) {
  const rows = await prisma.userStory.findMany({
    where: { archivedAt: null, epic: { projectId, archivedAt: null } },
    orderBy: [{ epic: { position: "asc" } }, { position: "asc" }],
    select: { id: true, title: true, epic: { select: { title: true } } },
  });
  return rows.map((s) => ({ id: s.id, title: s.title, epicTitle: s.epic.title }));
}

export async function loadComposerBoardOptions(
  projectId: string,
  kind: string,
  request?: Request,
  now: Date = new Date(),
): Promise<ComposerBoardOptions> {
  const ctx = await loadBoardSprintContext(projectId, now);
  const empty = { kind, sprint: null, defaultDueAt: null, stories: [], offerings: [] };
  if (!ctx) return empty;
  if (kind === "EducationBoard") {
    const offerings = await loadOfferings(ctx.todayMs, request);
    return { ...empty, defaultDueAt: dayIso(endOfLabWeek(ctx.todayMs)), offerings };
  }
  const defaults = sprintDefaults(ctx);
  return { ...empty, ...defaults, stories: kind === "Standard" ? await loadStories(projectId) : [] };
}
