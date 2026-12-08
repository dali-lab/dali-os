import { prisma } from "~/lib/db.server";
import type { JobContext, JobResult } from "~/jobs/registry";
import { withEvents } from "~/lib/events/emit.server";
import { emitPageMoved } from "~/drive/lib/page-moved.server";
import { ensureLabMeetingsReceiver, findReceiver, singletonSlot } from "~/drive/lib/drive-receivers.server";
import { resolvePageGeneralAccess, PAGE_ACCESS_SELECT } from "~/lib/pageAccess.server";

export const MEETING_NOTEBOOK_TIDY_JOB = "meeting-notebook-tidy";
export const TIDY_BATCH_DEFAULT = 25;
export const TIDY_BATCH_MAX = 200;
const NAMES_IN_NOTE = 20;

const strayNotebooks = {
  kind: "Notebook" as const,
  archivedAt: null,
  workspaceType: "Lab" as const,
  workspaceId: null,
  parentPageId: null,
  OR: [
    { seriesUsingAsNotebook: { some: {} } },
    { children: { some: { meetingNoteId: { not: null }, archivedAt: null } } },
  ],
};

/** Moves meeting notebooks left at the top of General into the Lab Meetings folder, leaving each one's sharing as it was. */
export async function runMeetingNotebookTidy(ctx: JobContext): Promise<JobResult> {
  const batch = Math.max(1, Math.min(TIDY_BATCH_MAX, ctx.settings.batchSize ?? TIDY_BATCH_DEFAULT));
  const dryRun = (ctx.settings.dryRun ?? 1) !== 0;

  const stray = await prisma.page.findMany({
    where: strayNotebooks,
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: batch,
    select: { ...PAGE_ACCESS_SELECT, title: true, position: true, createdById: true },
  });
  if (stray.length === 0) return { items: 0, note: "No meeting notebooks at the top of General." };

  const names = stray.slice(0, NAMES_IN_NOTE).map((n) => `${n.title} (${n.id})`).join(", ");
  if (dryRun) {
    return { items: 0, note: `Dry run: would move ${stray.length} notebooks into Meetings: ${names}` };
  }

  const creatorId = stray.find((n) => n.createdById)?.createdById ?? null;
  const receiverId = (await findReceiver(singletonSlot("Lab", "Meetings"))) ?? (creatorId ? await ensureLabMeetingsReceiver(creatorId) : null);
  if (!receiverId) return { items: 0, note: "No Meetings folder, and no notebook creator to make one for." };
  const receiver = await prisma.page.findUnique({ where: { id: receiverId }, select: { scopeKind: true } });
  if (receiver?.scopeKind != null) return { items: 0, note: "The Meetings folder limits who can open what is inside it, so nothing was moved." };

  const last = await prisma.page.findFirst({
    where: { parentPageId: receiverId, archivedAt: null },
    orderBy: { position: "desc" },
    select: { position: true },
  });
  let position = (last?.position ?? -1) + 1;
  let moved = 0;
  for (const notebook of stray) {
    const pinned = notebook.linkAccess === "Inherit" ? await resolvePageGeneralAccess(notebook) : null;
    const done = await withEvents(async (db) => {
      const { count } = await db.page.updateMany({
        where: { id: notebook.id, parentPageId: null, archivedAt: null },
        data: { parentPageId: receiverId, position: position, ...(pinned ?? {}) },
      });
      if (count === 0) return false;
      await emitPageMoved(db, {
        pageId: notebook.id,
        actorId: null,
        from: { workspaceType: "Lab", workspaceId: null, parentPageId: null },
        to: { workspaceType: "Lab", workspaceId: null, parentPageId: receiverId },
      });
      return true;
    });
    if (done) {
      moved += 1;
      position += 1;
    }
  }
  return { items: moved, note: `Moved ${moved} notebooks into Meetings: ${names}` };
}
