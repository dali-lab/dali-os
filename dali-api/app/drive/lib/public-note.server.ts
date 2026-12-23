import { prisma } from "~/lib/db.server";
import { PAGE_ACCESS_SELECT } from "~/lib/pageAccess.server";
import { isPublicDoc } from "~/lib/public-doc.server";
import { formatDateShort } from "~/lib/display";
import { normalizePageTypography } from "~/drive/lib/page-typography";
import { previewBlocks } from "~/drive/lib/note-preview";
import type { NotePreview } from "~/drive/lib/note-preview-image.server";
import { readDocAsBlocks } from "~/collab/read";
import { pageDocName } from "~/collab/roomName";

/** A live document anyone with the link can read, or null for anything else. */
export async function loadPublicNote(pageId: string) {
  const page = await prisma.page.findUnique({
    where: { id: pageId },
    select: {
      title: true,
      iconEmoji: true,
      coverImageUrl: true,
      typography: true,
      updatedAt: true,
      meetingOccurrenceStart: true,
      ...PAGE_ACCESS_SELECT,
    },
  });
  if (!page || !(await isPublicDoc(page))) return null;
  const blocks = await readDocAsBlocks(pageDocName(page.id));
  const typography = normalizePageTypography(page.typography);
  const preview: NotePreview = {
    title: page.title.trim() || "Untitled",
    date: page.meetingOccurrenceStart ? formatDateShort(page.meetingOccurrenceStart) : null,
    blocks: previewBlocks(blocks),
    typography,
  };
  return { page, blocks, typography, preview };
}
