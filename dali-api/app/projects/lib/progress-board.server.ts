import { prisma } from "~/lib/db.server";
import { fullName } from "~/lib/display";
import { USER_NAME_PHOTO_SELECT } from "~/lib/prisma-shapes";
import { resolvePhotoUrl } from "~/lib/photo";
import { currentSprint } from "~/lib/board-sprints.shared";
import { listShowOnProjectsMilestones } from "~/core/lib/milestones.server";
import { boardPolicy } from "./board-policy";
import { loadBoardSprintContext } from "./task-sprint.server";
import { resolveProjectTeam } from "./project-team.server";
import { loadProjectRollups } from "./rollup-status.server";
import type { AttentionSettings } from "~/projects/lib/attention";
import { DAY_MS } from "~/lib/lab-weeks.shared";
import { selectBoardTerms } from "~/projects/progress/terms";
import type {
  BoardKind,
  LabMilestone,
  MeetingOption,
  ProgressBoardData,
  ProgressMember,
  ProgressRollup,
  ProgressTaskFields,
} from "~/projects/progress/types";

const TASK_FIELDS_LIMIT = 1000;
const AUTO_CLOSED_WINDOW_DAYS = 30;
const AUTO_CLOSED_LIMIT = 200;
const BOARD_KINDS: readonly BoardKind[] = ["Standard", "CoreBoard", "EducationBoard", "AlumniOutreach"];

function rollupRecord(map: Map<string, ProgressRollup>): Record<string, ProgressRollup> {
  return Object.fromEntries(map);
}

async function loadMeetingOptions(projectId: string, kind: string): Promise<MeetingOption[]> {
  const rows = await prisma.scheduledMeeting.findMany({
    where: {
      recurrenceRule: { not: null },
      status: { not: "Cancelled" },
      ...(kind === "CoreBoard" ? { isCoreMeeting: true } : { projectId }),
    },
    orderBy: { title: "asc" },
    take: 50,
    select: { id: true, title: true },
  });
  return rows;
}

async function loadMembers(
  teamIds: Set<string>,
  directory: readonly ProgressMember[],
): Promise<ProgressMember[]> {
  const known = new Map(directory.map((m) => [m.id, m]));
  const missing = [...teamIds].filter((id) => !known.has(id));
  const extra = missing.length
    ? await prisma.user.findMany({ where: { id: { in: missing } }, select: USER_NAME_PHOTO_SELECT })
    : [];
  const members = [
    ...[...teamIds].flatMap((id) => (known.has(id) ? [known.get(id)!] : [])),
    ...(await Promise.all(extra.map(async (u) => ({ id: u.id, name: fullName(u), photoUrl: await resolvePhotoUrl(u.photoUrl) })))),
  ];
  return members.sort((a, b) => a.name.localeCompare(b.name));
}

export async function loadProgressBoardData(args: {
  projectId: string;
  userId: string;
  request: Request;
  canEditSettings: boolean;
  memberDirectory: readonly ProgressMember[];
  attentionSettings?: AttentionSettings | null;
}): Promise<ProgressBoardData | null> {
  const { projectId, request } = args;
  const ctx = await loadBoardSprintContext(projectId);
  if (!ctx) return null;
  const boardKind: BoardKind = BOARD_KINDS.includes(ctx.kind as BoardKind) ? (ctx.kind as BoardKind) : "Standard";

  const terms = selectBoardTerms(
    ctx.terms.map((t) => ({
      id: t.id,
      code: t.code,
      startMs: t.startMs,
      endMs: t.endMs,
      runs: t.runs,
      sprints: t.sprints,
    })),
    ctx.todayMs,
    boardKind,
  );
  const current = currentSprint(ctx.todayMs, ctx.terms);
  const policy = boardPolicy(boardKind);
  const hasStories = policy.parent;
  const attention = boardKind === "Standard" ? (args.attentionSettings ?? null) : null;
  const showMilestones = policy.milestoneBanner;

  const [team, meetingOptions, milestoneRows, rollups, taskRows, projectRow, assignmentRows, epicRows, autoClosed] = await Promise.all([
    resolveProjectTeam(projectId, { request }),
    loadMeetingOptions(projectId, ctx.kind),
    showMilestones ? Promise.all(terms.map((t) => listShowOnProjectsMilestones(t.id, projectId))) : Promise.resolve([]),
    hasStories ? loadProjectRollups(projectId) : Promise.resolve(null),
    prisma.task.findMany({
      where: { projectId, archivedAt: null },
      orderBy: { createdAt: "asc" },
      take: TASK_FIELDS_LIMIT,
      select: {
        id: true,
        sprintStartsOn: true,
        carryCount: true,
        carriedAt: true,
        completedAt: true,
        dueAtDefault: true,
        offeringId: true,
        attentionAckAt: true,
      },
    }),
    prisma.project.findUnique({ where: { id: projectId }, select: { name: true } }),
    prisma.projectAssignment.findMany({ where: { projectId }, select: { termId: true, userId: true } }),
    attention
      ? prisma.epic.findMany({
          where: { projectId, archivedAt: null },
          orderBy: { position: "asc" },
          select: { id: true, title: true, startsAt: true, endsAt: true },
        })
      : Promise.resolve([]),
    attention
      ? prisma.task.findMany({
          where: {
            projectId,
            status: "Cancelled",
            autoClosedAt: { gte: new Date(ctx.todayMs - AUTO_CLOSED_WINDOW_DAYS * DAY_MS) },
          },
          orderBy: { autoClosedAt: "desc" },
          take: AUTO_CLOSED_LIMIT,
          select: { id: true, title: true },
        })
      : Promise.resolve([]),
  ]);

  const staffByTerm = new Map<string, Set<string>>();
  for (const a of assignmentRows) {
    if (!staffByTerm.has(a.termId)) staffByTerm.set(a.termId, new Set());
    staffByTerm.get(a.termId)!.add(a.userId);
  }
  const teamSizes: Record<string, number> = {};
  for (const t of terms) {
    const size = staffByTerm.get(t.id)?.size ?? 0;
    if (size > 0) teamSizes[t.code] = size;
  }

  const labMilestones: LabMilestone[] = milestoneRows.flatMap((rows, i) =>
    rows.map((m) => ({
      id: m.id,
      termId: terms[i]!.id,
      week: m.week,
      kind: m.kind,
      title: m.title,
      notes: m.notes,
      dueOn: m.dueOn ?? null,
      checklist: m.checklist,
      startsOn: m.startsOn.getTime(),
      endsOn: m.endsOn.getTime(),
    })),
  );

  const taskFields: Record<string, ProgressTaskFields> = {};
  for (const t of taskRows) {
    taskFields[t.id] = {
      sprintStartsOn: t.sprintStartsOn ? t.sprintStartsOn.getTime() : null,
      carryCount: t.carryCount,
      carriedAt: t.carriedAt ? t.carriedAt.toISOString() : null,
      completedAt: t.completedAt ? t.completedAt.toISOString() : null,
      dueAtDefault: t.dueAtDefault,
      outreach: null,
      offeringId: t.offeringId,
      attentionAckAt: t.attentionAckAt ? t.attentionAckAt.toISOString() : null,
    };
  }

  return {
    boardKind,
    projectId,
    projectName: projectRow?.name ?? "",
    teamSizes,
    anchor: ctx.anchor,
    weekday: ctx.weekday,
    meetingId: ctx.meetingId,
    todayMs: ctx.todayMs,
    terms,
    currentTermId: current?.termId ?? null,
    currentSprintStart: current?.sprint.startsOn ?? null,
    canEditSettings: args.canEditSettings,
    meetingOptions,
    labMilestones,
    members: await loadMembers(team.memberIds, args.memberDirectory),
    rollups: {
      stories: rollups ? rollupRecord(rollups.stories) : {},
      epics: rollups ? rollupRecord(rollups.epics) : {},
    },
    taskFields,
    attention: attention
      ? {
          settings: attention,
          nowMs: Date.now(),
          autoClosed,
          epics: epicRows.map((e) => ({
            id: e.id,
            title: e.title,
            startsAt: e.startsAt ? e.startsAt.toISOString() : null,
            endsAt: e.endsAt ? e.endsAt.toISOString() : null,
          })),
        }
      : null,
  };
}
