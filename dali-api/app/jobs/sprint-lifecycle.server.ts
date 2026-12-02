// Sprint lifecycle: a per-sprint wrap-up.
//
// Each board's sprints come from its own anchor (Monday, a weekday or a
// meeting). On the day after a sprint's last day this posts done / moved on /
// cancelled counts to the board's members and Slack channel.

import { prisma } from "~/lib/db.server";
import { slackConfigured } from "~/slack/lib/slack-client";
import { enqueueOutbound, drainNow } from "~/lib/outbound.server";
import { sprintClosedSlackKey } from "~/lib/outbound-keys.server";
import { notify } from "~/lib/notify.server";
import { currentProjectParticipantIds } from "~/projects/lib/project-members.server";
import { slackSendAllowed } from "~/slack/lib/send-gate";
import { resolveProjectTeam } from "~/projects/lib/project-team.server";
import { DAY_MS, easternToday } from "~/lib/lab-weeks.shared";
import { BOARD_GRID_SELECT, BOARD_KINDS, boardTermSprints, type BoardGridRow } from "~/jobs/board-sprint-grid.server";
import type { JobContext, JobResult } from "~/jobs/registry";

const PAGE = 100;
const TIME_BUDGET_MS = 3 * 60 * 1000;
const OPEN_STATUSES = ["Todo", "InProgress", "InReview"] as const;

type Band = { key: number; label: string; start: number; end: number };

type WrapUpBoard = BoardGridRow & { name: string; slackChannelId: string | null; kind?: string };

export async function sprintClosedYesterday(board: BoardGridRow, todayUtc: number): Promise<Band | null> {
  const yesterday = todayUtc - DAY_MS;
  for (const term of await boardTermSprints(board)) {
    const sprint = term.sprints.find((s) => s.endsOn === yesterday);
    if (sprint) return { key: sprint.startsOn, label: `Sprint ${sprint.number}`, start: sprint.startsOn, end: sprint.endsOn };
  }
  return null;
}

async function wrapUpCounts(projectId: string, band: Band) {
  const from = new Date(band.start);
  const to = new Date(band.end + DAY_MS);
  const carriedUntil = new Date(band.end + 2 * DAY_MS);
  const [done, moved, cancelled] = await Promise.all([
    prisma.task.count({ where: { projectId, status: "Done", completedAt: { gte: from, lt: to } } }),
    prisma.task.count({
      where: {
        projectId,
        archivedAt: null,
        status: { in: [...OPEN_STATUSES] },
        OR: [
          { sprintStartsOn: from },
          { sprintStartsOn: { gt: from }, carriedAt: { gte: to, lt: carriedUntil } },
        ],
      },
    }),
    prisma.taskStatusChange.count({ where: { projectId, toStatus: "Cancelled", changedAt: { gte: from, lt: to } } }),
  ]);
  return { done, moved, cancelled };
}

function wrapUpSummary({ done, moved, cancelled }: { done: number; moved: number; cancelled: number }): string {
  const total = done + moved;
  let summary = `${done} of ${total} task${total === 1 ? "" : "s"} done.`;
  if (moved > 0) summary += ` ${moved} moved to the next sprint.`;
  if (cancelled > 0) summary += ` ${cancelled} cancelled.`;
  return summary;
}

async function participantIds(board: WrapUpBoard): Promise<Set<string>> {
  if (board.kind === "CoreBoard") return (await resolveProjectTeam(board.id)).memberIds;
  return currentProjectParticipantIds(board.id);
}

export async function runSprintLifecycle({ now }: JobContext): Promise<JobResult> {
  const todayUtc = easternToday(now);
  const deadline = Date.now() + TIME_BUDGET_MS;

  let closed = 0;
  let failed = 0;
  const slackIds: Array<string | null> = [];
  let cursor: string | undefined;
  for (;;) {
    const boards = (await prisma.project.findMany({
      where: { status: "Active", kind: { in: [...BOARD_KINDS] }, sprintAnchor: { not: "None" } },
      orderBy: { id: "asc" },
      take: PAGE,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: { ...BOARD_GRID_SELECT, kind: true },
    })) as unknown as WrapUpBoard[];
    if (boards.length === 0) break;
    cursor = boards[boards.length - 1]!.id;

    for (const project of boards) {
      try {
        const band = await sprintClosedYesterday(project, todayUtc);
        if (!band) continue;

        const counts = await wrapUpCounts(project.id, band);
        if (counts.done + counts.moved + counts.cancelled === 0) continue;
        const summary = wrapUpSummary(counts);

        const memberIds = await participantIds(project);
        let fresh = false;
        if (memberIds.size > 0) {
          const res = await notify({
            eventType: "project.sprint_closed",
            message: {
              vars: { itemTitle: band.label, contextName: project.name, itemDetail: summary },
              link: `/projects/${project.id}?tab=board`,
              dedupKey: `sprint-closed:${project.id}:${band.key}`,
            },
            recipients: [...memberIds].map((userId) => ({ userId })),
          });
          fresh = res.inApp > 0;
        }

        if (memberIds.size > 0 && project.slackChannelId && slackConfigured() && slackSendAllowed()) {
          const { id } = await enqueueOutbound({
            channel: "slack_channel",
            target: project.slackChannelId,
            slackText: `:checkered_flag: *${band.label}* wrapped up. ${summary}`,
            dedupKey: sprintClosedSlackKey(project.id, band.key),
            eventType: "project.sprint_closed",
          });
          slackIds.push(id);
        }

        if (fresh) closed++;
      } catch (err) {
        failed++;
        console.error(`[jobs] project ${project.id}: sprint wrap-up failed`, err);
      }
    }
    if (boards.length < PAGE || Date.now() > deadline) break;
  }

  await drainNow(slackIds);

  return {
    items: closed,
    note: failed > 0 ? `${failed} wrap-up(s) failed — see logs` : undefined,
  };
}
