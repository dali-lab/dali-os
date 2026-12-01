import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  requireAuth: vi.fn(),
  isFeatureEnabled: vi.fn(),
  getUserRoles: vi.fn(),
  user: { findUnique: vi.fn() },
  resolveLink: vi.fn(),
  findOwnerByHandle: vi.fn(),
  listHostLinks: vi.fn(),
  createLink: vi.fn(),
  updateLink: vi.fn(),
  getHostLinkView: vi.fn(),
  duplicateLink: vi.fn(),
  setLinkPaused: vi.fn(),
  listPublicLinks: vi.fn(),
  holdSlot: vi.fn(),
  verifyAndConfirm: vi.fn(),
  resendCode: vi.fn(),
  deleteLink: vi.fn(),
  cancelBookingByHost: vi.fn(),
  cancelBookingByGuest: vi.fn(),
  rescheduleBooking: vi.fn(),
  findBookingByToken: vi.fn(),
  listHostBookings: vi.fn(),
  loadSlots: vi.fn(),
  calendarCoverage: vi.fn(),
}));

vi.mock("~/lib/db.server", () => ({ prisma: { user: h.user }, Prisma: {} }));
vi.mock("~/lib/auth", () => ({ requireAuth: h.requireAuth, unauthorized: vi.fn() }));
vi.mock("~/lib/roles", () => ({ getUserRoles: h.getUserRoles }));
vi.mock("~/lib/feature-flags.server", () => ({ isFeatureEnabled: h.isFeatureEnabled }));
vi.mock("~/booking/lib/links.server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/booking/lib/links.server")>()),
  resolveLink: h.resolveLink,
  findOwnerByHandle: h.findOwnerByHandle,
  listHostLinks: h.listHostLinks,
  createLink: h.createLink,
  updateLink: h.updateLink,
  getHostLinkView: h.getHostLinkView,
  duplicateLink: h.duplicateLink,
  setLinkPaused: h.setLinkPaused,
  listPublicLinks: h.listPublicLinks,
}));
vi.mock("~/booking/lib/booking.server", async () => ({
  holdSlot: h.holdSlot,
  verifyAndConfirm: h.verifyAndConfirm,
  resendCode: h.resendCode,
  deleteLink: h.deleteLink,
  cancelBookingByHost: h.cancelBookingByHost,
  cancelBookingByGuest: h.cancelBookingByGuest,
  rescheduleBooking: h.rescheduleBooking,
  findBookingByToken: h.findBookingByToken,
  listHostBookings: h.listHostBookings,
  toManageView: (b: { id: string }) => ({ bookingId: b.id }),
}));
vi.mock("~/booking/lib/slots.server", () => ({ loadSlots: h.loadSlots, calendarCoverage: h.calendarCoverage }));

import { _resetForTests } from "~/lib/rate-limit";
import { statusForError } from "~/booking/lib/route-helpers.server";
import * as links from "~/booking/routes/api.booking-links";
import * as linkById from "~/booking/routes/api.booking-links.$id";
import * as linkActions from "~/booking/routes/api.booking-links.$id.actions";
import * as hostBookings from "~/booking/routes/api.booking-links.bookings";
import * as hostCancel from "~/booking/routes/api.booking-links.bookings.$bookingId.cancel";
import * as hostPage from "~/booking/routes/api.book.$handle";
import * as linkPage from "~/booking/routes/api.book.$handle.$slug";
import * as slotsRoute from "~/booking/routes/api.book.$handle.$slug.slots";
import * as holdRoute from "~/booking/routes/api.book.$handle.$slug.hold";
import * as verifyRoute from "~/booking/routes/api.book.$handle.$slug.verify";
import * as resendRoute from "~/booking/routes/api.book.$handle.$slug.resend";
import * as manage from "~/booking/routes/api.book.manage.$token";
import * as manageSlots from "~/booking/routes/api.book.manage.$token.slots";

const owner = {
  id: "host1",
  handle: "ada",
  firstName: "Ada",
  lastName: "Lovelace",
  photoUrl: null,
  timeZone: "America/New_York",
  email: "ada@example.edu",
  daliEmail: "ada@dali.example.edu",
  dartmouthEmail: null,
};
const linkRow = (over: Record<string, unknown> = {}) => ({
  id: "l1",
  ownerId: "host1",
  slug: "general",
  title: "General meeting",
  description: null,
  kind: "OneOnOne",
  durations: [30, 60],
  seats: 1,
  locationKind: "Meet",
  locationText: null,
  audience: "AnyoneWithLink",
  artSalt: null,
  pausedAt: null,
  deletedAt: null,
  owner,
  ...over,
});

const req = (url: string, init?: RequestInit) => new Request(`http://localhost${url}`, init);
const post = (url: string, body: unknown, method = "POST") =>
  req(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const call = async (fn: (a: never) => unknown, request: Request, params: Record<string, string> = {}) => {
  const res = (await fn({ request, params, context: {} } as never)) as Response;
  return { status: res.status, body: await res.json() };
};

beforeEach(() => {
  vi.clearAllMocks();
  _resetForTests();
  h.requireAuth.mockResolvedValue({ ok: true, user: { sub: "host1" } });
  h.getUserRoles.mockResolvedValue({ isLabMemberOrAlum: true });
  h.isFeatureEnabled.mockResolvedValue(true);
  h.user.findUnique.mockResolvedValue({ firstName: "Grace", lastName: "Hopper", email: "grace@example.edu", daliEmail: null, dartmouthEmail: null });
  h.resolveLink.mockResolvedValue({ found: true, link: linkRow(), renamedFrom: null });
  h.findOwnerByHandle.mockResolvedValue(owner);
  h.calendarCoverage.mockResolvedValue({ connected: true, syncError: false });
});

describe("error statuses", () => {
  it("maps booking errors to HTTP statuses the guest page can branch on", () => {
    expect(statusForError("paused")).toBe(404);
    expect(statusForError("not_found")).toBe(404);
    expect(statusForError("flag_off")).toBe(404);
    expect(statusForError("members_only")).toBe(403);
    expect(statusForError("slot_taken")).toBe(409);
    expect(statusForError("rate_limited")).toBe(429);
    expect(statusForError("hold_expired")).toBe(410);
    expect(statusForError("invalid")).toBe(400);
  });
});

describe("host routes: flag and ownership", () => {
  const hostRoutes: [string, () => Promise<{ status: number; body: unknown }>][] = [
    ["list", () => call(links.loader, req("/api/booking-links"))],
    ["create", () => call(links.action, post("/api/booking-links", { title: "x" }))],
    ["get", () => call(linkById.loader, req("/api/booking-links/l1"), { id: "l1" })],
    ["update", () => call(linkById.action, post("/api/booking-links/l1", { title: "x" }, "PATCH"), { id: "l1" })],
    ["delete", () => call(linkById.action, post("/api/booking-links/l1", {}, "DELETE"), { id: "l1" })],
    ["action", () => call(linkActions.action, post("/api/booking-links/l1/actions", { action: "pause" }), { id: "l1" })],
    ["bookings", () => call(hostBookings.loader, req("/api/booking-links/bookings"))],
    ["host cancel", () => call(hostCancel.action, post("/x", {}), { bookingId: "b1" })],
  ];

  it.each(hostRoutes)("%s is a 404 with the flag off", async (_name, run) => {
    h.isFeatureEnabled.mockResolvedValue(false);
    const res = await run();
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ ok: false, error: "flag_off" });
    for (const fn of [h.listHostLinks, h.createLink, h.updateLink, h.deleteLink, h.duplicateLink, h.setLinkPaused, h.cancelBookingByHost, h.listHostBookings]) {
      expect(fn).not.toHaveBeenCalled();
    }
  });

  it.each(hostRoutes)("%s needs a signed-in session", async (_name, run) => {
    h.requireAuth.mockResolvedValue({ ok: false, response: new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 }) });
    expect((await run()).status).toBe(401);
    expect(h.isFeatureEnabled).not.toHaveBeenCalled();
  });

  it("checks the flag for the signed-in user", async () => {
    h.listHostLinks.mockResolvedValue([]);
    await call(links.loader, req("/api/booking-links"));
    expect(h.isFeatureEnabled).toHaveBeenCalledWith("booking-links", "host1", expect.anything(), expect.anything());
  });

  it("only ever lists, edits, deletes and acts on the session user's links", async () => {
    h.listHostLinks.mockResolvedValue([]);
    h.updateLink.mockResolvedValue(null);
    h.getHostLinkView.mockResolvedValue(null);
    h.deleteLink.mockResolvedValue({ ok: false, error: "not_found" });
    h.duplicateLink.mockResolvedValue(null);
    h.setLinkPaused.mockResolvedValue(null);
    h.cancelBookingByHost.mockResolvedValue({ ok: false, error: "not_found" });
    h.listHostBookings.mockResolvedValue([]);

    await call(links.loader, req("/api/booking-links"));
    expect(h.listHostLinks).toHaveBeenCalledWith("host1");
    expect((await call(linkById.loader, req("/x"), { id: "theirs" })).status).toBe(404);
    expect(h.getHostLinkView).toHaveBeenCalledWith("host1", "theirs");
    expect((await call(linkById.action, post("/x", { title: "x" }, "PATCH"), { id: "theirs" })).status).toBe(404);
    expect(h.updateLink).toHaveBeenCalledWith("host1", "theirs", { title: "x" });
    expect((await call(linkById.action, post("/x", { upcoming: "cancel", note: "n" }, "DELETE"), { id: "theirs" })).status).toBe(404);
    expect(h.deleteLink).toHaveBeenCalledWith(expect.objectContaining({ ownerId: "host1", linkId: "theirs", upcoming: "cancel", note: "n" }));
    expect((await call(linkActions.action, post("/x", { action: "duplicate" }), { id: "theirs" })).status).toBe(404);
    expect(h.duplicateLink).toHaveBeenCalledWith("host1", "theirs");
    expect((await call(linkActions.action, post("/x", { action: "resume" }), { id: "theirs" })).status).toBe(404);
    expect(h.setLinkPaused).toHaveBeenCalledWith("host1", "theirs", false);
    expect((await call(hostCancel.action, post("/x", { note: "n" }), { bookingId: "theirs" })).status).toBe(404);
    expect(h.cancelBookingByHost).toHaveBeenCalledWith({ hostId: "host1", bookingId: "theirs", note: "n" });
    await call(hostBookings.loader, req("/x?linkId=l9&past=1&cancelled=1"));
    expect(h.listHostBookings).toHaveBeenCalledWith("host1", { linkId: "l9", includePast: true, includeCancelled: true });
  });
});

describe("host routes: writes", () => {
  it("creates a link and reports a taken slug as a field error", async () => {
    h.createLink.mockResolvedValueOnce({ ok: true, link: { id: "l1" } });
    expect(await call(links.action, post("/api/booking-links", { title: "Intro", durations: [30] }))).toEqual({
      status: 201,
      body: { ok: true, link: { id: "l1" } },
    });
    h.createLink.mockResolvedValueOnce({ ok: false, failure: { field: "slug", error: "slug_taken" } });
    expect(await call(links.action, post("/api/booking-links", { title: "Intro", slug: "taken" }))).toEqual({
      status: 400,
      body: { ok: false, field: "slug", error: "slug_taken" },
    });
  });

  it("rejects bad input without touching the database", async () => {
    expect((await call(links.action, post("/api/booking-links", { title: "" }))).status).toBe(400);
    expect((await call(links.action, post("/api/booking-links", { title: "x", durations: [20] }))).status).toBe(400);
    expect((await call(linkActions.action, post("/x", { action: "explode" }), { id: "l1" })).status).toBe(400);
    expect(h.createLink).not.toHaveBeenCalled();
  });

  it("rejects the wrong method", async () => {
    expect((await call(links.action, req("/api/booking-links", { method: "GET" }))).status).toBe(405);
    expect((await call(linkById.action, post("/x", {}, "PUT"), { id: "l1" })).status).toBe(405);
  });

  it("returns how many bookings a delete cancelled", async () => {
    h.deleteLink.mockResolvedValue({ ok: true, cancelled: 2 });
    expect(await call(linkById.action, post("/x", { upcoming: "cancel" }, "DELETE"), { id: "l1" })).toEqual({
      status: 200,
      body: { ok: true, cancelled: 2 },
    });
  });
});

describe("guest link page", () => {
  it("returns the public link and who is looking", async () => {
    h.requireAuth.mockResolvedValue({ ok: false, response: new Response("", { status: 401 }) });
    const res = await call(linkPage.loader, req("/api/book/ada/general"), { handle: "ada", slug: "general" });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      ok: true,
      link: { slug: "general", host: { name: "Ada Lovelace" } },
      viewer: { signedIn: false, isMember: false, name: null, email: null },
      renamedFrom: null,
    });
    expect(JSON.stringify(res.body)).not.toContain("ada@");
  });

  it("includes the signed-in guest's details so the form can skip ahead", async () => {
    h.requireAuth.mockResolvedValue({ ok: true, user: { sub: "g1" } });
    const res = await call(linkPage.loader, req("/x"), { handle: "ada", slug: "general" });
    expect(res.body).toMatchObject({ viewer: { signedIn: true, isMember: true, name: "Grace Hopper", email: "grace@example.edu" } });
  });

  it("reports a rename so the page can redirect", async () => {
    h.resolveLink.mockResolvedValue({ found: true, link: linkRow({ slug: "intro" }), renamedFrom: "general" });
    const res = await call(linkPage.loader, req("/x"), { handle: "ada", slug: "general" });
    expect(res.body).toMatchObject({ renamedFrom: "general", link: { slug: "intro" } });
  });

  it("is a 404 when the host does not have the flag, with no host details", async () => {
    h.isFeatureEnabled.mockResolvedValue(false);
    const res = await call(linkPage.loader, req("/x"), { handle: "ada", slug: "general" });
    expect(res).toEqual({ status: 404, body: { ok: false, error: "flag_off" } });
    expect(h.isFeatureEnabled).toHaveBeenCalledWith("booking-links", "host1", expect.anything(), expect.anything());
  });

  it("is a 404 for an unknown or deleted link", async () => {
    h.resolveLink.mockResolvedValue({ found: false });
    expect(await call(linkPage.loader, req("/x"), { handle: "ada", slug: "nope" })).toEqual({
      status: 404,
      body: { ok: false, error: "not_found" },
    });
    h.resolveLink.mockResolvedValue({ found: true, link: linkRow({ deletedAt: new Date() }), renamedFrom: null });
    expect((await call(linkPage.loader, req("/x"), { handle: "ada", slug: "general" })).body).toMatchObject({ error: "not_found" });
  });

  it("says paused, and points to the host's page and email", async () => {
    h.resolveLink.mockResolvedValue({ found: true, link: linkRow({ pausedAt: new Date() }), renamedFrom: null });
    const res = await call(linkPage.loader, req("/x"), { handle: "ada", slug: "general" });
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({
      ok: false,
      error: "paused",
      host: { name: "Ada Lovelace", email: "ada@dali.example.edu", bookingPageUrl: expect.stringMatching(/\/book\/ada$/) },
    });
  });

  it("lists a host's listed links, and hides the host when the flag is off", async () => {
    h.listPublicLinks.mockResolvedValue({ host: owner, links: [{ id: "l1" }] });
    expect(await call(hostPage.loader, req("/x"), { handle: "ada" })).toEqual({
      status: 200,
      body: { ok: true, host: { name: "Ada Lovelace", photoUrl: null }, links: [{ id: "l1" }] },
    });
    h.isFeatureEnabled.mockResolvedValue(false);
    expect((await call(hostPage.loader, req("/x"), { handle: "ada" })).status).toBe(404);
  });
});

describe("slots route", () => {
  const url = (q: string) => `/api/book/ada/general/slots?${q}`;
  const run = (q: string) => call(slotsRoute.loader, req(url(q)), { handle: "ada", slug: "general" });
  const range = "from=2026-12-07T00:00:00.000Z&to=2026-12-14T00:00:00.000Z";

  it("returns slots for the first length by default", async () => {
    h.loadSlots.mockResolvedValue({ durationMin: 30, hostTimezone: "America/New_York", slots: [{ start: "s", end: "e", seatsLeft: 1, full: false }] });
    const res = await run(range);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ reason: null, durationMin: 30 });
    expect(h.loadSlots).toHaveBeenCalledWith(expect.objectContaining({ id: "l1" }), expect.objectContaining({ durationMin: 30 }));
  });

  it("says no_times when nothing is open, even if every slot is full", async () => {
    h.loadSlots.mockResolvedValue({ durationMin: 30, hostTimezone: "UTC", slots: [] });
    expect((await run(range)).body).toMatchObject({ reason: "no_times" });
    h.loadSlots.mockResolvedValue({ durationMin: 30, hostTimezone: "UTC", slots: [{ start: "s", end: "e", seatsLeft: 0, full: true }] });
    expect((await run(range)).body).toMatchObject({ reason: "no_times" });
  });

  it("rejects bad ranges and lengths the link does not offer", async () => {
    expect((await run("from=nope&to=nope")).status).toBe(400);
    expect((await run("from=2026-12-14T00:00:00.000Z&to=2026-12-07T00:00:00.000Z")).status).toBe(400);
    expect((await run("from=2026-12-01T00:00:00.000Z&to=2027-03-01T00:00:00.000Z")).status).toBe(400);
    expect((await run(`${range}&durationMin=45`)).status).toBe(400);
    expect(h.loadSlots).not.toHaveBeenCalled();
  });

  it("does not serve slots for a paused link or with the flag off", async () => {
    h.resolveLink.mockResolvedValue({ found: true, link: linkRow({ pausedAt: new Date() }), renamedFrom: null });
    expect((await run(range)).body).toMatchObject({ error: "paused" });
    h.resolveLink.mockResolvedValue({ found: true, link: linkRow(), renamedFrom: null });
    h.isFeatureEnabled.mockResolvedValue(false);
    expect((await run(range)).body).toMatchObject({ error: "flag_off" });
    expect(h.loadSlots).not.toHaveBeenCalled();
  });
});

describe("hold, verify and resend", () => {
  const body = { start: "2026-12-07T15:00:00.000Z", durationMin: 30, name: "Grace", email: "grace@example.edu", timezone: "America/New_York" };
  const params = { handle: "ada", slug: "general" };

  it("passes the viewer and the caller's IP to holdSlot", async () => {
    h.requireAuth.mockResolvedValue({ ok: true, user: { sub: "g1" } });
    h.holdSlot.mockResolvedValue({ ok: true, bookingId: "b1", heldUntil: "t", needsCode: false });
    const res = await call(holdRoute.action, post("/x", body, "POST"), params);
    expect(res.status).toBe(201);
    expect(h.holdSlot).toHaveBeenCalledWith(
      expect.objectContaining({ viewer: expect.objectContaining({ userId: "g1", email: "grace@example.edu" }), request: expect.objectContaining({ durationMin: 30 }) }),
    );
  });

  it("holds as an anonymous guest when there is no session", async () => {
    h.requireAuth.mockResolvedValue({ ok: false, response: new Response("", { status: 401 }) });
    h.holdSlot.mockResolvedValue({ ok: true, bookingId: "b1", heldUntil: "t", needsCode: true });
    const request = post("/x", body);
    request.headers.set("Fly-Client-IP", "9.9.9.9");
    await call(holdRoute.action, request, params);
    expect(h.holdSlot).toHaveBeenCalledWith(expect.objectContaining({ viewer: null, ip: "9.9.9.9" }));
  });

  it("turns failures into the mapped status and error code", async () => {
    h.holdSlot.mockResolvedValue({ ok: false, error: "slot_taken" });
    expect(await call(holdRoute.action, post("/x", body), params)).toEqual({ status: 409, body: { ok: false, error: "slot_taken" } });
    h.holdSlot.mockResolvedValue({ ok: false, error: "rate_limited" });
    expect((await call(holdRoute.action, post("/x", body), params)).status).toBe(429);
    h.holdSlot.mockResolvedValue({ ok: false, error: "members_only" });
    expect((await call(holdRoute.action, post("/x", body), params)).status).toBe(403);
  });

  it("validates the hold body and the method, and is closed for a paused link", async () => {
    expect((await call(holdRoute.action, post("/x", { start: "nope" }), params)).status).toBe(400);
    expect((await call(holdRoute.action, req("/x", { method: "GET" }), params)).status).toBe(405);
    h.resolveLink.mockResolvedValue({ found: true, link: linkRow({ pausedAt: new Date() }), renamedFrom: null });
    expect((await call(holdRoute.action, post("/x", body), params)).body).toMatchObject({ error: "paused" });
    expect(h.holdSlot).not.toHaveBeenCalled();
  });

  it("verifies a code, returns the booking view and never the manage token", async () => {
    h.verifyAndConfirm.mockResolvedValue({ ok: true, booking: { bookingId: "b1" }, manageToken: "SECRET" });
    const res = await call(verifyRoute.action, post("/x", { bookingId: "b1", code: "123456" }), params);
    expect(res).toEqual({ status: 200, body: { ok: true, booking: { bookingId: "b1" } } });
    expect(JSON.stringify(res.body)).not.toContain("SECRET");
  });

  it("reports a wrong code with the attempts left, and rejects a malformed code outright", async () => {
    h.verifyAndConfirm.mockResolvedValue({ ok: false, error: "bad_code", attemptsLeft: 3 });
    expect(await call(verifyRoute.action, post("/x", { bookingId: "b1", code: "000000" }), params)).toEqual({
      status: 400,
      body: { ok: false, error: "bad_code", attemptsLeft: 3 },
    });
    expect((await call(verifyRoute.action, post("/x", { bookingId: "b1", code: "12" }), params)).status).toBe(400);
    h.verifyAndConfirm.mockResolvedValue({ ok: false, error: "too_many_attempts", attemptsLeft: 0 });
    expect((await call(verifyRoute.action, post("/x", { bookingId: "b1", code: "000000" }), params)).status).toBe(429);
  });

  it("resends a code", async () => {
    h.resendCode.mockResolvedValue({ ok: true });
    expect(await call(resendRoute.action, post("/x", { bookingId: "b1" }), params)).toEqual({ status: 200, body: { ok: true } });
    h.resendCode.mockResolvedValue({ ok: false, error: "rate_limited" });
    expect((await call(resendRoute.action, post("/x", { bookingId: "b1" }), params)).status).toBe(429);
  });
});

describe("manage routes", () => {
  const confirmed = { id: "b1", durationMinutes: 30, status: "Confirmed", link: linkRow() };

  it("is a 404 for an unknown token or with the host's flag off", async () => {
    h.findBookingByToken.mockResolvedValue(null);
    expect((await call(manage.loader, req("/x"), { token: "t" })).status).toBe(404);
    h.findBookingByToken.mockResolvedValue(confirmed);
    h.isFeatureEnabled.mockResolvedValue(false);
    expect((await call(manage.loader, req("/x"), { token: "t" })).body).toMatchObject({ error: "not_found" });
    expect((await call(manage.action, post("/x", { action: "cancel" }), { token: "t" })).status).toBe(404);
    expect(h.cancelBookingByGuest).not.toHaveBeenCalled();
  });

  it("shows the booking for a good token without needing a session", async () => {
    h.requireAuth.mockResolvedValue({ ok: false, response: new Response("", { status: 401 }) });
    h.findBookingByToken.mockResolvedValue(confirmed);
    expect(await call(manage.loader, req("/x"), { token: "t" })).toEqual({
      status: 200,
      body: { ok: true, booking: { bookingId: "b1" } },
    });
  });

  it("reschedules and cancels with the token from the URL", async () => {
    h.findBookingByToken.mockResolvedValue(confirmed);
    h.rescheduleBooking.mockResolvedValue({ ok: true, booking: { bookingId: "b1" } });
    h.cancelBookingByGuest.mockResolvedValue({ ok: true, booking: { bookingId: "b1" } });
    await call(manage.action, post("/x", { action: "reschedule", start: "2026-12-08T15:00:00.000Z" }), { token: "tok" });
    expect(h.rescheduleBooking).toHaveBeenCalledWith({ token: "tok", start: "2026-12-08T15:00:00.000Z" });
    await call(manage.action, post("/x", { action: "cancel", note: "Cannot make it" }), { token: "tok" });
    expect(h.cancelBookingByGuest).toHaveBeenCalledWith({ token: "tok", note: "Cannot make it" });
  });

  it("maps manage failures and rejects unknown actions", async () => {
    h.findBookingByToken.mockResolvedValue(confirmed);
    h.rescheduleBooking.mockResolvedValue({ ok: false, error: "slot_unavailable" });
    expect((await call(manage.action, post("/x", { action: "reschedule", start: "2026-12-08T15:00:00.000Z" }), { token: "t" })).status).toBe(409);
    h.cancelBookingByGuest.mockResolvedValue({ ok: false, error: "already_cancelled" });
    expect((await call(manage.action, post("/x", { action: "cancel" }), { token: "t" })).status).toBe(409);
    expect((await call(manage.action, post("/x", { action: "delete" }), { token: "t" })).status).toBe(400);
  });

  it("serves reschedule slots for the booking's own length, excluding itself", async () => {
    h.findBookingByToken.mockResolvedValue(confirmed);
    h.loadSlots.mockResolvedValue({ durationMin: 30, hostTimezone: "UTC", slots: [{ start: "s", end: "e", seatsLeft: 1, full: false }] });
    const res = await call(manageSlots.loader, req("/x?from=2026-12-07T00:00:00.000Z&to=2026-12-14T00:00:00.000Z"), { token: "t" });
    expect(res.status).toBe(200);
    expect(h.loadSlots).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ durationMin: 30, excludeBookingId: "b1" }));
  });

  it("does not serve reschedule slots for a cancelled booking or a paused link", async () => {
    h.findBookingByToken.mockResolvedValue({ ...confirmed, status: "Cancelled" });
    expect((await call(manageSlots.loader, req("/x?from=2026-12-07T00:00:00.000Z&to=2026-12-14T00:00:00.000Z"), { token: "t" })).body).toMatchObject({ error: "already_cancelled" });
    h.findBookingByToken.mockResolvedValue({ ...confirmed, link: linkRow({ pausedAt: new Date() }) });
    expect((await call(manageSlots.loader, req("/x?from=2026-12-07T00:00:00.000Z&to=2026-12-14T00:00:00.000Z"), { token: "t" })).body).toMatchObject({ error: "paused" });
    expect(h.loadSlots).not.toHaveBeenCalled();
  });
});
