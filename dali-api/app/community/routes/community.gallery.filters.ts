import type { Route } from "./+types/community.gallery.filters";
import { galleryTermWindow, loadGalleryFilters, requireGalleryViewer } from "~/community/lib/gallery.server";

export async function loader({ request }: Route.LoaderArgs) {
  const viewer = await requireGalleryViewer(request);
  const url = new URL(request.url);
  return loadGalleryFilters(viewer, {
    by: url.searchParams.get("by") || null,
    term: await galleryTermWindow(url.searchParams.get("term")),
  });
}
