import { useLoaderData } from "react-router";
import type { Route } from "./+types/calendar.booking-links";
import { prisma } from "~/lib/db.server";
import { zoneLabel } from "~/lib/timezone";
import { getFrontendUrl } from "~/lib/app-env";
import { listHostBookings } from "~/booking/lib/booking.server";
import { requireHostPage } from "~/booking/lib/host-page.server";
import { listHostLinks, ownerPath } from "~/booking/lib/links.server";
import { loadHostTimezone, loadWorkingHours } from "~/booking/lib/slots.server";
import { summarizeWindows } from "~/booking/lib/host-ui";
import { BookingLinksPage, type BookingLinksPageData } from "~/booking/components/BookingLinksPage";

export const handle = {
  breadcrumbTrail: () => [{ label: "Calendar", to: "/calendar" }, { label: "Booking links" }],
};

export const meta: Route.MetaFunction = () => [{ title: "Booking links · DALI OS" }];

const WEEK_MS = 7 * 24 * 60 * 60_000;

export async function loader({ request }: Route.LoaderArgs): Promise<BookingLinksPageData> {
  const userId = await requireHostPage(request);
  const filterLinkId = new URL(request.url).searchParams.get("link");
  const now = new Date();
  const [links, owner, timezone, hours, bookings] = await Promise.all([
    listHostLinks(userId),
    prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { id: true, handle: true } }),
    loadHostTimezone(userId),
    loadWorkingHours({ ownerId: userId, useWorkingHours: true, windows: [] }),
    listHostBookings(userId, { linkId: filterLinkId ?? undefined, now }),
  ]);
  const horizon = now.getTime() + WEEK_MS;
  return {
    links,
    bookings: filterLinkId ? bookings : bookings.filter((b) => new Date(b.start).getTime() < horizon),
    filterLinkId,
    bookingPageUrl: `${getFrontendUrl()}/book/${ownerPath(owner)}`,
    hoursSummary: summarizeWindows(hours, zoneLabel(now, timezone)),
    timezone,
  };
}

export default function BookingLinksRoute() {
  const data = useLoaderData<typeof loader>();
  return <BookingLinksPage data={data} />;
}
