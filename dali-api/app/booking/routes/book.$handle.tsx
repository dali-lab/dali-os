import { Link, useLoaderData } from "react-router";
import type { Route } from "./+types/book.$handle";
import { loadHostPage } from "~/booking/lib/guest-page.server";
import { GuestNotFound } from "~/booking/components/guest/GuestNotFound";
import { ArtTiles } from "~/booking/components/guest/ArtTiles";
import { HostAvatar } from "~/booking/components/guest/GuestShell";
import { linkArt } from "~/lib/link-art";
import { linkSummary } from "~/booking/lib/guest-time";

export async function loader({ request, params }: Route.LoaderArgs) {
  const page = await loadHostPage(request, params.handle!);
  if (!page) throw new Response("Not found", { status: 404 });
  return { ...page, handle: params.handle! };
}

export const meta: Route.MetaFunction = ({ data }) => [
  { title: data ? `Book time with ${data.host.name}` : "Booking page" },
  { property: "og:title", content: data ? `Book time with ${data.host.name}` : "Booking page" },
  { name: "robots", content: "noindex" },
];

export default function HostBookingPage() {
  const { host, links, handle } = useLoaderData<typeof loader>();
  return (
    <div className="guest-page min-h-screen bg-guest-bg font-os text-os-fg">
      <div className="mx-auto flex max-w-[640px] flex-col gap-8 px-5 py-14">
        <img src="/logo-blue.svg" alt="DALI Lab" className="h-[42px] w-[112px] object-contain object-left dark:hidden" />
        <img src="/logo-white.svg" alt="DALI Lab" className="hidden h-[42px] w-[112px] object-contain object-left dark:block" />
        <div className="flex items-center gap-3">
          <HostAvatar name={host.name} photoUrl={host.photoUrl} />
          <h1 className="font-heading text-[32px] font-bold leading-9 text-guest-ink">{host.name}</h1>
        </div>
        {links.length === 0 ? (
          <p className="text-sm text-os-grey">{host.name.split(" ")[0]} has no open booking links right now.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {links.map((link) => (
              <li key={link.id}>
                <Link
                  to={`/book/${handle}/${link.slug}`}
                  className="flex items-center gap-3.5 rounded-xl border border-os-container px-4 py-3.5 hover:border-os-container-hi"
                >
                  <ArtTiles tiles={linkArt(link.id, link.artSalt).icon} cols={2} rows={2} cell={18} className="rounded-lg" />
                  <span className="flex min-w-0 flex-col">
                    <span className="text-[15px] font-bold leading-5 text-guest-ink">{link.title}</span>
                    <span className="text-[13px] leading-[18px] text-os-grey">{linkSummary(link)}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export function ErrorBoundary() {
  return <GuestNotFound />;
}
