import { prisma } from "~/lib/db.server";
import { fullName } from "~/lib/display";
import { resolvePhotoUrl } from "~/lib/photo";
import { USER_NAME_PHOTO_SELECT, USER_NAME_SELECT } from "~/lib/prisma-shapes";
import { loadBoardTaskCards } from "~/projects/lib/board-task-cards.server";
import { getOrCreateKindBoard } from "~/projects/lib/kind-board.server";
import { loadProgressBoardData } from "~/projects/lib/progress-board.server";
import { resolveProjectTeam } from "~/projects/lib/project-team.server";
import type { TaskBoardOptions } from "~/projects/lib/task-board";
import type { OutreachBoardExtras, OutreachDecline, OutreachInitiative, OutreachRole } from "./outreach-model";

export function getAlumniOutreachProject(): Promise<{ id: string; name: string }> {
  return getOrCreateKindBoard({ name: "Alumni outreach", kind: "AlumniOutreach", sprintAnchor: "None" });
}

export async function loadOutreachExtras(projectId: string): Promise<OutreachBoardExtras> {
  const [epics, doneRows, declinedRows, events, meetings] = await Promise.all([
    prisma.epic.findMany({
      where: { projectId },
      orderBy: [{ position: "asc" }, { createdAt: "asc" }],
      select: {
        id: true,
        title: true,
        archivedAt: true,
        startsAt: true,
        endsAt: true,
        ownerId: true,
        owner: { select: USER_NAME_SELECT },
        communityEventId: true,
        scheduledMeetingId: true,
        communityEvent: { select: { title: true, startsAt: true, endsAt: true, placeName: true } },
        scheduledMeeting: { select: { title: true } },
        stories: {
          orderBy: [{ position: "asc" }, { createdAt: "asc" }],
          select: { id: true, epicId: true, title: true, slots: true, checklist: true, archivedAt: true },
        },
      },
    }),
    prisma.task.groupBy({ by: ["storyId"], where: { projectId, status: "Done", alumId: { not: null } }, _count: { _all: true } }),
    prisma.task.findMany({
      where: { projectId, status: "Cancelled", alumId: { not: null } },
      select: { alumId: true, storyId: true, epicId: true, story: { select: { title: true } }, epic: { select: { title: true } } },
    }),
    prisma.communityEvent.findMany({
      where: { cancelledAt: null, endsAt: { gte: new Date(Date.now() - 30 * 86_400_000) } },
      orderBy: { startsAt: "asc" },
      take: 100,
      select: { id: true, title: true, startsAt: true },
    }),
    prisma.scheduledMeeting.findMany({
      where: { status: { not: "Cancelled" }, recurrenceRule: { not: null } },
      orderBy: { title: "asc" },
      take: 100,
      select: { id: true, title: true },
    }),
  ]);

  const done = new Map(doneRows.map((r) => [r.storyId, r._count._all]));
  const initiatives: OutreachInitiative[] = epics.map((e) => {
    const startsAt = e.startsAt ?? e.communityEvent?.startsAt ?? null;
    const endsAt = e.endsAt ?? e.communityEvent?.endsAt ?? null;
    return {
      id: e.id,
      title: e.title,
      archived: e.archivedAt !== null,
      startsAt: startsAt?.toISOString() ?? null,
      endsAt: endsAt?.toISOString() ?? null,
      ownerId: e.ownerId,
      ownerName: e.owner ? fullName(e.owner) : null,
      communityEventId: e.communityEventId,
      scheduledMeetingId: e.scheduledMeetingId,
      linkLabel: e.communityEvent
        ? [e.communityEvent.title, e.communityEvent.placeName].filter(Boolean).join(" · ")
        : (e.scheduledMeeting?.title ?? null),
      roles: e.stories.map((s) => ({
        id: s.id,
        epicId: s.epicId,
        title: s.title,
        slots: s.slots,
        done: done.get(s.id) ?? 0,
        checklist: (s.checklist as OutreachRole["checklist"]) ?? null,
        archived: s.archivedAt !== null || e.archivedAt !== null,
      })),
    };
  });

  const declines: OutreachDecline[] = declinedRows.flatMap((r) =>
    r.alumId
      ? [
          {
            alumId: r.alumId,
            storyId: r.storyId,
            epicId: r.epicId,
            label: r.story ? `${r.story.title} · ${r.epic?.title ?? ""}`.replace(/ · $/, "") : (r.epic?.title ?? "before"),
          },
        ]
      : [],
  );

  return {
    initiatives,
    declines,
    eventOptions: events.map((e) => ({ id: e.id, title: e.title, startsAt: e.startsAt.toISOString() })),
    meetingOptions: meetings,
  };
}

export async function loadOutreachProgress(args: { userId: string; request: Request }) {
  const { userId, request } = args;
  const project = await getAlumniOutreachProject();
  const [team, extras, tasks, fieldRows] = await Promise.all([
    resolveProjectTeam(project.id, { request }),
    loadOutreachExtras(project.id),
    loadBoardTaskCards(project.id, userId, { alumId: { not: null } }),
    prisma.task.findMany({
      where: { projectId: project.id, archivedAt: null, alumId: { not: null } },
      select: { id: true, alumId: true, lastContactedAt: true },
    }),
  ]);
  const users = team.memberIds.size
    ? await prisma.user.findMany({ where: { id: { in: [...team.memberIds] } }, select: USER_NAME_PHOTO_SELECT })
    : [];
  const members = (
    await Promise.all(
      users.map(async (u) => ({ id: u.id, name: fullName(u), photoUrl: await resolvePhotoUrl(u.photoUrl), domainId: null })),
    )
  ).sort((a, b) => a.name.localeCompare(b.name));

  const options: TaskBoardOptions = {
    members,
    owners: members.map((m) => ({ id: m.id, name: m.name, image: m.photoUrl })),
    domains: [],
    repoUrls: [],
    termSpans: [],
    epics: extras.initiatives.map((i) => ({ id: i.id, title: i.title, termIds: [], archived: !!i.archived })),
    stories: extras.initiatives.flatMap((i) =>
      i.roles.map((r) => ({ id: r.id, title: r.title, epicId: i.id, archived: !!r.archived })),
    ),
    projectFiles: [],
    terms: [],
    currentTermId: null,
  };

  const data = await loadProgressBoardData({
    projectId: project.id,
    userId,
    request,
    canEditSettings: false,
    memberDirectory: members,
  });
  if (!data) return null;
  for (const row of fieldRows) {
    const fields = data.taskFields[row.id];
    if (fields) fields.outreach = { alumId: row.alumId, lastContactedAt: row.lastContactedAt?.toISOString() ?? null };
  }
  return { projectId: project.id, tasks, options, progress: data, extras, members };
}
