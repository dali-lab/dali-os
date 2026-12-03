import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  isFeatureEnabled: vi.fn(),
  getUserRoles: vi.fn(),
  bookingLink: { findMany: vi.fn() },
  user: { findUniqueOrThrow: vi.fn() },
}));

vi.mock("~/lib/db.server", () => ({ prisma: { bookingLink: h.bookingLink, user: h.user }, Prisma: {} }));
vi.mock("~/lib/roles", () => ({ getUserRoles: h.getUserRoles }));
vi.mock("~/lib/feature-flags.server", () => ({ isFeatureEnabled: h.isFeatureEnabled }));
vi.mock("~/lib/app-env", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/lib/app-env")>()),
  getFrontendUrl: () => "https://os.example.edu",
}));

import { loadSidebarBookingLinks } from "~/calendar/lib/booking-links-sidebar.server";

const request = new Request("http://localhost/calendar");

beforeEach(() => {
  vi.resetAllMocks();
  h.getUserRoles.mockResolvedValue({});
  h.isFeatureEnabled.mockResolvedValue(true);
  h.user.findUniqueOrThrow.mockResolvedValue({ id: "u1", handle: "ada" });
});

describe("loadSidebarBookingLinks", () => {
  it("returns nothing and skips the query when the flag is off", async () => {
    h.isFeatureEnabled.mockResolvedValue(false);
    expect(await loadSidebarBookingLinks("u1", request)).toBeUndefined();
    expect(h.bookingLink.findMany).not.toHaveBeenCalled();
    expect(h.isFeatureEnabled).toHaveBeenCalledWith("booking-links", "u1", {}, request);
  });

  it("lists only the viewer's undeleted links with their public address and paused state", async () => {
    h.bookingLink.findMany.mockResolvedValue([
      { id: "l1", slug: "chat", title: "General meeting", artSalt: null, pausedAt: null },
      { id: "l2", slug: "intro", title: "Partner intro", artSalt: "s", pausedAt: new Date() },
    ]);
    const result = await loadSidebarBookingLinks("u1", request);
    expect(h.bookingLink.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { ownerId: "u1", deletedAt: null } }),
    );
    expect(result).toEqual([
      { id: "l1", title: "General meeting", artSalt: null, paused: false, url: "https://os.example.edu/book/ada/chat" },
      { id: "l2", title: "Partner intro", artSalt: "s", paused: true, url: "https://os.example.edu/book/ada/intro" },
    ]);
  });

  it("returns an empty list, not nothing, when the flag is on and there are no links", async () => {
    h.bookingLink.findMany.mockResolvedValue([]);
    expect(await loadSidebarBookingLinks("u1", request)).toEqual([]);
  });
});
