import type { Route } from "./+types/api.booking-links.$id.actions";
import { handlePreflight } from "~/lib/cors";
import { duplicateLink, setLinkPaused } from "~/booking/lib/links.server";
import { linkActionSchema } from "~/booking/lib/schemas";
import { parseBody, reply, replyError, requireHost } from "~/booking/lib/route-helpers.server";
import type { HostLinkView } from "~/booking/lib/types";

export type LinkActionResponse = { ok: true; link: HostLinkView };

export async function action({ request, params }: Route.ActionArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;
  if (request.method !== "POST") return reply(request, { error: "Method not allowed" }, 405);
  const host = await requireHost(request);
  if (!host.ok) return host.response;
  const body = await parseBody(request, linkActionSchema);
  if (body instanceof Response) return body;

  if (body.action === "duplicate") {
    const result = await duplicateLink(host.userId, params.id!);
    if (!result) return replyError(request, "not_found");
    if (!result.ok) return reply(request, { ok: false, ...result.failure }, 400);
    return reply(request, { ok: true, link: result.link } satisfies LinkActionResponse, 201);
  }
  const link = await setLinkPaused(host.userId, params.id!, body.action === "pause");
  if (!link) return replyError(request, "not_found");
  return reply(request, { ok: true, link } satisfies LinkActionResponse);
}
