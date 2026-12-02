import {
  hostContact,
  resolveGuestLink,
  resolveGuestOwner,
  viewerFrom,
  bookingFlagOn,
} from "~/booking/lib/route-helpers.server";
import { findBookingByToken, toManageView } from "~/booking/lib/booking.server";
import { listPublicLinks, ownerName, toPublicLinkView } from "~/booking/lib/links.server";
import type { GuestViewer, HostContact } from "~/booking/lib/guest-types";
import type { ManageView, PublicLinkView } from "~/booking/lib/types";

export type LinkPageData =
  | { kind: "redirect"; to: string }
  | { kind: "ready"; link: PublicLinkView; viewer: GuestViewer }
  | { kind: "paused"; link: PublicLinkView; host: HostContact };

export async function loadLinkPage(request: Request, handle: string, slug: string): Promise<LinkPageData | null> {
  const resolved = await resolveGuestLink(request, handle, slug, { allowPaused: true });
  if (!resolved.ok) return null;
  const link = toPublicLinkView(resolved.link, resolved.link.owner);
  if (resolved.renamedFrom) return { kind: "redirect", to: `/book/${handle}/${link.slug}` };
  if (resolved.link.pausedAt) return { kind: "paused", link, host: hostContact(resolved.link) };
  const viewer = await viewerFrom(request);
  return {
    kind: "ready",
    link,
    viewer: {
      signedIn: viewer !== null,
      isMember: viewer?.isMember ?? false,
      name: viewer?.name ?? null,
      email: viewer?.email ?? null,
    },
  };
}

export type HostPageData = {
  host: { name: string; photoUrl: string | null };
  links: PublicLinkView[];
};

export async function loadHostPage(request: Request, handle: string): Promise<HostPageData | null> {
  const owner = await resolveGuestOwner(request, handle);
  if (!owner) return null;
  const page = await listPublicLinks(handle);
  if (!page) return null;
  return { host: { name: ownerName(page.host), photoUrl: page.host.photoUrl }, links: page.links };
}

export async function loadManagePage(request: Request, token: string): Promise<ManageView | null> {
  const booking = await findBookingByToken(token);
  if (!booking || !(await bookingFlagOn(booking.link.ownerId, request))) return null;
  return toManageView(booking);
}
