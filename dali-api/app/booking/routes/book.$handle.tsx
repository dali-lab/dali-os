import { Link, useLoaderData } from "react-router";
import type { Route } from "./+types/book.$handle";
import { loadHostPage } from "~/booking/lib/guest-page.server";
import { GuestNotFound } from "~/booking/components/guest/GuestNotFound";
import { ArtTiles } from "~/booking/components/guest/ArtTiles";
import { GuestPage, HostAvatar } from "~/booking/components/guest/GuestShell";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";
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
    <GuestPage>
      <div className="mx-auto flex max-w-[640px] flex-col gap-8 px-5 py-14">
        <img src="/logo-blue.svg" alt="DALI Lab" className="h-[42px] w-[112px] object-contain object-left dark:hidden" />
        <img src="/logo-white.svg" alt="DALI Lab" className="hidden h-[42px] w-[112px] object-contain object-left dark:block" />
        <div className="flex items-center gap-3">
          <HostAvatar name={host.name} photoUrl={host.photoUrl} />
          <h1 className="text-2xl font-bold text-foreground">{host.name}</h1>
        </div>
        {links.length === 0 ? (
          <div className="rounded-os-card border border-border bg-card">
            <EmptyState art="week-slot" title="No booking links right now">
              Links {host.name.split(" ")[0]} opens to everyone show up here.
            </EmptyState>
          </div>
        ) : (
          <ul className="flex flex-col gap-3">
            {links.map((link) => (
              <li key={link.id}>
                <Link
                  to={`/book/${handle}/${link.slug}`}
                  className="flex items-center gap-3.5 rounded-os-card border border-border px-4 py-3.5 transition-colors hover:border-os-container-hi hover:bg-os-card-hover"
                >
                  <ArtTiles tiles={linkArt(link.id, link.artSalt).icon} cols={2} rows={2} cell={18} className="rounded-lg" />
                  <span className="flex min-w-0 flex-col">
                    <span className="text-base font-semibold text-foreground">{link.title}</span>
                    <span className="text-sm text-muted-foreground">{linkSummary(link)}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </GuestPage>
  );
}

export function ErrorBoundary() {
  return <GuestNotFound />;
}
