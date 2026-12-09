import { prisma } from "~/lib/db.server";
import {
  recordNoteAttached,
  recordNoteDetached,
  recordSeriesNotebookSet,
} from "~/calendar/lib/meeting-events.server";
import type { WorkspaceType } from "~/generated/prisma/client";
import { isCore, isLabMemberOrAlum, isProjectMember } from "~/lib/roles";
import {
  getPageAccess,
  getPageAccessBulk,
  PAGE_ACCESS_SELECT,
} from "~/lib/pageAccess.server";
import {
  collectSubtree,
  createLabPage,
  createNotebookTab,
  createProjectPage,
  MAX_PAGE_DEPTH,
  moveIntoNotebook,
  pageDepth,
  trashNotebookIfAbandoned,
} from "~/lib/pages.server";
import { trashPage } from "~/drive/lib/page-trash.server";
import { updatePage } from "~/drive/lib/page-update.server";
import { emit, memberActor, withEvents } from "~/lib/events/emit.server";
import { seedPageFromTemplate } from "~/calendar/lib/meeting-artifacts.server";
import { resolveMeetingOccurrence } from "~/calendar/lib/meeting-roster.server";
import { formatDateShort } from "~/lib/display";
import {
  addToNotebook,
  canManageNotebook,
  loadEditableNotebook,
  loadManageableNotebook,
  loadShareableNotebook,
  NotebookError,
  notebookRowSelect,
} from "~/drive/lib/notebook-access.server";
export {
  addToNotebook,
  canManageNotebook,
  loadEditableNotebook,
  loadManageableNotebook,
  loadShareableNotebook,
  NotebookError,
  notebookErrorResponse,
} from "~/drive/lib/notebook-access.server";
import { removeMeetingShares, syncMeetingShares } from "~/calendar/lib/meeting-shares.server";

// A notebook is a Page of kind Notebook with no body; its tabs are its child
// pages. Renaming one is the ordinary page rename (POST /api/documents/:id), so
// there is no renameNotebook here.

async function assertCanEditFolder(folderId: string | null, actorId: string) {
  if (!folderId) return;
  const access = await getPageAccess(actorId, folderId);
  if (!access.canEdit) throw new NotebookError("You can't put things in that folder", 403);
}

async function assertViewableTemplate(templatePageId: string, actorId: string) {
  const template = await prisma.page.findUnique({
    where: { id: templatePageId },
    select: { ...PAGE_ACCESS_SELECT, isTemplate: true },
  });
  if (!template || template.archivedAt !== null || !template.isTemplate) {
    throw new NotebookError("Template not found", 404);
  }
  const access = await getPageAccess(actorId, template);
  if (!access.canView) throw new NotebookError("Template not found", 404);
}

async function assertOrganizerOrCore(organizerId: string, actorId: string, what: string) {
  if (organizerId === actorId) return;
  if (!(await isCore(actorId))) {
    throw new NotebookError(`Only the organizer or Core can ${what}`, 403);
  }
}

async function nextPosition(workspaceType: WorkspaceType, workspaceId: string | null, parentPageId: string | null) {
  const last = await prisma.page.findFirst({
    where: { workspaceType, workspaceId, parentPageId, archivedAt: null },
    orderBy: { position: "desc" },
    select: { position: true },
  });
  return last ? last.position + 1 : 0;
}

/** Archive data for a notebook that is leaving use. A legacy auto-grouping key
 *  is freed so the next note for it starts a fresh notebook. */
function retireData(notebook: { id: string; notebookKey: string | null }) {
  return {
    archivedAt: new Date(),
    ...(notebook.notebookKey ? { notebookKey: `${notebook.notebookKey}#${notebook.id}` } : {}),
  };
}

export async function createNotebook(input: {
  title: string;
  workspaceType: "Lab" | "Core" | "Project";
  workspaceId: string | null;
  parentPageId: string | null;
  templatePageId: string | null;
  actorId: string;
  /** General only: open to the people it is shared with instead of the folder's readers. */
  restricted?: boolean;
}): Promise<{ id: string }> {
  const title = input.title.trim();
  if (!title) throw new NotebookError("A notebook needs a name", 400);

  if (input.workspaceType === "Project") {
    if (!input.workspaceId) throw new NotebookError("A project notebook needs a project", 400);
    const [core, member, project] = await Promise.all([
      isCore(input.actorId),
      isProjectMember(input.actorId, input.workspaceId),
      prisma.project.findUnique({ where: { id: input.workspaceId }, select: { id: true } }),
    ]);
    if (!core && !member) throw new NotebookError("You can't add to that project", 403);
    if (!project) throw new NotebookError("Project not found", 404);
  } else if (input.workspaceType === "Core") {
    if (!(await isCore(input.actorId))) throw new NotebookError("Only Core can add notebooks to Core", 403);
  } else if (!(await isLabMemberOrAlum(input.actorId))) {
    throw new NotebookError("Only lab members can add notebooks", 403);
  }

  const workspaceId = input.workspaceType === "Project" ? input.workspaceId : null;
  if (input.parentPageId) {
    const parent = await prisma.page.findUnique({
      where: { id: input.parentPageId },
      select: { workspaceType: true, workspaceId: true, kind: true, archivedAt: true },
    });
    if (
      !parent ||
      parent.archivedAt !== null ||
      parent.workspaceType !== input.workspaceType ||
      parent.workspaceId !== workspaceId
    ) {
      throw new NotebookError("Parent folder not found", 404);
    }
    if (parent.kind !== "Folder") throw new NotebookError("Notebooks can only nest inside a folder", 400);
    // The notebook and its tabs each take a level.
    const depth = await pageDepth(input.parentPageId);
    if (depth < 0 || depth + 2 > MAX_PAGE_DEPTH) throw new NotebookError("Folder is too deeply nested", 400);
    await assertCanEditFolder(input.parentPageId, input.actorId);
  }

  if (input.templatePageId) await assertViewableTemplate(input.templatePageId, input.actorId);

  const created =
    input.workspaceType === "Project"
      ? await createProjectPage({
          projectId: input.workspaceId!,
          title,
          createdById: input.actorId,
          parentPageId: input.parentPageId,
          kind: "Notebook",
        })
      : await createLabPage({
          title,
          createdById: input.actorId,
          parentPageId: input.parentPageId,
          kind: "Notebook",
          ...(input.restricted && input.workspaceType === "Lab" ? { restricted: true } : {}),
          ...(input.workspaceType === "Core" ? { workspace: "Core" as const } : {}),
        });

  if (input.templatePageId) {
    await prisma.page.update({ where: { id: created.id }, data: { templatePageId: input.templatePageId } });
  }
  return { id: created.id };
}

export async function getNotebook(notebookId: string, actorId: string) {
  const notebook = await prisma.page.findUnique({
    where: { id: notebookId },
    select: {
      ...notebookRowSelect,
      iconEmoji: true,
      templatePage: { select: { id: true, title: true } },
      seriesUsingAsNotebook: { select: { id: true, title: true } },
    },
  });
  if (!notebook || notebook.kind !== "Notebook" || notebook.archivedAt !== null) {
    throw new NotebookError("Notebook not found", 404);
  }
  const access = await getPageAccess(actorId, notebook);
  if (!access.canView) throw new NotebookError("Notebook not found", 404);

  const tabRows = await prisma.page.findMany({
    where: { parentPageId: notebookId, archivedAt: null },
    orderBy: [{ meetingOccurrenceStart: "desc" }, { position: "asc" }],
    select: { ...PAGE_ACCESS_SELECT, title: true, kind: true, meetingNoteId: true, meetingOccurrenceStart: true },
  });
  const tabAccess = await getPageAccessBulk(actorId, tabRows);
  const tabs = tabRows
    .filter((t) => tabAccess.get(t.id)?.canView)
    .map((t) => ({
      id: t.id,
      title: t.title,
      kind: t.kind,
      meetingNoteId: t.meetingNoteId,
      meetingOccurrenceStart: t.meetingOccurrenceStart,
    }));

  return {
    id: notebook.id,
    title: notebook.title,
    iconEmoji: notebook.iconEmoji,
    workspaceType: notebook.workspaceType,
    workspaceId: notebook.workspaceId,
    parentPageId: notebook.parentPageId,
    templatePage: notebook.templatePage,
    series: notebook.seriesUsingAsNotebook,
    canEdit: access.canEdit,
    tabs,
  };
}

/** A new empty tab titled with today's date, seeded from the notebook's template when it has a usable one. */
export async function createBlankNote(notebookId: string, actorId: string): Promise<{ id: string }> {
  const notebook = await loadEditableNotebook(notebookId, actorId);
  const now = new Date();
  const note = await createNotebookTab({
    notebookId,
    title: formatDateShort(now),
    createdById: actorId,
    meetingOccurrenceStart: now,
  });
  if (notebook.templatePageId) {
    const template = await prisma.page.findUnique({
      where: { id: notebook.templatePageId },
      select: { isTemplate: true, archivedAt: true },
    });
    if (template?.isTemplate && template.archivedAt === null) {
      await seedPageFromTemplate(note.id, notebook.templatePageId);
    }
  }
  return note;
}

export async function setNotebookTemplate(
  notebookId: string,
  templatePageId: string | null,
  actorId: string,
): Promise<void> {
  await loadManageableNotebook(notebookId, actorId);
  if (templatePageId) await assertViewableTemplate(templatePageId, actorId);
  await updatePage({ pageId: notebookId, data: { templatePageId }, actorId });
}

/**
 * Turn a meeting note into a plain doc: both meeting columns are cleared
 * together (which frees the occurrence) and the page moves out to the folder
 * its notebook lives in. A notebook this empties is trashed unless a series
 * points at it.
 */
export async function detachNote(pageId: string, actorId: string): Promise<void> {
  const page = await prisma.page.findUnique({
    where: { id: pageId },
    select: {
      ...PAGE_ACCESS_SELECT,
      meetingNoteId: true,
      parent: { select: { ...PAGE_ACCESS_SELECT, kind: true } },
    },
  });
  if (!page || page.archivedAt !== null) throw new NotebookError("Document not found", 404);
  const access = await getPageAccess(actorId, page);
  if (!access.canView) throw new NotebookError("Document not found", 404);
  if (!access.canEdit) throw new NotebookError("You can't edit this document", 403);
  if (!page.meetingNoteId) throw new NotebookError("This document isn't a meeting note", 400);

  const notebook = page.parent?.kind === "Notebook" ? page.parent : null;
  if (notebook && !(await canManageNotebook(actorId, notebook))) {
    throw new NotebookError("You can't manage this notebook", 403);
  }
  const meetingId = page.meetingNoteId;
  if (!notebook) {
    await withEvents(async (tx) => {
      await updatePage({ pageId, data: { meetingNoteId: null, meetingOccurrenceStart: null }, actorId }, tx);
      await recordNoteDetached(tx, { meetingId, pageId, actorId });
    });
    return;
  }

  await assertCanEditFolder(notebook.parentPageId, actorId);
  const position = await nextPosition(page.workspaceType, page.workspaceId, notebook.parentPageId);
  await withEvents(async (tx) => {
    await updatePage(
      {
        pageId,
        data: {
          meetingNoteId: null,
          meetingOccurrenceStart: null,
          parentPageId: notebook.parentPageId,
          position,
          pinnedAt: null,
        },
        actorId,
      },
      tx,
    );
    await recordNoteDetached(tx, { meetingId, pageId, actorId });
  });
  await trashNotebookIfAbandoned(notebook.id, actorId);
  await syncMeetingShares(page.meetingNoteId);
}

/**
 * Set (or clear) the "when it happened" date on an orphan note — one that is
 * not attached to a meeting. The notebook rail groups tabs under week dividers
 * from this column, so a note created before the dating existed sits above the
 * first week until a date is set.
 *
 * Rejected on a note still linked to a meeting: that date is the meeting's
 * occurrence time and must be changed by rescheduling the meeting, not here.
 */
export async function setNoteDate(pageId: string, date: Date | null, actorId: string): Promise<void> {
  const page = await prisma.page.findUnique({
    where: { id: pageId },
    select: {
      ...PAGE_ACCESS_SELECT,
      kind: true,
      meetingNoteId: true,
      parent: { select: { ...PAGE_ACCESS_SELECT, kind: true } },
    },
  });
  if (!page || page.archivedAt !== null) throw new NotebookError("Document not found", 404);
  const access = await getPageAccess(actorId, page);
  if (!access.canView) throw new NotebookError("Document not found", 404);
  if (!access.canEdit) throw new NotebookError("You can't edit this document", 403);
  if (page.meetingNoteId) {
    throw new NotebookError("A note linked to a meeting takes its date from the meeting", 400);
  }
  if (page.parent?.kind !== "Notebook") {
    throw new NotebookError("This document isn't in a notebook", 400);
  }
  if (!(await canManageNotebook(actorId, page.parent))) {
    throw new NotebookError("You can't manage this notebook", 403);
  }
  await updatePage({ pageId, data: { meetingOccurrenceStart: date }, actorId });
}

/**
 * Make a plain doc the note for one occurrence of a meeting. The occurrence
 * must have no live note; a trashed one gives up its slot. The page stays where
 * it is, unless the series has a default notebook the actor can edit and the
 * page is not in it: then it moves in.
 */
export async function attachNote(
  pageId: string,
  meetingId: string,
  occurrenceStart: Date | null,
  actorId: string,
): Promise<{ movedIntoNotebook: boolean }> {
  const page = await prisma.page.findUnique({
    where: { id: pageId },
    select: { ...PAGE_ACCESS_SELECT, kind: true, meetingNoteId: true },
  });
  if (!page || page.archivedAt !== null) throw new NotebookError("Document not found", 404);
  const access = await getPageAccess(actorId, page);
  if (!access.canView) throw new NotebookError("Document not found", 404);
  if (!access.canEdit) throw new NotebookError("You can't edit this document", 403);
  if (page.kind !== "FreeForm") throw new NotebookError("Only documents can be meeting notes", 400);
  if (page.meetingNoteId) throw new NotebookError("This document is already a meeting note", 409);

  const meeting = await prisma.scheduledMeeting.findUnique({
    where: { id: meetingId },
    select: {
      id: true,
      organizerId: true,
      status: true,
      notebookId: true,
      selectedAt: true,
      createdAt: true,
      durationMinutes: true,
      recurrenceRule: true,
      externalEventId: true,
    },
  });
  if (!meeting || meeting.status === "Cancelled") throw new NotebookError("Meeting not found", 404);
  await assertOrganizerOrCore(meeting.organizerId, actorId, "attach notes to a meeting");

  const occurrence = await resolveMeetingOccurrence(meeting, occurrenceStart);
  const holder = await prisma.page.findFirst({
    where: { meetingNoteId: meeting.id, meetingOccurrenceStart: occurrence.originalStart, archivedAt: null },
    select: { id: true },
  });
  if (holder) throw new NotebookError("That occurrence already has a note", 409);
  await prisma.page.updateMany({
    where: { meetingNoteId: meeting.id, meetingOccurrenceStart: occurrence.originalStart, archivedAt: { not: null } },
    data: { meetingNoteId: null },
  });

  try {
    await withEvents(async (tx) => {
      await tx.page.update({
        where: { id: pageId },
        data: { meetingNoteId: meeting.id, meetingOccurrenceStart: occurrence.originalStart },
      });
      await recordNoteAttached(tx, {
        meetingId: meeting.id,
        pageId,
        occurrenceStart: occurrence.originalStart,
        actorId,
      });
    });
  } catch (err) {
    if ((err as { code?: string }).code === "P2002") {
      throw new NotebookError("That occurrence already has a note", 409);
    }
    throw err;
  }

  if (!meeting.notebookId) return { movedIntoNotebook: false };
  await syncMeetingShares(meeting.id);
  if (page.parentPageId === meeting.notebookId) return { movedIntoNotebook: false };
  try {
    await addToNotebook(pageId, meeting.notebookId, actorId);
    return { movedIntoNotebook: true };
  } catch (err) {
    // The note is attached either way; a notebook the actor can't file into
    // just leaves it where it is.
    if (err instanceof NotebookError) return { movedIntoNotebook: false };
    throw err;
  }
}

/**
 * Set a series' default notebook. "future" only changes the default that later
 * occurrences file into; "all" also moves the series' live notes in (a note the
 * actor can't edit stays where it is and is counted as skipped).
 */
export async function setSeriesNotebook(
  meetingId: string,
  notebookId: string | null,
  options: { scope: "future" | "all" },
  actorId: string,
): Promise<{ moved: number; skipped: number }> {
  const meeting = await prisma.scheduledMeeting.findUnique({
    where: { id: meetingId },
    select: { id: true, organizerId: true, status: true },
  });
  if (!meeting || meeting.status === "Cancelled") throw new NotebookError("Meeting not found", 404);
  await assertOrganizerOrCore(meeting.organizerId, actorId, "change a meeting's notebook");
  if (notebookId) await loadShareableNotebook(notebookId, actorId);

  await withEvents(async (tx) => {
    await tx.scheduledMeeting.update({ where: { id: meeting.id }, data: { notebookId } });
    await recordSeriesNotebookSet(tx, { meetingId: meeting.id, notebookId, scope: options.scope, actorId });
  });
  await syncMeetingShares(meeting.id);
  if (options.scope !== "all" || !notebookId) return { moved: 0, skipped: 0 };

  const notes = await prisma.page.findMany({
    where: { meetingNoteId: meeting.id, archivedAt: null },
    select: { id: true, parentPageId: true },
  });
  let moved = 0;
  let skipped = 0;
  for (const note of notes) {
    if (note.parentPageId === notebookId) continue;
    try {
      await addToNotebook(note.id, notebookId, actorId);
      moved++;
    } catch (err) {
      if (!(err instanceof NotebookError)) throw err;
      skipped++;
    }
  }
  return { moved, skipped };
}

/** Move every live tab of `sourceId` into `targetId`, point the series that
 *  used the source at the target, and retire the source. */
export async function mergeNotebooks(sourceId: string, targetId: string, actorId: string, request?: Request): Promise<{ moved: number }> {
  if (sourceId === targetId) throw new NotebookError("A notebook can't be merged into itself", 400);
  const [source] = await Promise.all([
    loadManageableNotebook(sourceId, actorId),
    loadEditableNotebook(targetId, actorId),
  ]);
  const tabs = await prisma.page.findMany({
    where: { parentPageId: sourceId, archivedAt: null },
    orderBy: [{ meetingOccurrenceStart: "asc" }, { position: "asc" }],
    select: { id: true },
  });
  for (const tab of tabs) await moveIntoNotebook(tab.id, targetId, undefined, actorId);
  const meetings = await prisma.scheduledMeeting.findMany({ where: { notebookId: sourceId }, select: { id: true } });
  await withEvents(async (db) => {
    await db.scheduledMeeting.updateMany({ where: { notebookId: sourceId }, data: { notebookId: targetId } });
    await db.page.update({ where: { id: sourceId }, data: retireData(source) });
    await emit(db, {
      type: "notebook.merged",
      entityId: sourceId,
      actor: memberActor(actorId),
      data: { intoNotebookId: targetId, tabs: tabs.length },
      request,
      auditMetadata: { moved: tabs.length },
    });
  }, { timeout: 15_000 });
  for (const m of meetings) await syncMeetingShares(m.id);
  return { moved: tabs.length };
}

/** Every tab becomes a plain doc in the notebook's folder (a note keeps its
 *  meeting link), the series stop pointing at it, and the notebook is archived. */
export async function dissolveNotebook(notebookId: string, actorId: string, request?: Request): Promise<{ moved: number }> {
  const notebook = await loadManageableNotebook(notebookId, actorId);
  await assertCanEditFolder(notebook.parentPageId, actorId);
  const [tabs, base, meetings] = await Promise.all([
    prisma.page.findMany({
      where: { parentPageId: notebookId, archivedAt: null },
      orderBy: [{ meetingOccurrenceStart: "asc" }, { position: "asc" }],
      select: { id: true },
    }),
    nextPosition(notebook.workspaceType, notebook.workspaceId, notebook.parentPageId),
    prisma.scheduledMeeting.findMany({ where: { notebookId }, select: { id: true } }),
  ]);
  await withEvents(async (db) => {
    for (const [index, tab] of tabs.entries()) {
      await db.page.update({
        where: { id: tab.id },
        data: { parentPageId: notebook.parentPageId, position: base + index, pinnedAt: null },
      });
    }
    await db.scheduledMeeting.updateMany({ where: { notebookId }, data: { notebookId: null } });
    await db.page.update({ where: { id: notebookId }, data: retireData(notebook) });
    await emit(db, {
      type: "notebook.dissolved",
      entityId: notebookId,
      actor: memberActor(actorId),
      data: { tabs: tabs.length, parentPageId: notebook.parentPageId },
      request,
      auditMetadata: { moved: tabs.length },
    });
  }, { timeout: 15_000 });
  for (const m of meetings) await removeMeetingShares(m.id);
  return { moved: tabs.length };
}

/** Archive the notebook and its tabs at one instant, so Trash can restore the
 *  tabs that went with it and not ones trashed earlier. */
export async function trashNote(
  pageId: string,
  actorId: string,
  notebookId?: string,
  request?: Request,
): Promise<{ notebookTrashed: boolean }> {
  const page = await prisma.page.findUnique({
    where: { id: pageId },
    select: {
      ...PAGE_ACCESS_SELECT,
      meetingNoteId: true,
      parent: { select: { id: true, kind: true } },
    },
  });
  if (!page || page.archivedAt !== null) throw new NotebookError("Document not found", 404);
  const access = await getPageAccess(actorId, page);
  if (!access.canView) throw new NotebookError("Document not found", 404);
  if (!access.canEdit) throw new NotebookError("You can't edit this document", 403);
  if (page.workspaceType === "Member" && page.workspaceId !== actorId) {
    throw new NotebookError("Only the note's owner can delete it", 403);
  }
  if (page.parent?.kind !== "Notebook") throw new NotebookError("This document isn't in a notebook", 400);
  if (notebookId && page.parent.id !== notebookId) throw new NotebookError("Document not found", 404);
  await loadEditableNotebook(page.parent.id, actorId);

  await trashPage({ pageId, actorId, request, subtree: false, auditMetadata: { notebookId: page.parent.id } });
  await trashNotebookIfAbandoned(page.parent.id, actorId);
  if (page.meetingNoteId) await syncMeetingShares(page.meetingNoteId);
  const notebook = await prisma.page.findUnique({ where: { id: page.parent.id }, select: { archivedAt: true } });
  return { notebookTrashed: notebook?.archivedAt != null };
}

export async function trashNotebook(notebookId: string, actorId: string, request?: Request): Promise<void> {
  await loadManageableNotebook(notebookId, actorId);
  await trashPage({ pageId: notebookId, actorId, request, notebook: true });
}
