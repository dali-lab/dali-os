import type { Route } from "./+types/api.booking-links.bookings";
import { handlePreflight } from "~/lib/cors";
import { listHostBookings, type HostBookingView } from "~/booking/lib/booking.server";
import { reply, requireHost } from "~/booking/lib/route-helpers.server";

export type HostBookingsResponse = { bookings: HostBookingView[] };

export async function loader({ request }: Route.LoaderArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;
  const host = await requireHost(request);
  if (!host.ok) return host.response;
  const url = new URL(request.url);
  const bookings = await listHostBookings(host.userId, {
    linkId: url.searchParams.get("linkId") ?? undefined,
    includePast: url.searchParams.get("past") === "1",
    includeCancelled: url.searchParams.get("cancelled") === "1",
  });
  return reply(request, { bookings } satisfies HostBookingsResponse);
}
