import { canViewMeeting } from "~/calendar/lib/meeting-access.server";
import { noteForOccurrence, resolveOccurrence } from "~/calendar/lib/meeting-occurrences";
import { noteTabLabel, openingTab, standaloneNoteTitle } from "~/components/notebooks/note-trail";
import { createNoteImageUrl } from "~/drive/lib/note-image-link.server";
import { NOTE_PREVIEW_SELECT } from "~/drive/lib/public-note.server";
import type { PageKind } from "~/generated/prisma/client";
import { prisma } from "~/lib/db.server";
import { canViewFile } from "~/lib/fileAccess.server";
import { getPageAccess, PAGE_ACCESS_SELECT, pageAudience } from "~/lib/pageAccess.server";
import { isCurrentMember, isLabMember } from "~/lib/roles";
import { canReadBoardKind } from "~/projects/lib/board-access.server";
import { TASK_STATUS_LABELS } from "~/projects/lib/task-board";
import { dueChipLabel } from "~/projects/progress/deadline";
import type { LinkCard } from "./card-blocks";
import { linkTargetPath, type LinkTarget } from "./link-target";

const MAX_NAMES = 3;

type Place = { posterId: string; origin: string; inCoreChannel: boolean };

const PAGE_KINDS: Partial<Record<PageKind, LinkCard["kind"]>> = {
  FreeForm: "Document",
  Notebook: "Notebook",
  Whiteboard: "Whiteboard",
  Slides: "Slides",
};

const hasUrl = (text: string) => /https?:\/\/|www\./i.test(text);

/** The first line of a description that isn't a link, so a video call's address never reaches the channel. */
const firstLine = (text: string | null) =>
  text?.split("\n").map((line) => line.trim().replace(/^#{1,6}\s+/, "")).find((line) => line && !hasUrl(line)) ?? null;

function nameList(names: string[], total: number): string | null {
  const shown = names.slice(0, MAX_NAMES);
  if (shown.length === 0) return null;
  const others = total - shown.length;
  if (others > 0) return `${shown.join(", ")} and ${others} ${others === 1 ? "other" : "others"}`;
  return shown.join(", ");
}

async function latestNoteIn(notebookId: string) {
  const tabs = await prisma.page.findMany({
    where: { parentPageId: notebookId, archivedAt: null },
    orderBy: { meetingOccurrenceStart: "desc" },
    select: { ...PAGE_ACCESS_SELECT, title: true, meetingOccurrenceStart: true },
  });
  const latest = openingTab(tabs);
  return latest && (await pageAudience(latest)) ? latest : null;
}

async function documentCard(id: string, { posterId, origin, inCoreChannel }: Place): Promise<LinkCard | null> {
  const page = await prisma.page.findUnique({
    where: { id },
    select: {
      ...NOTE_PREVIEW_SELECT,
      kind: true,
      mentorNote: { select: { id: true } },
      parent: { select: { kind: true, title: true } },
    },
  });
  const shown = page && PAGE_KINDS[page.kind];
  if (!shown || page.mentorNote) return null;
  const audience = await pageAudience(page);
  if (!audience) return null;
  const latest = page.kind === "Notebook" ? await latestNoteIn(page.id) : null;
  const meetingAt = page.meetingOccurrenceStart;
  if (audience === "core" && !(meetingAt ?? latest?.meetingOccurrenceStart)) return null;
  const project =
    page.workspaceType === "Project" && page.workspaceId
      ? await prisma.project.findUnique({ where: { id: page.workspaceId }, select: { name: true, kind: true } })
      : null;
  if (project && project.kind !== "Standard") return null;
  if (!(await getPageAccess(posterId, page)).canView) return null;

  const notebook = page.parent?.kind === "Notebook" ? page.parent.title.trim() : "";
  const title = standaloneNoteTitle(page);
  if (page.kind === "Notebook") {
    return { kind: "Notebook", title, lines: [[project?.name], [latest && `Latest note: ${noteTabLabel(latest) || "Untitled"}`]] };
  }
  return {
    kind: shown === "Document" && meetingAt ? "Meeting notes" : shown,
    title,
    lines: [[meetingAt && { at: meetingAt, dayOnly: true }, notebook === title ? null : notebook || null, project?.name]],
    imageUrl:
      shown === "Document" && (audience === "lab" || inCoreChannel) ? await createNoteImageUrl(page, audience, origin) : null,
  };
}

async function fileCard(id: string, { posterId }: Place): Promise<LinkCard | null> {
  const file = await prisma.projectFile.findUnique({
    where: { id },
    select: {
      id: true,
      title: true,
      projectId: true,
      project: { select: { name: true, kind: true } },
      workspaceType: true,
      workspaceId: true,
      folderPageId: true,
      linkAccess: true,
      linkPermission: true,
      archivedAt: true,
    },
  });
  if (!file || file.archivedAt) return null;
  if (file.project ? file.project.kind !== "Standard" : file.workspaceType !== "Lab") return null;
  if (file.folderPageId) {
    const folder = await prisma.page.findUnique({ where: { id: file.folderPageId }, select: PAGE_ACCESS_SELECT });
    if (!folder || (await pageAudience(folder)) !== "lab") return null;
  }
  if (!(await canViewFile(posterId, file))) return null;
  return { kind: "File", title: file.title, lines: [[file.project?.name]] };
}

async function meetingCard(
  target: Extract<LinkTarget, { kind: "meeting" }>,
  { posterId, origin }: Place,
): Promise<LinkCard | null> {
  const meeting = await prisma.scheduledMeeting.findUnique({
    where: { id: target.id },
    select: {
      id: true,
      title: true,
      description: true,
      organizerId: true,
      projectId: true,
      project: { select: { name: true } },
      rooms: { select: { name: true }, orderBy: { name: "asc" } },
      selectedAt: true,
      createdAt: true,
      durationMinutes: true,
      recurrenceRule: true,
      externalEventId: true,
      participantUserIds: true,
      location: true,
      status: true,
      scopeType: true,
      isCoreMeeting: true,
      exceptions: {
        select: { originalStart: true, overrideStart: true, overrideDurationMin: true, cancelled: true },
      },
      notePages: {
        where: { archivedAt: null },
        select: { ...PAGE_ACCESS_SELECT, meetingOccurrenceStart: true },
      },
    },
  });
  if (!meeting || meeting.status === "Cancelled") return null;
  const labWide = meeting.scopeType === "None";
  if (!labWide && !meeting.projectId && !meeting.isCoreMeeting) return null;
  if (!(labWide && (await isCurrentMember(posterId))) && !(await canViewMeeting(posterId, meeting))) return null;

  const occurrence = resolveOccurrence(
    meeting,
    meeting.exceptions,
    target.occurrence ?? (meeting.recurrenceRule ? new Date() : null),
  );
  const location = meeting.location && !hasUrl(meeting.location) ? meeting.location : null;
  const card: LinkCard = {
    kind: "Meeting",
    title: meeting.title,
    lines: [
      [
        meeting.selectedAt && { at: occurrence.start, end: occurrence.end },
        meeting.rooms.map((room) => room.name).join(", ") || location,
      ],
    ],
  };
  if (meeting.isCoreMeeting) return card;

  const invited = [...new Set(meeting.participantUserIds)];
  const people = await prisma.user.findMany({
    where: { id: { in: invited.slice(0, MAX_NAMES) } },
    select: { firstName: true },
    orderBy: { firstName: "asc" },
  });
  const note = noteForOccurrence(meeting.notePages, occurrence.originalStart);
  const openNote = note && (await pageAudience(note)) === "lab" ? note : null;
  return {
    ...card,
    lines: [
      ...card.lines,
      [meeting.project?.name, nameList(people.map((p) => p.firstName), invited.length)],
      [firstLine(meeting.description)],
    ],
    link: openNote && { text: "Open notes", url: `${origin}${linkTargetPath({ kind: "document", id: openNote.id })}` },
  };
}

const canReadBoard = async (userId: string, kind: Parameters<typeof canReadBoardKind>[1]) =>
  kind === "Standard" && (await isLabMember(userId)) && (await canReadBoardKind(userId, kind));

async function projectCard(id: string, { posterId }: Place): Promise<LinkCard | null> {
  const project = await prisma.project.findUnique({
    where: { id },
    select: { name: true, kind: true, summary: true, description: true },
  });
  if (!project || !(await canReadBoard(posterId, project.kind))) return null;
  return { kind: "Project", title: project.name, lines: [[firstLine(project.summary) ?? firstLine(project.description)]] };
}

async function taskCard(id: string, { posterId }: Place): Promise<LinkCard | null> {
  const task = await prisma.task.findUnique({
    where: { id },
    select: {
      title: true,
      status: true,
      dueAt: true,
      archivedAt: true,
      project: { select: { name: true, kind: true } },
      assignees: { select: { user: { select: { firstName: true } } }, orderBy: { user: { firstName: "asc" } } },
    },
  });
  if (!task || task.archivedAt || !(await canReadBoard(posterId, task.project.kind))) return null;
  const names = task.assignees.map((a) => a.user.firstName);
  return {
    kind: "Task",
    title: task.title,
    lines: [
      [
        TASK_STATUS_LABELS[task.status],
        task.dueAt && dueChipLabel(task.dueAt.toISOString()),
        nameList(names, names.length),
      ],
      [task.project.name],
    ],
  };
}

/** What a whole conversation may see, or null when the item is private or the person posting can't open it. */
export async function loadLinkCard(target: LinkTarget, place: Place): Promise<LinkCard | null> {
  switch (target.kind) {
    case "document":
    case "whiteboard":
    case "slides":
      return documentCard(target.id, place);
    case "file":
      return fileCard(target.id, place);
    case "meeting":
      return meetingCard(target, place);
    case "project":
      return projectCard(target.id, place);
    case "task":
      return taskCard(target.id, place);
  }
}
