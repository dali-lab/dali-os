import { prisma } from "~/lib/db.server";
import { afterCommit, emit, memberActor, withEventsTx, type EventTx } from "~/lib/events/emit.server";
import type { MentorNoteVibe } from "~/generated/prisma/enums";
import { archiveMentorNotePage, ensureMentorNotePage } from "./pair-notebook.server";

type Actor = { actorId: string; request?: Request };

export type OpenMentorNoteInput = {
  menteeId: string;
  projectId: string;
  termId: string;
  domainId: string;
  weekOf: Date;
} & Actor;

const NOTE_SELECT = {
  id: true,
  mentorId: true,
  menteeId: true,
  projectId: true,
  termId: true,
  domainId: true,
  weekOf: true,
  pageId: true,
} as const;

export async function openMentorNote(input: OpenMentorNoteInput, tx?: EventTx): Promise<{ id: string; created: boolean }> {
  const { actorId, request, ...pair } = input;
  const existing = await prisma.mentorNote.findUnique({
    where: { mentorId_menteeId_projectId_termId_domainId_weekOf: { mentorId: actorId, ...pair } },
    select: { id: true },
  });
  if (existing) return { id: existing.id, created: false };

  const template = await prisma.mentorNoteTemplate.findFirst({
    where: { isDefault: true },
    select: { contentJson: true },
  });
  const created = await withEventsTx(tx, async (db) => {
    const note = await db.mentorNote.create({ data: { mentorId: actorId, ...pair }, select: NOTE_SELECT });
    await emit(db, {
      type: "mentorship.note.created",
      entityId: note.id,
      actor: memberActor(actorId),
      data: {
        mentorId: actorId,
        menteeId: pair.menteeId,
        projectId: pair.projectId,
        termId: pair.termId,
        domainId: pair.domainId,
        weekOf: pair.weekOf.toISOString(),
      },
      request,
    });
    return note;
  });
  await ensureMentorNotePage(created, actorId, { seed: template?.contentJson });
  return { id: created.id, created: true };
}

export async function setMentorNoteVibe(
  input: { id: string; vibe: MentorNoteVibe | null } & Actor,
  tx?: EventTx,
): Promise<void> {
  const note = await prisma.mentorNote.findUnique({ where: { id: input.id }, select: { vibe: true } });
  await withEventsTx(tx, async (db) => {
    await db.mentorNote.update({ where: { id: input.id }, data: { vibe: input.vibe } });
    if (note?.vibe === input.vibe) return;
    await emit(db, {
      type: "mentorship.note.updated",
      entityId: input.id,
      actor: memberActor(input.actorId),
      data: { fields: ["vibe"] },
      request: input.request,
    });
  });
}

export async function deleteMentorNote(input: { id: string } & Actor, tx?: EventTx): Promise<boolean> {
  const note = await prisma.mentorNote.findUnique({
    where: { id: input.id },
    select: { id: true, mentorId: true, menteeId: true, projectId: true, termId: true, pageId: true },
  });
  if (!note) return false;
  await withEventsTx(tx, async (db) => {
    await db.mentorNote.delete({ where: { id: note.id } });
    await emit(db, {
      type: "mentorship.note.deleted",
      entityId: note.id,
      actor: memberActor(input.actorId),
      data: { mentorId: note.mentorId, menteeId: note.menteeId, projectId: note.projectId, termId: note.termId },
      request: input.request,
    });
    afterCommit(() => {
      void archiveMentorNotePage(note.pageId).catch((err) =>
        console.error(`mentor note ${note.id}: archiving its page failed`, err),
      );
    });
  });
  return true;
}
