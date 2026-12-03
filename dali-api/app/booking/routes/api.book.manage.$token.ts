import type { Route } from "./+types/api.book.manage.$token";
import { handlePreflight } from "~/lib/cors";
import { cancelBookingByGuest, findBookingByToken, rescheduleBooking, toManageView } from "~/booking/lib/booking.server";
import { manageActionSchema } from "~/booking/lib/schemas";
import { bookingFlagOn, parseBody, reply, replyError } from "~/booking/lib/route-helpers.server";
import type { ManageView } from "~/booking/lib/types";

export type ManageResponse = { ok: true; booking: ManageView };

export async function loader({ request, params }: Route.LoaderArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;
  const booking = await findBookingByToken(params.token!);
  if (!booking || !(await bookingFlagOn(booking.link.ownerId, request))) return replyError(request, "not_found");
  return reply(request, { ok: true, booking: toManageView(booking) } satisfies ManageResponse);
}

export async function action({ request, params }: Route.ActionArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;
  if (request.method !== "POST") return reply(request, { error: "Method not allowed" }, 405);
  const existing = await findBookingByToken(params.token!);
  if (!existing || !(await bookingFlagOn(existing.link.ownerId, request))) return replyError(request, "not_found");
  const body = await parseBody(request, manageActionSchema);
  if (body instanceof Response) return body;
  const result =
    body.action === "reschedule"
      ? await rescheduleBooking({ token: params.token!, start: body.start })
      : await cancelBookingByGuest({ token: params.token!, note: body.note });
  if (!result.ok) return replyError(request, result.error);
  return reply(request, { ok: true, booking: result.booking } satisfies ManageResponse);
}
