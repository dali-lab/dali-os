import type { Route } from "./+types/api.book.$handle";
import { handlePreflight } from "~/lib/cors";
import { listPublicLinks, ownerName } from "~/booking/lib/links.server";
import { replyError, reply, resolveGuestOwner } from "~/booking/lib/route-helpers.server";
import type { PublicLinkView } from "~/booking/lib/types";

export type HostPageResponse = { ok: true; host: { name: string; photoUrl: string | null }; links: PublicLinkView[] };

export async function loader({ request, params }: Route.LoaderArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;
  const owner = await resolveGuestOwner(request, params.handle!);
  if (!owner) return replyError(request, "not_found");
  const page = await listPublicLinks(params.handle!);
  if (!page) return replyError(request, "not_found");
  return reply(request, {
    ok: true,
    host: { name: ownerName(page.host), photoUrl: page.host.photoUrl },
    links: page.links,
  } satisfies HostPageResponse);
}
