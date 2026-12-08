import { prisma } from "~/lib/db.server";
import {
  getPageAccess,
  PAGE_ACCESS_SELECT,
  type PageShape,
} from "~/lib/pageAccess.server";
import { canManageSharing } from "~/lib/page-share-access.server";
import { moveIntoNotebook } from "~/lib/pages.server";

export class NotebookError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
    this.name = "NotebookError";
  }
}

/** The JSON response for a NotebookError; anything else is rethrown. */
export function notebookErrorResponse(err: unknown): Response {
  if (err instanceof NotebookError) return Response.json({ error: err.message }, { status: err.status });
  throw err;
}

export const notebookRowSelect = {
  ...PAGE_ACCESS_SELECT,
  kind: true,
  title: true,
  notebookKey: true,
  templatePageId: true,
} as const;

/** A live notebook the actor can edit. 404 hides one they cannot see. */
export async function loadEditableNotebook(notebookId: string, actorId: string, request?: Request) {
  const notebook = await prisma.page.findUnique({ where: { id: notebookId }, select: notebookRowSelect });
  if (!notebook || notebook.kind !== "Notebook" || notebook.archivedAt !== null) {
    throw new NotebookError("Notebook not found", 404);
  }
  const access = await getPageAccess(actorId, notebook, request);
  if (!access.canView) throw new NotebookError("Notebook not found", 404);
  if (!access.canEdit) throw new NotebookError("You can't edit this notebook", 403);
  return notebook;
}

/** A live notebook a meeting may point at: the actor could share it themselves, so the meeting's grants hand out nothing they could not. */
export async function loadShareableNotebook(notebookId: string, actorId: string, request?: Request) {
  const notebook = await loadEditableNotebook(notebookId, actorId, request);
  if (!(await canManageSharing(notebook, actorId))) {
    throw new NotebookError("You can't share this notebook, so a meeting can't point at it", 403);
  }
  return notebook;
}

export async function canManageNotebook(
  userId: string,
  notebook: { id: string; createdById?: string | null } & PageShape,
  request?: Request,
): Promise<boolean> {
  const base = await getPageAccess(userId, notebook, request, { ignoreShares: true });
  if (base.canEdit || notebook.createdById === userId) return true;
  const organizing = await prisma.scheduledMeeting.findFirst({
    where: { notebookId: notebook.id, organizerId: userId },
    select: { id: true },
  });
  return organizing !== null;
}

/** A live notebook the actor can restructure, not just write in. */
export async function loadManageableNotebook(notebookId: string, actorId: string, request?: Request) {
  const notebook = await loadEditableNotebook(notebookId, actorId, request);
  if (!(await canManageNotebook(actorId, notebook, request))) {
    throw new NotebookError("You can't manage this notebook", 403);
  }
  return notebook;
}

/**
 * File a doc or meeting note as a tab of a notebook. Needs edit on both. A note
 * keeps its meeting link; a plain doc becomes a tab labelled by its title. The
 * notebook the page left is trashed when that emptied it.
 */
export async function addToNotebook(pageId: string, notebookId: string, actorId: string): Promise<void> {
  const notebook = await loadEditableNotebook(notebookId, actorId);
  const page = await prisma.page.findUnique({
    where: { id: pageId },
    select: {
      ...PAGE_ACCESS_SELECT,
      kind: true,
      meetingNoteId: true,
      projectAsOverview: { select: { id: true } },
      projectAsPRD: { select: { id: true } },
    },
  });
  if (!page || page.archivedAt !== null) throw new NotebookError("Document not found", 404);
  const access = await getPageAccess(actorId, page);
  if (!access.canView) throw new NotebookError("Document not found", 404);
  if (!access.canEdit) throw new NotebookError("You can't move this document", 403);
  if (page.kind !== "FreeForm") throw new NotebookError("Only documents can be added to a notebook", 400);
  if (page.projectAsOverview || page.projectAsPRD) {
    throw new NotebookError("The Overview and PRD docs can't be moved", 400);
  }
  if (page.workspaceType === "EducationOffering") {
    throw new NotebookError("Course documents can't be added to a notebook", 400);
  }
  if (page.id === notebook.id) throw new NotebookError("A notebook can't be added to itself", 400);
  const leavesSpace = page.workspaceType !== notebook.workspaceType || page.workspaceId !== notebook.workspaceId;
  if (page.meetingNoteId && leavesSpace && !(await canManageSharing(notebook, actorId))) {
    throw new NotebookError("You can't share that notebook, so a meeting note can't move into it from another space", 403);
  }
  await moveIntoNotebook(pageId, notebookId, undefined, actorId);
}
