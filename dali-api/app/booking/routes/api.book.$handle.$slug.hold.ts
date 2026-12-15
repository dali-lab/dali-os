import type { Route } from "./+types/api.book.$handle.$slug.hold";
import { handlePreflight } from "~/lib/cors";
import { holdSlot } from "~/booking/lib/booking.server";
import { holdRequestSchema } from "~/booking/lib/schemas";
import {
  clientIp,
  parseBody,
  reply,
  replyError,
  resolveGuestLink,
  viewerFrom,
} from "~/booking/lib/route-helpers.server";

export async function action({ request, params }: Route.ActionArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;
  if (request.method !== "POST") return reply(request, { error: "Method not allowed" }, 405);
  const resolved = await resolveGuestLink(request, params.handle!, params.slug!);
  if (!resolved.ok) return resolved.response;
  const body = await parseBody(request, holdRequestSchema);
  if (body instanceof Response) return body;
  const viewer = await viewerFrom(request);
  const result = await holdSlot({ link: resolved.link, request: body, viewer, ip: clientIp(request) });
  if (!result.ok) return replyError(request, result.error);
  return reply(request, result, 201);
}
