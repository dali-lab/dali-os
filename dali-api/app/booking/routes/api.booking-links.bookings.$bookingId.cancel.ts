import type { Route } from "./+types/api.booking-links.bookings.$bookingId.cancel";
import { handlePreflight } from "~/lib/cors";
import { cancelBookingByHost } from "~/booking/lib/booking.server";
import { hostCancelSchema } from "~/booking/lib/schemas";
import { parseBody, reply, replyError, requireHost } from "~/booking/lib/route-helpers.server";
import type { ManageView } from "~/booking/lib/types";

export type HostCancelResponse = { ok: true; booking: ManageView };

export async function action({ request, params }: Route.ActionArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;
  if (request.method !== "POST") return reply(request, { error: "Method not allowed" }, 405);
  const host = await requireHost(request);
  if (!host.ok) return host.response;
  const body = await parseBody(request, hostCancelSchema);
  if (body instanceof Response) return body;
  const result = await cancelBookingByHost({ hostId: host.userId, bookingId: params.bookingId!, note: body.note });
  if (!result.ok) return replyError(request, result.error);
  return reply(request, { ok: true, booking: result.booking } satisfies HostCancelResponse);
}
