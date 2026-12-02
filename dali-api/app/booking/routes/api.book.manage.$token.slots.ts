import type { Route } from "./+types/api.book.manage.$token.slots";
import { handlePreflight, withCors } from "~/lib/cors";
import { checkRateLimit } from "~/lib/rate-limit";
import { findBookingByToken } from "~/booking/lib/booking.server";
import { loadSlots, type SlotLinkRow } from "~/booking/lib/slots.server";
import { slotsQuerySchema } from "~/booking/lib/schemas";
import { bookingFlagOn, clientIp, replyError, reply } from "~/booking/lib/route-helpers.server";
import { MAX_RANGE_DAYS, type SlotsResponse } from "~/booking/lib/types";

export async function loader({ request, params }: Route.LoaderArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;
  const limited = checkRateLimit(request, { max: 120, windowMs: 60_000 }, `booking-slots:${clientIp(request)}`);
  if (limited) return withCors(request, limited);
  const booking = await findBookingByToken(params.token!);
  if (!booking || !(await bookingFlagOn(booking.link.ownerId, request))) return replyError(request, "not_found");
  if (booking.link.deletedAt || booking.link.pausedAt || booking.status !== "Confirmed") {
    return replyError(request, booking.link.deletedAt ? "not_found" : booking.status === "Cancelled" ? "already_cancelled" : "paused");
  }
  const parsed = slotsQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) return replyError(request, "invalid");
  const from = new Date(parsed.data.from);
  const to = new Date(parsed.data.to);
  if (!(to.getTime() > from.getTime()) || to.getTime() - from.getTime() > MAX_RANGE_DAYS * 86_400_000) {
    return replyError(request, "invalid");
  }
  const result = await loadSlots(booking.link as unknown as SlotLinkRow, {
    durationMin: booking.durationMinutes,
    rangeStart: from,
    rangeEnd: to,
    excludeBookingId: booking.id,
  });
  const hasOpen = result.slots.some((s) => !s.full);
  return reply(request, { ...result, reason: hasOpen ? null : "no_times" } satisfies SlotsResponse);
}
