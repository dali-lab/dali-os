import { prisma } from "~/lib/db.server";
import { isCore } from "~/lib/roles";
import { loadShareableNotebook, NotebookError } from "~/drive/lib/notebook-access.server";
import { simpleFilingEnabled } from "~/calendar/lib/simple-filing.server";

export type SeriesOffer = {
  meetingId: string;
  meetingTitle: string;
  notebookId: string;
  notebookTitle: string;
  occurrenceStart: string | null;
};

/** After a meeting note moves into a notebook: the offer to keep a repeating meeting's later notes there.
 *  Null unless the viewer could accept it (organizer or Core, with share rights on the notebook). */
export async function seriesOfferAfterMove(
  pageId: string,
  notebookId: string,
  actorId: string,
  request?: Request,
): Promise<SeriesOffer | null> {
  if (!(await simpleFilingEnabled(actorId, request))) return null;
  const page = await prisma.page.findUnique({
    where: { id: pageId },
    select: {
      meetingOccurrenceStart: true,
      meetingNote: {
        select: { id: true, title: true, organizerId: true, recurrenceRule: true, notebookId: true, status: true },
      },
    },
  });
  const meeting = page?.meetingNote;
  if (!meeting || !meeting.recurrenceRule || meeting.status === "Cancelled") return null;
  if (meeting.notebookId === notebookId) return null;
  if (meeting.organizerId !== actorId && !(await isCore(actorId, request))) return null;
  try {
    const notebook = await loadShareableNotebook(notebookId, actorId, request);
    return {
      meetingId: meeting.id,
      meetingTitle: meeting.title,
      notebookId,
      notebookTitle: notebook.title,
      occurrenceStart: page.meetingOccurrenceStart?.toISOString() ?? null,
    };
  } catch (err) {
    if (err instanceof NotebookError) return null;
    throw err;
  }
}

export type SeriesRule = {
  notebookId: string;
  notebookTitle: string;
  setByName: string | null;
  setAt: string | null;
  canStop: boolean;
};

/** The notebook a series keeps new pages in, who set it and when, and whether the viewer may clear it. */
export async function seriesRuleOf(
  meetingId: string,
  viewerId: string,
  request?: Request,
): Promise<SeriesRule | null> {
  const meeting = await prisma.scheduledMeeting.findUnique({
    where: { id: meetingId },
    select: { organizerId: true, notebook: { select: { id: true, title: true, archivedAt: true } } },
  });
  const notebook = meeting?.notebook;
  if (!meeting || !notebook || notebook.archivedAt !== null) return null;
  const events = await prisma.event.findMany({
    where: { type: "meeting.series_notebook_set", entityId: meetingId },
    orderBy: { occurredAt: "desc" },
    take: 5,
    select: { actorId: true, occurredAt: true, data: true },
  });
  const setEvent = events.find((e) => (e.data as { notebookId?: string | null } | null)?.notebookId === notebook.id);
  const setter = setEvent?.actorId
    ? await prisma.user.findUnique({ where: { id: setEvent.actorId }, select: { firstName: true, lastName: true } })
    : null;
  const setByName = setter ? [setter.firstName, setter.lastName].filter(Boolean).join(" ") || null : null;
  return {
    notebookId: notebook.id,
    notebookTitle: notebook.title,
    setByName,
    setAt: setEvent?.occurredAt.toISOString() ?? null,
    canStop: meeting.organizerId === viewerId || (await isCore(viewerId, request)),
  };
}
