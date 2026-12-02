import { prisma } from "~/lib/db.server";
import { getUserRoles } from "~/lib/roles";
import { isFeatureEnabled } from "~/lib/feature-flags.server";
import { DAY_MS, easternToday, utcDayMs } from "~/lib/lab-weeks.shared";
import {
  boardSprints,
  currentSprint,
  type BoardSprint,
  type SprintAnchorKind,
  type TermSprints,
} from "~/lib/board-sprints.shared";
import { loadMeetingDates } from "./sprint-boundaries.server";

export type BoardSprintContext = {
  projectId: string;
  kind: string;
  anchor: SprintAnchorKind;
  weekday: number | null;
  meetingId: string | null;
  terms: (TermSprints & { code: string })[];
  todayMs: number;
};

export async function isProductTrackingOn(userId: string, request?: Request): Promise<boolean> {
  const roles = await getUserRoles(userId, request);
  return isFeatureEnabled("product-tracking", userId, roles, request);
}

export async function loadBoardSprintContext(
  projectId: string,
  now: Date = new Date(),
): Promise<BoardSprintContext | null> {
  const [project, terms] = await Promise.all([
    prisma.project.findUnique({
      where: { id: projectId },
      select: {
        kind: true,
        sprintAnchor: true,
        sprintWeekday: true,
        sprintMeetingId: true,
        projectTerms: { select: { termId: true } },
      },
    }),
    prisma.term.findMany({
      orderBy: { sortKey: "asc" },
      select: { id: true, code: true, startDate: true, endDate: true },
    }),
  ]);
  if (!project) return null;

  const anchor = project.sprintAnchor as SprintAnchorKind;
  const spans = terms.map((t) => ({
    id: t.id,
    code: t.code,
    startMs: utcDayMs(t.startDate.getTime()),
    endMs: utcDayMs(t.endDate.getTime()),
  }));
  let meetingDates: number[] = [];
  if (anchor === "Meeting" && project.sprintMeetingId && spans.length > 0) {
    meetingDates = await loadMeetingDates(
      project.sprintMeetingId,
      Math.min(...spans.map((s) => s.startMs)),
      Math.max(...spans.map((s) => s.endMs)),
    );
  }
  const runsTerm = new Set(project.projectTerms.map((p) => p.termId));
  const everyTerm = project.kind === "CoreBoard";
  return {
    projectId,
    kind: project.kind,
    anchor,
    weekday: project.sprintWeekday,
    meetingId: project.sprintMeetingId,
    todayMs: easternToday(now),
    terms: spans.map((s) => ({
      ...s,
      runs: everyTerm || runsTerm.has(s.id),
      sprints: boardSprints(s, { anchor, weekday: project.sprintWeekday, meetingDates }),
    })),
  };
}

function allSprints(ctx: BoardSprintContext): BoardSprint[] {
  return ctx.terms
    .filter((t) => t.runs)
    .flatMap((t) => t.sprints)
    .sort((a, b) => a.startsOn - b.startsOn);
}

export function currentSprintStart(ctx: BoardSprintContext): number | null {
  if (ctx.anchor === "None") return null;
  return currentSprint(ctx.todayMs, ctx.terms)?.sprint.startsOn ?? null;
}

export function sprintAt(ctx: BoardSprintContext, startMs: number | null): BoardSprint | null {
  if (startMs === null) return null;
  return allSprints(ctx).find((s) => s.startsOn === startMs) ?? null;
}

export function snapToSprints(sprints: readonly BoardSprint[], dayMs: number): number | null {
  if (sprints.length === 0) return null;
  const ordered = [...sprints].sort((a, b) => a.startsOn - b.startsOn);
  const day = utcDayMs(dayMs);
  const hit = ordered.find((s) => day >= s.startsOn && day <= s.endsOn);
  if (hit) return hit.startsOn;
  const next = ordered.find((s) => s.startsOn > day);
  return (next ?? ordered[ordered.length - 1]!).startsOn;
}

export function snapToBoardSprint(ctx: BoardSprintContext, dayMs: number): number | null {
  if (ctx.anchor === "None") return null;
  return snapToSprints(allSprints(ctx), dayMs);
}

export function defaultDeadlineForSprint(ctx: BoardSprintContext, sprintStartMs: number | null): Date | null {
  if (sprintStartMs === null) return null;
  const sprint = allSprints(ctx).find((s) => s.startsOn === sprintStartMs);
  return sprint ? new Date(sprint.dueDefault) : null;
}

export type SprintInput = {
  status: string;
  explicitSprintStart?: Date | null;
  dueAt?: Date | null;
  startsAt?: Date | null;
};

export function resolveSprintStart(ctx: BoardSprintContext, input: SprintInput): number | null {
  if (ctx.anchor === "None") return null;
  if (input.explicitSprintStart) return snapToBoardSprint(ctx, input.explicitSprintStart.getTime());
  if (input.status === "Backlog") return null;
  const dated = input.dueAt ?? input.startsAt;
  if (dated) return snapToBoardSprint(ctx, dated.getTime());
  return currentSprintStart(ctx);
}

export type DeadlineFill = { dueAt: Date | null; dueAtDefault: boolean };

export function resolveDeadline(
  ctx: BoardSprintContext,
  input: { status: string; dueAt: Date | null; sprintStart: number | null; fill: boolean },
): DeadlineFill {
  if (input.dueAt) return { dueAt: input.dueAt, dueAtDefault: false };
  if (!input.fill || input.status === "Backlog") return { dueAt: null, dueAtDefault: false };
  const dueAt = defaultDeadlineForSprint(ctx, input.sprintStart);
  return { dueAt, dueAtDefault: dueAt !== null };
}

export function endOfLabWeek(todayMs: number): number {
  const dow = new Date(todayMs).getUTCDay();
  return todayMs + ((7 - dow) % 7) * DAY_MS;
}

export async function educationDefaultDeadline(offeringId: string | null, now: Date = new Date()): Promise<Date> {
  const today = easternToday(now);
  if (offeringId) {
    const next = await prisma.educationSession.findFirst({
      where: { offeringId, datetime: { gte: now } },
      orderBy: { datetime: "asc" },
      select: { datetime: true },
    });
    if (next) return new Date(Math.max(today, easternToday(next.datetime) - DAY_MS));
  }
  return new Date(endOfLabWeek(today));
}

export async function resolveTaskDeadline(
  ctx: BoardSprintContext,
  input: { status: string; dueAt: Date | null; sprintStart: number | null; fill: boolean; offeringId?: string | null },
  now: Date = new Date(),
): Promise<DeadlineFill> {
  if (ctx.kind !== "EducationBoard") return resolveDeadline(ctx, input);
  if (input.dueAt) return { dueAt: input.dueAt, dueAtDefault: false };
  if (!input.fill || input.status === "Backlog") return { dueAt: null, dueAtDefault: false };
  return { dueAt: await educationDefaultDeadline(input.offeringId ?? null, now), dueAtDefault: true };
}

export async function resnapProjectTasks(
  projectId: string,
  now: Date = new Date(),
): Promise<{ resnapped: number }> {
  const ctx = await loadBoardSprintContext(projectId, now);
  if (!ctx) return { resnapped: 0 };
  const open = await prisma.task.findMany({
    where: {
      projectId,
      archivedAt: null,
      status: { notIn: ["Done", "Cancelled"] },
      sprintStartsOn: { not: null },
    },
    select: { id: true, sprintStartsOn: true, dueAtDefault: true },
  });

  const moves = new Map<number | null, { ids: string[]; defaultIds: string[] }>();
  for (const t of open) {
    const from = t.sprintStartsOn!.getTime();
    const to = snapToBoardSprint(ctx, from);
    if (to === from) {
      if (!t.dueAtDefault) continue;
      const due = defaultDeadlineForSprint(ctx, to);
      if (!due) continue;
    }
    const entry = moves.get(to) ?? { ids: [], defaultIds: [] };
    entry.ids.push(t.id);
    if (t.dueAtDefault) entry.defaultIds.push(t.id);
    moves.set(to, entry);
  }

  const writes = [];
  for (const [to, { ids, defaultIds }] of moves) {
    writes.push(
      prisma.task.updateMany({
        where: { id: { in: ids } },
        data: { sprintStartsOn: to === null ? null : new Date(to) },
      }),
    );
    const due = defaultDeadlineForSprint(ctx, to);
    if (defaultIds.length > 0 && due) {
      writes.push(prisma.task.updateMany({ where: { id: { in: defaultIds } }, data: { dueAt: due } }));
    }
  }
  if (writes.length > 0) await prisma.$transaction(writes);
  return { resnapped: [...moves.values()].reduce((n, m) => n + m.ids.length, 0) };
}
