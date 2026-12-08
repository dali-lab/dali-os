import { trashPage } from "~/drive/lib/page-trash.server";
import { prisma } from "~/lib/db.server";
import { fullName } from "~/lib/display";
import { createNotebookTab, ensureMeetingNotebook } from "~/lib/pages.server";
import { ensureSubfolder, resolveFilingFolder, singletonSlot } from "~/drive/lib/drive-receivers.server";
import { pageDocName } from "~/collab/roomName";
import { ensureBlocks } from "~/collab/legacy/pm-to-blocknote";
import { replaceCollabDocContent } from "~/collab/write";

export type PairKey = {
  mentorId: string;
  menteeId: string;
  projectId: string;
  termId: string;
  domainId: string;
};

export type MentorNoteRef = PairKey & {
  id: string;
  weekOf: Date;
  pageId: string | null;
};

export function pairNotebookKey(pair: PairKey): string {
  return `mentorship:${pair.mentorId}:${pair.menteeId}:${pair.projectId}:${pair.termId}:${pair.domainId}`;
}

export function pairNotebookTitle(menteeName: string, mentorName: string, termCode: string, projectName?: string): string {
  return `${menteeName} with ${mentorName}${projectName ? ` · ${projectName}` : ""} (${termCode})`;
}

/** The project to name in the title: only when the pair already has a live notebook in this term for another project. */
async function disambiguatingProject(input: PairKey): Promise<string | undefined> {
  const others = await prisma.page.findMany({
    where: { notebookKey: { startsWith: `mentorship:${input.mentorId}:${input.menteeId}:` }, archivedAt: null },
    select: { notebookKey: true },
  });
  const sibling = others.some((o) => {
    const [, , , projectId, termId] = (o.notebookKey ?? "").split(":");
    return termId === input.termId && projectId !== input.projectId;
  });
  if (!sibling) return undefined;
  const project = await prisma.project.findUnique({ where: { id: input.projectId }, select: { name: true } });
  return project?.name;
}

export function weekTabTitle(weekOf: Date): string {
  const date = weekOf.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
  return `Week of ${date}`;
}

async function coreGroupId(): Promise<string> {
  const core = await prisma.groupDefinition.findUnique({ where: { systemKey: "core" }, select: { id: true } });
  if (!core) throw new Error("The Core group is missing; cannot share a mentor note");
  return core.id;
}

/** Edit is never inherited under the View-only Mentorship scope, so the author
 *  and Core are shared in explicitly on the notebook and on every tab. */
async function grantAuthorAndCoreEdit(pageId: string, mentorId: string, actorId: string): Promise<void> {
  const principals = [
    { principalType: "User" as const, principalId: mentorId },
    { principalType: "Group" as const, principalId: await coreGroupId() },
  ];
  await Promise.all(
    principals.map((p) =>
      prisma.pageShare.upsert({
        where: { pageId_principalType_principalId: { pageId, ...p } },
        update: {},
        create: { pageId, ...p, permission: "Edit", createdById: actorId },
      }),
    ),
  );
}

export async function ensurePairNotebook(input: PairKey & { actorId: string }): Promise<{ id: string }> {
  const key = pairNotebookKey(input);
  const existing = await prisma.page.findUnique({
    where: { notebookKey: key },
    select: { id: true, archivedAt: true },
  });
  if (existing && existing.archivedAt === null) return { id: existing.id };

  const [mentor, mentee, term, filing, projectName] = await Promise.all([
    prisma.user.findUnique({ where: { id: input.mentorId }, select: { firstName: true, lastName: true } }),
    prisma.user.findUnique({ where: { id: input.menteeId }, select: { firstName: true, lastName: true } }),
    prisma.term.findUnique({ where: { id: input.termId }, select: { code: true } }),
    resolveFilingFolder(singletonSlot("Mentorship", "MentorNotebooks"), input.actorId),
    disambiguatingProject(input),
  ]);

  const termFolderId = filing.folderId && term ? await ensureSubfolder(filing.folderId, term.code, input.actorId) : filing.folderId;

  const notebook = await ensureMeetingNotebook({
    key,
    title: pairNotebookTitle(
      (mentee && fullName(mentee)) || "Unknown mentee",
      (mentor && fullName(mentor)) || "Unknown mentor",
      term?.code ?? "?",
      projectName,
    ),
    createdById: input.actorId,
    workspaceType: "Lab",
    workspaceId: null,
    parentPageId: termFolderId,
    restricted: true,
  });
  await grantAuthorAndCoreEdit(notebook.id, input.mentorId, input.actorId);
  return notebook;
}

/**
 * Give a note its tab in the pair notebook, seeding the tab's room from `seed`.
 * Idempotent: a note that already has a page returns it.
 */
export async function ensureMentorNotePage(
  note: MentorNoteRef,
  actorId: string,
  { seed }: { seed?: unknown } = {},
): Promise<{ pageId: string }> {
  if (note.pageId) return { pageId: note.pageId };

  const notebook = await ensurePairNotebook({ ...note, actorId });
  const tab = await createNotebookTab({
    notebookId: notebook.id,
    title: weekTabTitle(note.weekOf),
    createdById: actorId,
    meetingOccurrenceStart: note.weekOf,
  });

  const newRoom = pageDocName(tab.id);
  try {
    await grantAuthorAndCoreEdit(tab.id, note.mentorId, actorId);
    const blocks = ensureBlocks(seed);
    if (blocks.length > 0) await replaceCollabDocContent(newRoom, blocks, actorId);

    const claim = await prisma.mentorNote.updateMany({
      where: { id: note.id, pageId: null },
      data: { pageId: tab.id },
    });
    if (claim.count === 0) {
      await prisma.page.delete({ where: { id: tab.id } });
      const winner = await prisma.mentorNote.findUniqueOrThrow({ where: { id: note.id }, select: { pageId: true } });
      return { pageId: winner.pageId! };
    }
  } catch (err) {
    await prisma.page.delete({ where: { id: tab.id } }).catch(() => undefined);
    throw err;
  }

  return { pageId: tab.id };
}

/** Deleting a note trashes its tab; SetNull alone would leave it live in the Drive. */
export async function archiveMentorNotePage(pageId: string | null): Promise<void> {
  if (!pageId) return;
  await trashPage({ pageId, actorId: null, subtree: false });
}
