import type { Route } from "./+types/community.gallery.albums";
import { searchAlbums } from "~/community/lib/gallery-albums.server";
import { requireGalleryViewer } from "~/community/lib/gallery.server";

export async function loader({ request }: Route.LoaderArgs) {
  const viewer = await requireGalleryViewer(request);
  const q = new URL(request.url).searchParams.get("q") ?? "";
  return { albums: await searchAlbums(viewer, q) };
}
