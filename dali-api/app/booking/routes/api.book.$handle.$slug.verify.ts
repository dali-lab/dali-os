import type { Route } from "./+types/api.book.$handle.$slug.verify";
import { handlePreflight } from "~/lib/cors";
import { verifyAndConfirm } from "~/booking/lib/booking.server";
import { verifyRequestSchema } from "~/booking/lib/schemas";
import { parseBody, reply, replyError, resolveGuestLink } from "~/booking/lib/route-helpers.server";

export async function action({ request, params }: Route.ActionArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;
  if (request.method !== "POST") return reply(request, { error: "Method not allowed" }, 405);
  const resolved = await resolveGuestLink(request, params.handle!, params.slug!);
  if (!resolved.ok) return resolved.response;
  const body = await parseBody(request, verifyRequestSchema);
  if (body instanceof Response) return body;
  const result = await verifyAndConfirm({ bookingId: body.bookingId, code: body.code });
  if (!result.ok) {
    return replyError(request, result.error, result.attemptsLeft !== undefined ? { attemptsLeft: result.attemptsLeft } : {});
  }
  return reply(request, { ok: true, booking: result.booking, manageToken: result.manageToken });
}
