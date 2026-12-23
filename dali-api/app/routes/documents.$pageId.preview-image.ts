import type { Route } from "./+types/documents.$pageId.preview-image";
import { renderNotePreview } from "~/drive/lib/note-preview-image.server";
import { loadPublicNote } from "~/drive/lib/public-note.server";

export async function loader({ params }: Route.LoaderArgs) {
  const note = await loadPublicNote(params.pageId);
  if (!note) return new Response("Not found", { status: 404 });
  const png = await renderNotePreview(note.preview);
  if (!png) return new Response("Image unavailable", { status: 503 });
  return new Response(new Uint8Array(png), {
    headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=300" },
  });
}
