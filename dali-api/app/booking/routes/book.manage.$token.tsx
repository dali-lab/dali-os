import { useLoaderData } from "react-router";
import type { Route } from "./+types/book.manage.$token";
import { loadManagePage } from "~/booking/lib/guest-page.server";
import { ManageBooking } from "~/booking/components/guest/ManageBooking";
import { GuestNotFound } from "~/booking/components/guest/GuestNotFound";

export async function loader({ request, params }: Route.LoaderArgs) {
  const booking = await loadManagePage(request, params.token!);
  if (!booking) throw new Response("Not found", { status: 404 });
  return { booking, token: params.token! };
}

export const meta: Route.MetaFunction = () => [
  { title: "Your booking" },
  { name: "robots", content: "noindex" },
  { name: "referrer", content: "no-referrer" },
];

export default function ManageBookingPage() {
  const { booking, token } = useLoaderData<typeof loader>();
  return <ManageBooking token={token} initial={booking} />;
}

export function ErrorBoundary() {
  return <GuestNotFound />;
}
