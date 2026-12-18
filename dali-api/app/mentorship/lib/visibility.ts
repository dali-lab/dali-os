import { currentTerm, isCore, isLabMentor } from "~/lib/roles";
import { prisma } from "~/lib/db.server";
import { getPageAccess } from "~/lib/pageAccess.server";

// Area gate for `/mentorship` surfaces. Mentees are excluded: only active lab
// mentors and Core/Admin may enter. Once past this gate every lab mentor may
// read every mentor note lab-wide — see `canViewMentorNote` / `mentorNoteWhere`.
// Editing stays narrower and is enforced at the write paths, not here: a note
// is editable only by its author or Core, and a pairing only by Core.
export async function canViewMentorship(userId: string): Promise<boolean> {
  if (await isCore(userId)) return true;
  if (await isLabMentor(userId)) return true;
  return mentorsAnyone(userId);
}

/** Someone paired as a mentor this term is a mentor, whatever their level:
 *  they get in, but only to their own pairs and notes (see `mentorNoteWhere`
 *  and `mentorshipPairWhere`, which keep anyone who isn't a lab mentor to
 *  what they author). */
async function mentorsAnyone(userId: string): Promise<boolean> {
  const term = await currentTerm();
  if (!term) return false;
  const pair = await prisma.mentorshipPair.findFirst({
    where: { mentorUserId: userId, termId: term.id },
    select: { id: true },
  });
  return pair !== null;
}

/**
 * MentorNote list/filter scope. Every lab mentor (and Core/Admin) can read all
 * mentor notes, so both return an empty — unrestricted — filter. A caller who
 * is neither (only reachable off the area-gated surfaces) is limited to notes
 * they authored.
 */
export async function mentorNoteWhere(
  userId: string,
): Promise<Record<string, unknown>> {
  if (await isCore(userId)) return {};
  if (await isLabMentor(userId)) return {};
  return { mentorId: userId };
}

/**
 * MentorshipPair list/filter scope. Same rule as notes: every lab mentor (and
 * Core/Admin) sees all pairs; anyone else is limited to pairs they mentor.
 */
export async function mentorshipPairWhere(
  userId: string,
): Promise<Record<string, unknown>> {
  if (await isCore(userId)) return {};
  if (await isLabMentor(userId)) return {};
  return { mentorUserId: userId };
}

/** Single-note read check. A note with a Drive page is gated by that page's
 *  access (mentors through the Mentorship root, the author and Core through
 *  shares); one not yet migrated falls back to author, any lab mentor or Core. */
export async function canViewMentorNote(
  userId: string,
  note: { mentorId: string; pageId?: string | null },
): Promise<boolean> {
  if (note.pageId) return (await getPageAccess(userId, note.pageId)).canView;
  if (await isCore(userId)) return true;
  if (note.mentorId === userId) return true;
  return isLabMentor(userId);
}
