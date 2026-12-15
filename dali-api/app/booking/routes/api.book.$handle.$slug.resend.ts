import type { Route } from "./+types/api.book.$handle.$slug.resend";
import { handlePreflight } from "~/lib/cors";
import { resendCode } from "~/booking/lib/booking.server";
import { resendRequestSchema } from "~/booking/lib/schemas";
import { parseBody, reply, replyError, resolveGuestLink } from "~/booking/lib/route-helpers.server";

export async function action({ request, params }: Route.ActionArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;
  if (request.method !== "POST") return reply(request, { error: "Method not allowed" }, 405);
  const resolved = await resolveGuestLink(request, params.handle!, params.slug!);
  if (!resolved.ok) return resolved.response;
  const body = await parseBody(request, resendRequestSchema);
  if (body instanceof Response) return body;
  const result = await resendCode({ bookingId: body.bookingId });
  if (!result.ok) return replyError(request, result.error);
  return reply(request, { ok: true });
}
