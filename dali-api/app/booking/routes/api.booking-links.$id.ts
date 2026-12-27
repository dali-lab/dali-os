import type { Route } from "./+types/api.booking-links.$id";
import { handlePreflight } from "~/lib/cors";
import { getHostLinkView, updateLink } from "~/booking/lib/links.server";
import { deleteLink } from "~/booking/lib/booking.server";
import { deleteLinkSchema, hostLinkUpdateSchema } from "~/booking/lib/schemas";
import { parseBody, reply, replyError, requireHost } from "~/booking/lib/route-helpers.server";
import type { HostLinkView } from "~/booking/lib/types";

export type LinkResponse = { ok: true; link: HostLinkView };
export type DeleteLinkResponse = { ok: true; cancelled: number };

export async function loader({ request, params }: Route.LoaderArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;
  const host = await requireHost(request);
  if (!host.ok) return host.response;
  const link = await getHostLinkView(host.userId, params.id!);
  if (!link) return replyError(request, "not_found");
  return reply(request, { ok: true, link } satisfies LinkResponse);
}

export async function action({ request, params }: Route.ActionArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;
  const host = await requireHost(request);
  if (!host.ok) return host.response;

  if (request.method === "PATCH") {
    const body = await parseBody(request, hostLinkUpdateSchema);
    if (body instanceof Response) return body;
    const result = await updateLink(host.userId, params.id!, body);
    if (!result) return replyError(request, "not_found");
    if (!result.ok) return reply(request, { ok: false, ...result.failure }, 400);
    return reply(request, { ok: true, link: result.link } satisfies LinkResponse);
  }

  if (request.method === "DELETE") {
    const body = await parseBody(request, deleteLinkSchema);
    if (body instanceof Response) return body;
    const result = await deleteLink({
      ownerId: host.userId,
      linkId: params.id!,
      upcoming: body.upcoming,
      note: body.note,
    });
    if (!result.ok) return replyError(request, "not_found");
    return reply(request, { ok: true, cancelled: result.cancelled } satisfies DeleteLinkResponse);
  }

  return reply(request, { error: "Method not allowed" }, 405);
}
