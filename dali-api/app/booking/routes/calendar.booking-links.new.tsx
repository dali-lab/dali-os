import { useLoaderData } from "react-router";
import type { Route } from "./+types/calendar.booking-links.new";
import { loadEditorContext, requireHostPage } from "~/booking/lib/host-page.server";
import { LinkEditor } from "~/booking/components/LinkEditor";

export const handle = {
  fitViewport: true,
  breadcrumbTrail: () => [
    { label: "Calendar", to: "/calendar" },
    { label: "Booking links", to: "/calendar/booking-links" },
    { label: "New booking link" },
  ],
};

export const meta: Route.MetaFunction = () => [{ title: "New booking link · DALI OS" }];

export async function loader({ request }: Route.LoaderArgs) {
  const userId = await requireHostPage(request);
  return loadEditorContext(userId);
}

export default function NewBookingLinkRoute() {
  const data = useLoaderData<typeof loader>();
  return <LinkEditor link={null} {...data} />;
}
