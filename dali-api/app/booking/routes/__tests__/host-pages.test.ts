import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  requireAuth: vi.fn(),
  isFeatureEnabled: vi.fn(),
  getUserRoles: vi.fn(),
  user: { findUniqueOrThrow: vi.fn() },
  userCalendarLink: { findMany: vi.fn() },
  listHostLinks: vi.fn(),
  getHostLinkView: vi.fn(),
  listHostBookings: vi.fn(),
  loadHostTimezone: vi.fn(),
  loadWorkingHours: vi.fn(),
  calendarCoverage: vi.fn(),
}));

vi.mock("~/lib/db.server", () => ({ prisma: { user: h.user, userCalendarLink: h.userCalendarLink }, Prisma: {} }));
vi.mock("~/lib/auth", () => ({ requireAuth: h.requireAuth, unauthorized: vi.fn() }));
vi.mock("~/lib/roles", () => ({ getUserRoles: h.getUserRoles }));
vi.mock("~/lib/feature-flags.server", () => ({ isFeatureEnabled: h.isFeatureEnabled }));
vi.mock("~/lib/app-env", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/lib/app-env")>()),
  getFrontendUrl: () => "https://os.example.edu",
}));
vi.mock("~/booking/lib/links.server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/booking/lib/links.server")>()),
  listHostLinks: h.listHostLinks,
  getHostLinkView: h.getHostLinkView,
}));
vi.mock("~/booking/lib/booking.server", () => ({ listHostBookings: h.listHostBookings }));
vi.mock("~/booking/lib/slots.server", () => ({
  loadHostTimezone: h.loadHostTimezone,
  loadWorkingHours: h.loadWorkingHours,
  calendarCoverage: h.calendarCoverage,
  loadHostBusy: async () => [],
}));

import { loader as listLoader } from "~/booking/routes/calendar.booking-links";
import { loader as newLoader } from "~/booking/routes/calendar.booking-links.new";
import { loader as editLoader } from "~/booking/routes/calendar.booking-links.$id";

const call = (loader: (a: never) => unknown, url = "http://localhost/calendar/booking-links", params: Record<string, string> = {}) =>
  loader({ request: new Request(url), params, context: {} } as never) as Promise<any>;

const caught = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return e as Response;
  }
  throw new Error("expected a throw");
};

const hours = [1, 2, 3, 4, 5].map((dayOfWeek) => ({ dayOfWeek, enabled: true, startMinute: 540, endMinute: 1020 }));
const soon = new Date(Date.now() + 2 * 86_400_000).toISOString();
const later = new Date(Date.now() + 20 * 86_400_000).toISOString();
const booking = (id: string, start: string) => ({
  id,
  linkId: "l1",
  linkTitle: "General meeting",
  start,
  end: start,
  guestName: "Grace",
  guestEmail: "grace@example.org",
  scheduledMeetingId: null,
});

beforeEach(() => {
  vi.resetAllMocks();
  h.requireAuth.mockResolvedValue({ ok: true, user: { sub: "u1" } });
  h.getUserRoles.mockResolvedValue({});
  h.isFeatureEnabled.mockResolvedValue(true);
  h.user.findUniqueOrThrow.mockResolvedValue({
    id: "u1",
    handle: "ada",
    firstName: "Ada",
    lastName: "Lovelace",
    photoUrl: null,
  });
  h.userCalendarLink.findMany.mockResolvedValue([{ externalEmail: "ada@example.edu" }]);
  h.loadHostTimezone.mockResolvedValue("America/New_York");
  h.loadWorkingHours.mockResolvedValue(hours);
  h.calendarCoverage.mockResolvedValue({ connected: true, syncError: false });
  h.listHostLinks.mockResolvedValue([{ id: "l1", title: "General meeting" }]);
  h.listHostBookings.mockResolvedValue([]);
});

describe.each([
  ["list", listLoader],
  ["new", newLoader],
  ["edit", editLoader],
])("%s page access", (_name, loader) => {
  it("returns 404 when the flag is off for the viewer", async () => {
    h.isFeatureEnabled.mockResolvedValue(false);
    const res = await caught(call(loader as never, undefined, { id: "l1" }));
    expect(res).toBeInstanceOf(Response);
    expect(res.status).toBe(404);
    expect(h.isFeatureEnabled).toHaveBeenCalledWith("booking-links", "u1", {}, expect.any(Request));
  });

  it("redirects an unauthenticated visitor to login", async () => {
    h.requireAuth.mockResolvedValue({ ok: false, response: new Response(null, { status: 401 }) });
    const res = await caught(call(loader as never, "http://localhost/calendar/booking-links", { id: "l1" }));
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toContain("/login");
  });
});

describe("list loader", () => {
  it("returns the member's links, the booking page address and the working hours line", async () => {
    const data = await call(listLoader);
    expect(h.listHostLinks).toHaveBeenCalledWith("u1");
    expect(data.links).toEqual([{ id: "l1", title: "General meeting" }]);
    expect(data.bookingPageUrl).toBe("https://os.example.edu/book/ada");
    expect(data.hoursSummary).toMatch(/^Mon to Fri, 9 AM to 5 PM/);
    expect(data.timezone).toBe("America/New_York");
    expect(data.filterLinkId).toBeNull();
  });

  it("falls back to the member id when there is no handle", async () => {
    h.user.findUniqueOrThrow.mockResolvedValue({ id: "u1", handle: null });
    expect((await call(listLoader)).bookingPageUrl).toBe("https://os.example.edu/book/u1");
  });

  it("limits the bookings section to the next 7 days", async () => {
    h.listHostBookings.mockResolvedValue([booking("b1", soon), booking("b2", later)]);
    const data = await call(listLoader);
    expect(data.bookings.map((b: { id: string }) => b.id)).toEqual(["b1"]);
  });

  it("shows every upcoming booking for one link when filtered, scoped to the owner", async () => {
    h.listHostBookings.mockResolvedValue([booking("b1", soon), booking("b2", later)]);
    const data = await call(listLoader, "http://localhost/calendar/booking-links?link=l1");
    expect(h.listHostBookings).toHaveBeenCalledWith("u1", expect.objectContaining({ linkId: "l1" }));
    expect(data.bookings).toHaveLength(2);
    expect(data.filterLinkId).toBe("l1");
  });
});

describe("new loader", () => {
  it("returns the editor context for the viewer", async () => {
    const data = await call(newLoader);
    expect(data).toMatchObject({
      hostName: "Ada Lovelace",
      handle: "ada",
      workingDays: [1, 2, 3, 4, 5],
      calendarNames: ["ada@example.edu"],
      calendar: { connected: true, syncError: false },
      timezone: "America/New_York",
    });
    expect(data.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(h.userCalendarLink.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: "u1", provider: "Google", enabled: true } }),
    );
  });
});

describe("edit loader", () => {
  it("loads only a link the viewer owns", async () => {
    h.getHostLinkView.mockResolvedValue({ id: "l1", title: "General meeting" });
    const data = await call(editLoader, undefined, { id: "l1" });
    expect(h.getHostLinkView).toHaveBeenCalledWith("u1", "l1");
    expect(data.link).toEqual({ id: "l1", title: "General meeting" });
    expect(data.handle).toBe("ada");
  });

  it("returns 404 for a link that is missing or belongs to someone else", async () => {
    h.getHostLinkView.mockResolvedValue(null);
    const res = await caught(call(editLoader, undefined, { id: "other" }));
    expect(res.status).toBe(404);
  });
});
