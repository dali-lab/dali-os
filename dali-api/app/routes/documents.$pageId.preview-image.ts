import type { Route } from "./+types/documents.$pageId.preview-image";
import { renderNotePreview } from "~/drive/lib/note-preview-image.server";
import { previewImageResponse } from "~/lib/preview-image/preview-image.server";
import { loadPublicNote } from "~/drive/lib/public-note.server";

export async function loader({ params }: Route.LoaderArgs) {
  const note = await loadPublicNote(params.pageId);
  if (!note) return new Response("Not found", { status: 404 });
  return previewImageResponse(await renderNotePreview(note.page.id, note.preview), 300);
}
