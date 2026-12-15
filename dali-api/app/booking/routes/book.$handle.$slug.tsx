import { redirect, useLoaderData, useLocation } from "react-router";
import type { Route } from "./+types/book.$handle.$slug";
import { loadLinkPage } from "~/booking/lib/guest-page.server";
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
  return [
    { title: `${link.title} with ${link.host.name}` },
    { name: "description", content: description },
    { property: "og:title", content: `${link.title} with ${link.host.name}` },
    { property: "og:description", content: description },
    { property: "og:type", content: "website" },
    { property: "og:image", content: data.imageUrl },
    { property: "og:image:width", content: "1200" },
    { property: "og:image:height", content: "630" },
    { name: "twitter:card", content: "summary_large_image" },
    { name: "robots", content: "noindex" },
  ];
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
