import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
  forbidden: vi.fn(() => Response.json({ error: "Forbidden" }, { status: 403 })),
}));
vi.mock("~/lib/db.server", () => ({ prisma: { user: { findUnique: vi.fn() } } }));
vi.mock("~/ems/registry.server", () => ({ getEmsSource: vi.fn() }));
vi.mock("~/ems/booking.server", () => ({ saveEmsBookings: vi.fn() }));

import { requireAuth } from "~/lib/auth";
import { prisma } from "~/lib/db.server";
import { getEmsSource } from "~/ems/registry.server";
import { saveEmsBookings } from "~/ems/booking.server";
import { loader as listLoader } from "../routes/api.ems.sources.$kind";
import { loader as getLoader } from "../routes/api.ems.sources.$kind.$id";
import { action as saveAction } from "../routes/api.ems.sources.$kind.$id.bookings";

const db = prisma as any;

const source = {
  kind: "education",
  linkField: "educationSessionId" as const,
  canUse: vi.fn(),
  list: vi.fn(),
  get: vi.fn(),
  sessionIdsBelongTo: vi.fn(),
  applyRoom: vi.fn(),
};

const url = "http://localhost/api/ems/sources/education";
const list = (kind = "education") =>
  listLoader({ request: new Request(url), params: { kind } } as never) as Promise<Response>;
const get = (id = "o1") =>
  getLoader({ request: new Request(`${url}/${id}`), params: { kind: "education", id } } as never) as Promise<Response>;
const validBody = {
  emsReservationId: 619612,
  emsSummaryLink: "/web/ReservationSummary.aspx?data=x",
  sessions: [{ sessionId: "s1", emsRoomId: 6845, roomName: "ECSC B12", approvalStatus: "confirmed" }],
};
const save = (body: unknown = validBody, method = "PATCH") =>
  saveAction({
    request: new Request(`${url}/o1/bookings`, {
      method,
      headers: { "Content-Type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
    params: { kind: "education", id: "o1" },
  } as never) as Promise<Response>;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1" } } as never);
  vi.mocked(getEmsSource).mockReturnValue(source);
  source.canUse.mockResolvedValue(true);
});

describe("access, on every route", () => {
  const routes = { list: () => list(), get: () => get(), save: () => save() };

  it.each(Object.entries(routes))("%s returns 401 when signed out", async (_name, call) => {
    vi.mocked(requireAuth).mockResolvedValue({ ok: false, response: new Response(null, { status: 401 }) } as never);
    expect((await call()).status).toBe(401);
  });

  it.each(Object.entries(routes))("%s returns 404 for an unknown source", async (_name, call) => {
    vi.mocked(getEmsSource).mockReturnValue(null);
    expect((await call()).status).toBe(404);
  });

  it.each(Object.entries(routes))("%s returns 403 for someone who isn't Core", async (_name, call) => {
    source.canUse.mockResolvedValue(false);
    expect((await call()).status).toBe(403);
    expect(source.list).not.toHaveBeenCalled();
    expect(source.get).not.toHaveBeenCalled();
    expect(saveEmsBookings).not.toHaveBeenCalled();
  });
});

describe("GET /api/ems/sources/:kind", () => {
  it("returns the caller's contact details and the bookable items", async () => {
    db.user.findUnique.mockResolvedValue({ firstName: "Alex", lastName: "Doe", email: "login@x.edu", phoneNumber: "603" });
    source.list.mockResolvedValue([{ id: "o1", title: "Web", type: "Miniseries", sessionCount: 6, unbookedCount: 6, firstSessionAt: null }]);
    const res = await list();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      me: { firstName: "Alex", lastName: "Doe", email: "login@x.edu", phone: "603" },
      items: [{ id: "o1", title: "Web", type: "Miniseries", sessionCount: 6, unbookedCount: 6, firstSessionAt: null }],
    });
    expect(db.user.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "u1" } }));
  });

  it.each([
    [{ preferredEmail: "pref@x.edu", dartmouthEmail: "d@dartmouth.edu", daliEmail: "a@dali.edu", personalEmail: "p@gmail.com" }, "pref@x.edu"],
    [{ preferredEmail: null, dartmouthEmail: "d@dartmouth.edu", daliEmail: "a@dali.edu", personalEmail: null }, "d@dartmouth.edu"],
    [{ preferredEmail: null, dartmouthEmail: null, daliEmail: "a@dali.edu", personalEmail: "p@gmail.com" }, "a@dali.edu"],
    [{ preferredEmail: null, dartmouthEmail: null, daliEmail: null, personalEmail: null }, "login@x.edu"],
  ])("fills the contact email from the DALI profile (%o)", async (emails, email) => {
    db.user.findUnique.mockResolvedValue({ firstName: "Alex", lastName: "Doe", email: "login@x.edu", phoneNumber: null, ...emails });
    source.list.mockResolvedValue([]);
    const res = await list();
    expect((await res.json()).me.email).toBe(email);
  });
});

describe("GET /api/ems/sources/:kind/:id", () => {
  it("returns the offering's booking info", async () => {
    source.get.mockResolvedValue({ id: "o1", title: "Web", headcount: 25, sessions: [] });
    const res = await get();
    expect(await res.json()).toEqual({ id: "o1", title: "Web", headcount: 25, sessions: [] });
  });

  it("returns 404 when the offering isn't bookable", async () => {
    source.get.mockResolvedValue(null);
    expect((await get("nope")).status).toBe(404);
  });
});

describe("PATCH /api/ems/sources/:kind/:id/bookings", () => {
  it("saves the parsed body for the caller", async () => {
    vi.mocked(saveEmsBookings).mockResolvedValue({ ok: true, saved: ["s1"], skipped: [] });
    const res = await save();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ saved: ["s1"], skipped: [] });
    expect(saveEmsBookings).toHaveBeenCalledWith(
      source,
      "o1",
      {
        emsReservationId: 619612,
        emsSummaryLink: "/web/ReservationSummary.aspx?data=x",
        sessions: [{ sessionId: "s1", emsRoomId: 6845, roomName: "ECSC B12", approvalStatus: "Confirmed" }],
      },
      "u1",
    );
  });

  it("returns 405 for other methods", async () => {
    expect((await save(validBody, "POST")).status).toBe(405);
    expect(saveEmsBookings).not.toHaveBeenCalled();
  });

  it("returns 400 for a body that isn't JSON", async () => {
    expect((await save("{nope")).status).toBe(400);
  });

  it("returns 400 with the reason for an invalid body", async () => {
    const res = await save({ ...validBody, emsReservationId: "x" });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: expect.stringContaining("emsReservationId") });
    expect(saveEmsBookings).not.toHaveBeenCalled();
  });

  it("returns 404 when a session isn't in the offering", async () => {
    vi.mocked(saveEmsBookings).mockResolvedValue({ ok: false, status: 404, error: "A session isn't part of this offering." });
    expect((await save()).status).toBe(404);
  });
});
