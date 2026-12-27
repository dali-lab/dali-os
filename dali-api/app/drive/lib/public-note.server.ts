import { APPLICATION_TZ, formatDateShortInZone } from "~/lib/timezone";
import { standaloneNoteTitle } from "~/components/notebooks/note-trail";
import { prisma } from "~/lib/db.server";
import { PAGE_ACCESS_SELECT } from "~/lib/pageAccess.server";
import { isPublicDoc } from "~/lib/public-doc.server";
import { normalizePageTypography } from "~/drive/lib/page-typography";
import { previewBlocks } from "~/drive/lib/note-preview";
import type { NotePreview } from "~/drive/lib/note-preview-image.server";
import { readDocAsBlocks } from "~/collab/read";
import { pageDocName } from "~/collab/roomName";

export const NOTE_PREVIEW_SELECT = {
  ...PAGE_ACCESS_SELECT,
  title: true,
  typography: true,
  meetingOccurrenceStart: true,
} as const;

export type NotePreviewPage = {
  id: string;
  title: string;
  typography: unknown;
  meetingOccurrenceStart: Date | null;
  /** Left out for a public page, whose notebook's name isn't public. */
  parent?: { kind: string; title: string } | null;
};

export async function loadNotePreview(page: NotePreviewPage) {
  const blocks = await readDocAsBlocks(pageDocName(page.id));
  const typography = normalizePageTypography(page.typography);
  const preview: NotePreview = {
    title: standaloneNoteTitle(page),
    date: page.meetingOccurrenceStart ? formatDateShortInZone(page.meetingOccurrenceStart, APPLICATION_TZ) : null,
    blocks: previewBlocks(blocks),
    typography,
  };
  return { blocks, typography, preview };
}

/** A live document anyone with the link can read, or null for anything else. */
export async function loadPublicNote(pageId: string) {
  const page = await prisma.page.findUnique({
    where: { id: pageId },
    select: { ...NOTE_PREVIEW_SELECT, iconEmoji: true, coverImageUrl: true, updatedAt: true },
  });
  if (!page || !(await isPublicDoc(page))) return null;
  return { page, ...(await loadNotePreview(page)) };
}
