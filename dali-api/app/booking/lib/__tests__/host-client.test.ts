import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cancelBookingRequest,
  createLinkRequest,
  deleteLinkRequest,
  linkActionRequest,
  updateLinkRequest,
} from "~/booking/lib/host-client";

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);

const respond = (status: number, body: unknown) => fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(body), { status }));
const lastCall = () => {
  const [url, init] = fetchMock.mock.calls.at(-1)!;
  return { url, method: init.method, body: init.body ? JSON.parse(init.body) : undefined };
};

afterEach(() => fetchMock.mockReset());

describe("host client", () => {
  it("creates a link with a POST to the collection", async () => {
    respond(201, { ok: true, link: { id: "l1" } });
    const result = await createLinkRequest({ title: "General meeting" });
    expect(lastCall()).toEqual({ url: "/api/booking-links", method: "POST", body: { title: "General meeting" } });
    expect(result).toEqual({ ok: true, link: { id: "l1" } });
  });

  it("returns the field failure the server reports", async () => {
    respond(400, { ok: false, field: "slug", error: "slug_taken" });
    expect(await createLinkRequest({ title: "x" })).toEqual({ ok: false, failure: { field: "slug", error: "slug_taken" } });
  });

  it("returns no failure when the body is not the expected shape", async () => {
    respond(500, { error: "boom" });
    expect(await updateLinkRequest("l1", { title: "x" })).toEqual({ ok: false, failure: null });
    expect(lastCall()).toMatchObject({ url: "/api/booking-links/l1", method: "PATCH" });
  });

  it("posts pause, resume and duplicate to the actions route", async () => {
    for (const action of ["pause", "resume", "duplicate"] as const) {
      respond(200, { ok: true, link: { id: "l1" } });
      await linkActionRequest("l1", action);
      expect(lastCall()).toEqual({ url: "/api/booking-links/l1/actions", method: "POST", body: { action } });
    }
  });

  it("deletes with the keep or cancel choice and the guest note", async () => {
    respond(200, { ok: true, cancelled: 2 });
    expect(await deleteLinkRequest("l1", { upcoming: "cancel", note: "Sorry" })).toEqual({ ok: true, cancelled: 2 });
    expect(lastCall()).toEqual({ url: "/api/booking-links/l1", method: "DELETE", body: { upcoming: "cancel", note: "Sorry" } });
  });

  it("reports a failed delete", async () => {
    respond(404, { ok: false, error: "not_found" });
    expect(await deleteLinkRequest("l1", { upcoming: "keep" })).toEqual({ ok: false });
  });

  it("cancels a booking with an optional note", async () => {
    respond(200, { ok: true });
    expect(await cancelBookingRequest("b1", "Sorry")).toEqual({ ok: true });
    expect(lastCall()).toEqual({ url: "/api/booking-links/bookings/b1/cancel", method: "POST", body: { note: "Sorry" } });
    respond(409, { ok: false });
    expect(await cancelBookingRequest("b1")).toEqual({ ok: false });
  });
});
