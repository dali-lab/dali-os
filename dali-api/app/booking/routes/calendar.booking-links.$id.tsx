import { useLoaderData } from "react-router";
import type { Route } from "./+types/calendar.booking-links.$id";
import { getHostLinkView } from "~/booking/lib/links.server";
import { loadEditorContext, requireHostPage } from "~/booking/lib/host-page.server";
import { LinkEditor } from "~/booking/components/LinkEditor";

export const handle = {
  fitViewport: true,
  breadcrumbTrail: (data: unknown) => [
    { label: "Calendar", to: "/calendar" },
    { label: "Booking links", to: "/calendar/booking-links" },
    { label: (data as { link?: { title?: string } } | undefined)?.link?.title || "Link" },
  ],
};

export const meta: Route.MetaFunction = () => [{ title: "Booking link · DALI OS" }];

export async function loader({ request, params }: Route.LoaderArgs) {
  const userId = await requireHostPage(request);
  const [link, context] = await Promise.all([getHostLinkView(userId, params.id), loadEditorContext(userId)]);
  if (!link) throw new Response("Not found", { status: 404 });
  return { link, ...context };
}

export default function EditBookingLinkRoute() {
  const { link, ...context } = useLoaderData<typeof loader>();
  return <LinkEditor link={link} {...context} />;
}
