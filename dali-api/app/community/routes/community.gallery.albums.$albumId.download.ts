import type { Route } from "./+types/community.gallery.albums.$albumId.download";
import { albumZipResponse } from "~/community/lib/gallery-zip.server";
import { requireGalleryViewer } from "~/community/lib/gallery.server";
import { checkRateLimit } from "~/lib/rate-limit";
import { isS3Configured } from "~/lib/s3.server";

// GET /community/gallery/albums/:albumId/download — streams the photos the
// viewer can see as one zip.
export async function loader({ request, params }: Route.LoaderArgs) {
  const viewer = await requireGalleryViewer(request);
  const limited = checkRateLimit(request, { max: 3, windowMs: 3_600_000 }, `gallery-zip:${viewer.id}`);
  if (limited) return limited;
  if (!isS3Configured()) throw new Response("File storage is not configured", { status: 503 });
  const zip = await albumZipResponse(viewer, params.albumId);
  if (!zip) throw new Response("Not found", { status: 404 });
  return zip;
}
