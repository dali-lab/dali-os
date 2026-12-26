import type { GuestViewer } from "~/booking/lib/guest-types";
import type { ManageView, PublicLinkView, Slot } from "~/booking/lib/types";

export const link: PublicLinkView = {
  id: "link-1",
  slug: "general",
  title: "General meeting",
  description: "Project questions and design feedback.",
  kind: "OneOnOne",
  durations: [15, 30],
  seats: 1,
  locationKind: "Meet",
  locationText: null,
  audience: "AnyoneWithLink",
  maxDaysAhead: 60,
  artSalt: null,
  host: { id: "u1", handle: "ada", name: "Ada Lovelace", photoUrl: null, timezone: "UTC" },
  bookingPageUrl: "https://example.test/book/ada/general",
};

export const officeHoursLink: PublicLinkView = { ...link, kind: "OfficeHours", seats: 4, title: "Design office hours" };

export function futureSlots(overrides: Partial<Slot>[] = []): Slot[] {
  const base = new Date();
  base.setUTCDate(base.getUTCDate() + 2);
  base.setUTCHours(0, 0, 0, 0);
  return [10, 11, 12].map((hour, i) => ({
    start: new Date(base.getTime() + hour * 3_600_000).toISOString(),
    end: new Date(base.getTime() + hour * 3_600_000 + 1_800_000).toISOString(),
    seatsLeft: 1,
    full: false,
    ...overrides[i],
  }));
}

export function manageView(overrides: Partial<ManageView> = {}): ManageView {
  const start = new Date(Date.now() + 3 * 86_400_000);
  start.setUTCHours(15, 0, 0, 0);
  return {
    bookingId: "b1",
    status: "Confirmed",
    start: start.toISOString(),
    end: new Date(start.getTime() + 1_800_000).toISOString(),
    durationMin: 30,
    guestName: "Grace Hopper",
    timezone: "UTC",
    link,
    meetingUrl: "https://meet.example.test/abc",
    location: null,
    cancelledBy: null,
    canReschedule: true,
    ...overrides,
  };
}

export const anonymous: GuestViewer = { signedIn: false, isMember: false, name: null, email: null };
export const member: GuestViewer = { signedIn: true, isMember: true, name: "Katherine Johnson", email: "kj@example.edu" };
