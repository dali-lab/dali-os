import { prisma } from "~/lib/db.server";
import { fullName } from "~/lib/display";
import { resolvePhotoUrl } from "~/lib/photo";
import { resolveGroupMembers } from "~/lib/groups.server";
import { getPageAccessBulk, PAGE_ACCESS_SELECT, type PageShape } from "~/lib/pageAccess.server";
import { formatFiledPath, notebookLocationPartsBulk } from "~/lib/note-path.server";
import { pageDocName } from "~/collab/roomName";
import { whoCanOpen } from "~/calendar/lib/notebook-listing.server";
import { displayPath } from "~/calendar/components/note-audience";
import type { NoteFace } from "~/calendar/components/NoteFaces";
import { notesAudienceSentence } from "~/calendar/lib/notes-audience";
import {
  buildStreamRows,
  firstLine,
  PAST_ROWS,
  PAST_ROWS_EARLIER,
  type NotesStream,
} from "~/calendar/lib/notes-stream";

const FACES = 6;

type NotebookShape = PageShape & { id: string; title: string; parentPageId: string | null };

const notebookSelect = { ...PAGE_ACCESS_SELECT, title: true, kind: true } as const;

export type MeetingNotesPlace = {
  count: number;
  notebookId: string;
  notebookTitle: string;
  folderPath: string;
  path: string;
};

async function locate(notebook: NotebookShape, viewerId: string, request?: Request) {
  const parts = (await notebookLocationPartsBulk([notebook], viewerId, request)).get(notebook.id) ?? [];
  return {
    folderPath: displayPath(formatFiledPath(parts)),
    path: displayPath(formatFiledPath([...parts, notebook.title])),
  };
}

export async function meetingNotesPlace(
  meetingId: string,
  viewerId: string,
  request?: Request,
): Promise<MeetingNotesPlace | null> {
  const [count, meeting, latest] = await Promise.all([
    prisma.page.count({ where: { meetingNoteId: meetingId, archivedAt: null } }),
    prisma.scheduledMeeting.findUnique({
      where: { id: meetingId },
      select: { notebook: { select: notebookSelect } },
    }),
    prisma.page.findFirst({
      where: { meetingNoteId: meetingId, archivedAt: null },
      orderBy: { meetingOccurrenceStart: "desc" },
      select: { parent: { select: notebookSelect } },
    }),
  ]);
  if (count === 0) return null;
  const series = meeting?.notebook && meeting.notebook.archivedAt === null ? meeting.notebook : null;
  const holder = latest?.parent && latest.parent.kind === "Notebook" ? latest.parent : null;
  const notebook = series ?? holder;
  if (!notebook) return null;
  const where = await locate(notebook, viewerId, request);
  return { count, notebookId: notebook.id, notebookTitle: notebook.title, ...where };
}

async function previewsFor(noteIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (noteIds.length === 0) return out;
  const names = new Map(noteIds.map((id) => [pageDocName(id), id]));
  const versions = await prisma.collabDocumentVersion.findMany({
    where: { name: { in: [...names.keys()] } },
    distinct: ["name"],
    orderBy: [{ name: "asc" }, { createdAt: "desc" }],
    select: { name: true, plainText: true },
  });
  for (const v of versions) {
    const line = firstLine(v.plainText);
    const id = names.get(v.name);
    if (line && id) out.set(id, line);
  }
  return out;
}

async function facesFor(ids: string[]): Promise<NoteFace[]> {
  const shown = ids.slice(0, FACES);
  const users = await prisma.user.findMany({
    where: { id: { in: shown } },
    select: { id: true, firstName: true, lastName: true, daliEmail: true, photoUrl: true },
  });
  const byId = new Map(users.map((u) => [u.id, u]));
  return Promise.all(
    shown.flatMap((id) => {
      const u = byId.get(id);
      return u
        ? [
            (async () => ({
              id,
              name: fullName(u) || u.daliEmail || id,
              photoUrl: await resolvePhotoUrl(u.photoUrl),
            }))(),
          ]
        : [];
    }),
  );
}

export async function loadNotesStream(input: {
  meetingId: string;
  viewerId: string;
  request?: Request;
  earlier?: boolean;
  now?: Date;
}): Promise<NotesStream | null> {
  const { meetingId, viewerId, request } = input;
  const now = input.now ?? new Date();
  const showingEarlier = input.earlier === true;
  const meeting = await prisma.scheduledMeeting.findUnique({
    where: { id: meetingId },
    select: {
      status: true,
      selectedAt: true,
      createdAt: true,
      durationMinutes: true,
      recurrenceRule: true,
      organizerId: true,
      participantUserIds: true,
      scopeType: true,
      scopeId: true,
      notebook: { select: notebookSelect },
      exceptions: {
        select: { originalStart: true, overrideStart: true, overrideDurationMin: true, cancelled: true },
      },
      notePages: {
        where: { archivedAt: null },
        select: {
          ...PAGE_ACCESS_SELECT,
          meetingOccurrenceStart: true,
          parent: { select: notebookSelect },
        },
      },
    },
  });
  if (!meeting) return null;

  const { rows, earlierCount } = buildStreamRows({
    meeting: { ...meeting, cancelled: meeting.status === "Cancelled" },
    exceptions: meeting.exceptions,
    notes: meeting.notePages,
    now,
    pastLimit: showingEarlier ? PAST_ROWS_EARLIER : PAST_ROWS,
  });

  const noteById = new Map(meeting.notePages.map((n) => [n.id, n]));
  const shownNotes = rows.flatMap((r) => (r.noteId ? [noteById.get(r.noteId)!] : []));
  const access = await getPageAccessBulk(viewerId, shownNotes, request);
  const previews = await previewsFor(shownNotes.filter((n) => access.get(n.id)?.canView).map((n) => n.id));
  const withPreviews = rows.map((r) => ({ ...r, preview: r.noteId ? (previews.get(r.noteId) ?? null) : null }));

  const latestHolder = [...meeting.notePages]
    .sort((a, b) => (b.meetingOccurrenceStart?.getTime() ?? 0) - (a.meetingOccurrenceStart?.getTime() ?? 0))
    .map((n) => n.parent)
    .find((p) => p?.kind === "Notebook");
  const series = meeting.notebook && meeting.notebook.archivedAt === null ? meeting.notebook : null;
  const notebook = series ?? latestHolder ?? null;
  if (!notebook) {
    return { notebook: null, audience: null, rows: withPreviews, earlierCount, showingEarlier };
  }

  const who = await whoCanOpen(notebook);
  const [where, groupMembers, shares, grants, project] = await Promise.all([
    locate(notebook, viewerId, request),
    meeting.scopeType === "Group" && meeting.scopeId ? resolveGroupMembers(meeting.scopeId) : [],
    prisma.pageShare.findMany({
      where: { pageId: notebook.id, principalType: "User" },
      select: { principalId: true },
    }),
    prisma.meetingShareGrant.findMany({
      where: { scheduledMeetingId: meetingId, pageId: notebook.id, principalType: "User" },
      select: { principalId: true },
    }),
    who === "project" && notebook.workspaceId
      ? prisma.project.findUnique({ where: { id: notebook.workspaceId }, select: { name: true } })
      : null,
  ]);
  const invited = [...new Set([meeting.organizerId, ...meeting.participantUserIds, ...groupMembers])];
  const everyone = [...new Set([...invited, ...shares.map((s) => s.principalId)])];
  const guests = new Set(grants.map((g) => g.principalId)).size;
  return {
    notebook: { id: notebook.id, title: notebook.title, path: where.path },
    audience: {
      sentence: notesAudienceSentence({
        who,
        projectName: project?.name ?? null,
        guests,
        people: everyone.length,
      }),
      people: who === "lab" ? [] : await facesFor(invited),
      total: invited.length,
      showFaces: who !== "lab",
    },
    rows: withPreviews,
    earlierCount,
    showingEarlier,
  };
}
