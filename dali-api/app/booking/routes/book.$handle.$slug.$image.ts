import type { Route } from "./+types/book.$handle.$slug.$image";
import { resolveGuestLink } from "~/booking/lib/route-helpers.server";
import { ownerName } from "~/booking/lib/links.server";
import { previewImageResponse } from "~/lib/preview-image/preview-image.server";
import { renderLinkImage, type LinkImageKind } from "~/booking/lib/link-image.server";

const KINDS: Record<string, LinkImageKind> = { "preview.png": "preview", "art-strip.png": "strip" };

export async function loader({ request, params }: Route.LoaderArgs) {
  const kind = KINDS[params.image!];
  if (!kind) return new Response("Not found", { status: 404 });
  const resolved = await resolveGuestLink(request, params.handle!, params.slug!, { allowPaused: true });
  if (!resolved.ok) return new Response("Not found", { status: 404 });
  const { link } = resolved;
  const png = await renderLinkImage(kind, {
    id: link.id,
    artSalt: link.artSalt,
    title: link.title,
    hostName: ownerName(link.owner),
  });
  return previewImageResponse(png, 86400);
}
