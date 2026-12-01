import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  resolveGuestLink: vi.fn(),
  resolveGuestOwner: vi.fn(),
  viewerFrom: vi.fn(),
  bookingFlagOn: vi.fn(),
  findBookingByToken: vi.fn(),
  listPublicLinks: vi.fn(),
}));

vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/booking/lib/route-helpers.server", () => ({
  resolveGuestLink: h.resolveGuestLink,
  resolveGuestOwner: h.resolveGuestOwner,
  viewerFrom: h.viewerFrom,
  bookingFlagOn: h.bookingFlagOn,
  hostContact: () => ({ name: "Ada Lovelace", email: "ada@example.edu", bookingPageUrl: "https://x.test/book/ada" }),
}));
vi.mock("~/booking/lib/booking.server", () => ({
  findBookingByToken: h.findBookingByToken,
  toManageView: (b: { id: string }) => ({ bookingId: b.id }),
}));
vi.mock("~/booking/lib/links.server", () => ({
  listPublicLinks: h.listPublicLinks,
  ownerName: (o: { firstName: string; lastName: string }) => `${o.firstName} ${o.lastName}`,
  toPublicLinkView: (l: { slug: string; title: string }) => ({ slug: l.slug, title: l.title }),
}));

import { loadHostPage, loadLinkPage, loadManagePage } from "~/booking/lib/guest-page.server";

const req = new Request("https://x.test/book/ada/general");
const row = (extra = {}) => ({ slug: "general", title: "General", pausedAt: null, owner: {}, ...extra });

beforeEach(() => {
  vi.clearAllMocks();
  h.viewerFrom.mockResolvedValue(null);
});

describe("loadLinkPage", () => {
  it("returns null (a 404) when the flag is off or the link is missing", async () => {
    h.resolveGuestLink.mockResolvedValue({ ok: false, response: new Response(null, { status: 404 }) });
    expect(await loadLinkPage(req, "ada", "general")).toBeNull();
    expect(h.resolveGuestLink).toHaveBeenCalledWith(req, "ada", "general", { allowPaused: true });
  });

  it("returns the link and a signed-out viewer", async () => {
    h.resolveGuestLink.mockResolvedValue({ ok: true, link: row(), renamedFrom: null });
    expect(await loadLinkPage(req, "ada", "general")).toEqual({
      kind: "ready",
      link: { slug: "general", title: "General" },
      viewer: { signedIn: false, isMember: false, name: null, email: null },
    });
  });

  it("returns the signed-in viewer for a members-only visit", async () => {
    h.resolveGuestLink.mockResolvedValue({ ok: true, link: row(), renamedFrom: null });
    h.viewerFrom.mockResolvedValue({ userId: "u", name: "Katherine Johnson", email: "kj@example.edu", isMember: true });
    const data = await loadLinkPage(req, "ada", "general");
    expect(data).toMatchObject({ kind: "ready", viewer: { signedIn: true, isMember: true, name: "Katherine Johnson" } });
  });

  it("redirects an old slug to the current one", async () => {
    h.resolveGuestLink.mockResolvedValue({ ok: true, link: row({ slug: "intro" }), renamedFrom: "general" });
    expect(await loadLinkPage(req, "ada", "general")).toEqual({ kind: "redirect", to: "/book/ada/intro" });
  });

  it("returns the unavailable state with host contact for a paused link, without reading the viewer", async () => {
    h.resolveGuestLink.mockResolvedValue({ ok: true, link: row({ pausedAt: new Date() }), renamedFrom: null });
    const data = await loadLinkPage(req, "ada", "general");
    expect(data).toMatchObject({ kind: "paused", host: { email: "ada@example.edu" } });
    expect(h.viewerFrom).not.toHaveBeenCalled();
  });
});

describe("loadHostPage", () => {
  it("is null when the flag is off for the host", async () => {
    h.resolveGuestOwner.mockResolvedValue(null);
    expect(await loadHostPage(req, "ada")).toBeNull();
  });

  it("returns the host and the listed links", async () => {
    h.resolveGuestOwner.mockResolvedValue({ id: "u" });
    h.listPublicLinks.mockResolvedValue({ host: { firstName: "Ada", lastName: "Lovelace", photoUrl: null }, links: [{ id: "l" }] });
    expect(await loadHostPage(req, "ada")).toEqual({ host: { name: "Ada Lovelace", photoUrl: null }, links: [{ id: "l" }] });
  });
});

describe("loadManagePage", () => {
  it("is null for an unknown token or when the owner's flag is off", async () => {
    h.findBookingByToken.mockResolvedValue(null);
    expect(await loadManagePage(req, "t")).toBeNull();
    h.findBookingByToken.mockResolvedValue({ id: "b1", link: { ownerId: "u" } });
    h.bookingFlagOn.mockResolvedValue(false);
    expect(await loadManagePage(req, "t")).toBeNull();
  });

  it("returns the manage view", async () => {
    h.findBookingByToken.mockResolvedValue({ id: "b1", link: { ownerId: "u" } });
    h.bookingFlagOn.mockResolvedValue(true);
    expect(await loadManagePage(req, "t")).toEqual({ bookingId: "b1" });
  });
});
