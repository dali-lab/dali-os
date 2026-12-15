import type { Route } from "./+types/api.book.$handle.$slug";
import { handlePreflight } from "~/lib/cors";
import { toPublicLinkView } from "~/booking/lib/links.server";
import { reply, resolveGuestLink, viewerFrom } from "~/booking/lib/route-helpers.server";
import type { LinkPageResponse } from "~/booking/lib/types";

export async function loader({ request, params }: Route.LoaderArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;
  const resolved = await resolveGuestLink(request, params.handle!, params.slug!);
  if (!resolved.ok) return resolved.response;
  const viewer = await viewerFrom(request);
  return reply(request, {
    ok: true,
    link: toPublicLinkView(resolved.link, resolved.link.owner),
    viewer: {
      signedIn: viewer !== null,
      isMember: viewer?.isMember ?? false,
      name: viewer?.name ?? null,
      email: viewer?.email ?? null,
    },
    renamedFrom: resolved.renamedFrom,
  } satisfies LinkPageResponse);
}
