import { readDocAsBlocks } from "~/collab/read";
import { pageDocName } from "~/collab/roomName";
import { canViewMeeting } from "~/calendar/lib/meeting-access.server";
import { noteForOccurrence, resolveOccurrence } from "~/calendar/lib/meeting-occurrences";
import { blockOwnText } from "~/components/doc/schema/configs";
import { previewBlocks, previewDescription } from "~/drive/lib/note-preview";
import { notePreviewVersion } from "~/drive/lib/note-preview-image.server";
import { loadPublicNote } from "~/drive/lib/public-note.server";
import { prisma } from "~/lib/db.server";
import { fullName } from "~/lib/display";
import { PAGE_ACCESS_SELECT, getPageAccess, pageAudience } from "~/lib/pageAccess.server";
import { isCurrentMember, isLabMember } from "~/lib/roles";
import { boardTaskReadFilter, canReadBoardKind } from "~/projects/lib/board-access.server";
import { TASK_STATUS_LABELS } from "~/projects/lib/task-board";
import { channelName } from "~/slack/lib/slack-client";
import type { LinkCard, LinkDetails } from "./entity";
import type { LinkTarget } from "./link-target";

const MAX_LISTED = 10;
const CORE_CHANNEL = "core";

type Loaded = {
  card: LinkCard;
  /** Every lab member can open the item, so its card may be shown to a whole conversation. */
  labWide: boolean;
  /** Everyone on this project can open the item, so its card may be shown in the project's own channel. */
  projectWide?: string | null;
  /** A Core meeting or its notes, whose card may be shown in Core's channel. */
  coreMeeting?: boolean;
  canView: (userId: string) => Promise<boolean>;
  details: (userId: string) => Promise<LinkDetails>;
};

type Block = { type?: string; content?: unknown; children?: unknown[] };

const textOf = (block: Block) => blockOwnText(block as never).replace(/\s+/g, " ").trim();

function decisionsIn(blocks: readonly Block[]): string[] {
  const start = blocks.findIndex((b) => b.type === "heading" && /^decisions\W*$/i.test(textOf(b)));
  if (start < 0) return [];
  const rest = blocks.slice(start + 1);
  const end = rest.findIndex((b) => b.type === "heading");
  return (end < 0 ? rest : rest.slice(0, end)).map(textOf).filter(Boolean).slice(0, MAX_LISTED);
}

async function noteDetails(pageId: string): Promise<LinkDetails> {
  const blocks = await readDocAsBlocks(pageDocName(pageId));
  const tasks = await prisma.task.findMany({
    where: { archivedAt: null, sourceRecording: { documentName: pageDocName(pageId) }, ...boardTaskReadFilter(false) },
    select: { title: true },
    orderBy: { createdAt: "asc" },
    take: MAX_LISTED,
  });
  return {
    summary: previewDescription(blocks),
    decisions: decisionsIn(previewBlocks(blocks, Infinity)),
    tasks: tasks.map((t) => t.title),
  };
}

async function publicImageUrl(pageId: string, origin: string): Promise<string | null> {
  const note = await loadPublicNote(pageId);
  return note ? `${origin}/documents/${pageId}/preview.png?v=${notePreviewVersion(note.preview)}` : null;
}

async function loadDocument(id: string, origin: string): Promise<Loaded | null> {
  const page = await prisma.page.findUnique({
    where: { id },
    select: {
      ...PAGE_ACCESS_SELECT,
      title: true,
      kind: true,
      updatedAt: true,
      meetingOccurrenceStart: true,
      mentorNote: { select: { id: true } },
      createdBy: { select: { firstName: true, lastName: true } },
    },
  });
  if (!page || page.archivedAt || page.mentorNote || (page.kind !== "FreeForm" && page.kind !== "Notebook")) return null;
  const [project, audience, imageUrl] = await Promise.all([
    page.workspaceType === "Project" && page.workspaceId
      ? prisma.project.findUnique({ where: { id: page.workspaceId }, select: { name: true, kind: true } })
      : null,
    pageAudience(page),
    page.kind === "FreeForm" ? publicImageUrl(page.id, origin) : null,
  ]);
  return {
    card: {
      title: page.title.trim() || "Untitled",
      date: page.meetingOccurrenceStart
        ? { label: "Meeting", at: page.meetingOccurrenceStart }
        : { label: "Updated", at: page.updatedAt },
      project: project?.name,
      imageUrl,
    },
    labWide: audience === "lab" && (!project || project.kind === "Standard"),
    coreMeeting: audience === "core" && page.meetingOccurrenceStart !== null,
    canView: async (userId) => (await getPageAccess(userId, page)).canView,
    details: async () => ({
      facts: [{ label: "Created by", value: fullName(page.createdBy) }],
      ...(page.kind === "FreeForm" ? await noteDetails(page.id) : {}),
    }),
  };
}

async function loadMeeting(id: string, occurrenceAt: Date | null): Promise<Loaded | null> {
  const meeting = await prisma.scheduledMeeting.findUnique({
    where: { id },
    select: {
      id: true,
      title: true,
      organizerId: true,
      projectId: true,
      project: { select: { name: true } },
      organizer: { select: { firstName: true, lastName: true } },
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
      notePages: { where: { archivedAt: null }, select: { id: true, meetingOccurrenceStart: true } },
    },
  });
  if (!meeting || meeting.status === "Cancelled") return null;
  const occurrence = resolveOccurrence(
    meeting,
    meeting.exceptions,
    occurrenceAt ?? (meeting.recurrenceRule ? new Date() : null),
  );
  const labWide = meeting.scopeType === "None" && !meeting.isCoreMeeting;
  return {
    card: {
      title: meeting.title,
      date: meeting.selectedAt ? { label: "When", at: occurrence.start } : null,
      project: meeting.project?.name,
    },
    labWide,
    projectWide: meeting.projectId,
    coreMeeting: meeting.isCoreMeeting,
    canView: async (userId) =>
      (meeting.scopeType === "None" && (await isCurrentMember(userId))) || canViewMeeting(userId, meeting),
    details: async (userId) => {
      const note = noteForOccurrence(meeting.notePages, occurrence.originalStart);
      const readable = note ? (await getPageAccess(userId, note.id)).canView : false;
      return {
        facts: [
          { label: "Organizer", value: fullName(meeting.organizer) },
          { label: "Location", value: meeting.location },
        ],
        ...(note && readable ? await noteDetails(note.id) : {}),
      };
    },
  };
}

async function loadProject(id: string): Promise<Loaded | null> {
  const project = await prisma.project.findUnique({
    where: { id },
    select: { name: true, kind: true, status: true, description: true },
  });
  if (!project) return null;
  return {
    card: { title: project.name },
    labWide: project.kind === "Standard",
    canView: async (userId) => (await isLabMember(userId)) && canReadBoardKind(userId, project.kind),
    details: async () => ({ summary: project.description, facts: [{ label: "Status", value: project.status }] }),
  };
}

async function loadTask(id: string): Promise<Loaded | null> {
  const task = await prisma.task.findUnique({
    where: { id },
    select: {
      title: true,
      description: true,
      status: true,
      dueAt: true,
      archivedAt: true,
      project: { select: { name: true, kind: true } },
      assignees: { select: { user: { select: { firstName: true, lastName: true } } } },
    },
  });
  if (!task || task.archivedAt) return null;
  return {
    card: {
      title: task.title,
      date: task.dueAt ? { label: "Due", at: task.dueAt } : null,
      project: task.project.name,
    },
    labWide: task.project.kind === "Standard",
    canView: async (userId) => (await isLabMember(userId)) && canReadBoardKind(userId, task.project.kind),
    details: async () => ({
      summary: task.description,
      facts: [
        { label: "Status", value: TASK_STATUS_LABELS[task.status] },
        { label: "Assigned to", value: task.assignees.map((a) => fullName(a.user)).join(", ") },
      ],
    }),
  };
}

function load(target: LinkTarget, origin: string): Promise<Loaded | null> {
  switch (target.kind) {
    case "document":
      return loadDocument(target.id, origin);
    case "meeting":
      return loadMeeting(target.id, target.occurrence);
    case "project":
      return loadProject(target.id);
    case "task":
      return loadTask(target.id);
  }
}

async function isProjectChannel(projectId: string, channel: string): Promise<boolean> {
  const project = await prisma.project.findFirst({
    where: { id: projectId, slackChannelId: channel, kind: "Standard" },
    select: { id: true },
  });
  return project !== null;
}

/** The card for a whole conversation, or null unless the person posting and everyone it's meant for can open the item: the lab, a project's team in that project's channel, or Core in Core's. */
export async function loadLinkCard(
  target: LinkTarget,
  posterId: string,
  channel: string,
  origin: string,
): Promise<LinkCard | null> {
  const item = await load(target, origin);
  if (!item) return null;
  const allowedHere =
    item.labWide ||
    (item.projectWide && (await isProjectChannel(item.projectWide, channel))) ||
    (item.coreMeeting && (await channelName(channel)) === CORE_CHANNEL);
  return allowedHere && (await item.canView(posterId)) ? item.card : null;
}

/** The side panel for one person, or null when they can't open the item or it's gone. */
export async function loadLinkDetails(
  target: LinkTarget,
  viewerId: string,
  origin: string,
): Promise<{ card: LinkCard; details: LinkDetails } | null> {
  const item = await load(target, origin);
  if (!item || !(await item.canView(viewerId))) return null;
  return { card: item.card, details: await item.details(viewerId) };
}
