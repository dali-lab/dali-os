import { redirect, useLoaderData, useLocation } from "react-router";
import type { Route } from "./+types/book.$handle.$slug";
import { loadLinkPage } from "~/booking/lib/guest-page.server";
import { linkPreviewTags } from "~/lib/preview-image/link-preview-tags";
import { bookingPageUrl } from "~/lib/booking-urls.server";
import { BookingFlow } from "~/booking/components/guest/BookingFlow";
import { UnavailablePage } from "~/booking/components/guest/Unavailable";
import { GuestNotFound } from "~/booking/components/guest/GuestNotFound";

export async function loader({ request, params }: Route.LoaderArgs) {
  const data = await loadLinkPage(request, params.handle!, params.slug!);
  if (!data) throw new Response("Not found", { status: 404 });
  if (data.kind === "redirect") return redirect(data.to);
  return { ...data, handle: params.handle!, imageUrl: `${bookingPageUrl(params.handle!, data.link.slug)}/preview.png` };
}

export const meta: Route.MetaFunction = ({ data }) => {
  if (!data) return [{ title: "Booking link" }];
  const { link } = data;
  const description =
    link.description ?? `Pick a time with ${link.host.name}. Booking sends a calendar invite to you and ${link.host.name}.`;
  const title = `${link.title} with ${link.host.name}`;
  return linkPreviewTags({ title, description, image: { url: data.imageUrl, alt: title }, noindex: true });
};

export default function BookLinkPage() {
  const data = useLoaderData<typeof loader>();
  const { pathname } = useLocation();
  if (data.kind === "paused") return <UnavailablePage link={data.link} host={data.host} />;
  return (
    <BookingFlow
      link={data.link}
      viewer={data.viewer}
      handle={data.handle}
      signInHref={`/login?next=${encodeURIComponent(pathname)}`}
    />
  );
}

export function ErrorBoundary() {
  return <GuestNotFound />;
}
