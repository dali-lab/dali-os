import type { Route } from "./+types/community.gallery.albums";
import { searchAlbums } from "~/community/lib/gallery-albums.server";
import { requireGalleryViewer } from "~/community/lib/gallery.server";

// GET /community/gallery/albums?q= — album titles for the composer's combobox.
export async function loader({ request }: Route.LoaderArgs) {
  const viewer = await requireGalleryViewer(request);
  const q = new URL(request.url).searchParams.get("q") ?? "";
  return { albums: await searchAlbums(viewer, q) };
}
