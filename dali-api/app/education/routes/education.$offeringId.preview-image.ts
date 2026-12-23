import type { Route } from "./+types/education.$offeringId.preview-image";
import { renderOfferingPreview } from "~/education/lib/offering-preview.server";
import { previewImageResponse } from "~/lib/preview-image/preview-image.server";

export async function loader({ params }: Route.LoaderArgs) {
  const png = await renderOfferingPreview(params.offeringId);
  return png === undefined ? new Response("Not found", { status: 404 }) : previewImageResponse(png, 300);
}
