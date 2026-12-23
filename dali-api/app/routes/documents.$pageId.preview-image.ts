import type { Route } from "./+types/documents.$pageId.preview-image";
import { loadSignedNoteImage } from "~/drive/lib/note-image-link.server";
import { renderNotePreview } from "~/drive/lib/note-preview-image.server";
import { previewImageResponse } from "~/lib/preview-image/preview-image.server";
import { loadPublicNote } from "~/drive/lib/public-note.server";

const notFound = () => new Response("Not found", { status: 404 });

export async function loader({ params, request }: Route.LoaderArgs) {
  const query = new URL(request.url).searchParams;
  const signature = query.get("s");
  if (signature) {
    const png = await loadSignedNoteImage(params.pageId, query.get("v") ?? "", signature);
    return png ? previewImageResponse(png, 300) : notFound();
  }
  const note = await loadPublicNote(params.pageId);
  if (!note) return notFound();
  return previewImageResponse(await renderNotePreview(note.page.id, note.preview), 300);
}
