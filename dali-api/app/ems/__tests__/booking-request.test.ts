import { describe, expect, it } from "vitest";
import { parseApiStatus, parseBookingSave, toApiStatus } from "../booking-request";

const session = (over: Record<string, unknown> = {}) => ({
  sessionId: "s1",
  emsRoomId: 4640,
  roomName: " Cummings 208 ",
  approvalStatus: "confirmed",
  ...over,
});
const body = (over: Record<string, unknown> = {}) => ({
  emsReservationId: 619612,
  emsSummaryLink: "/web/ReservationSummary.aspx?data=abc",
  sessions: [session()],
  ...over,
});
const error = (b: unknown) => {
  const r = parseBookingSave(b);
  return r.ok ? null : r.error;
};

describe("parseBookingSave", () => {
  it("accepts a valid save and trims the room name", () => {
    expect(parseBookingSave(body())).toEqual({
      ok: true,
      value: {
        emsReservationId: 619612,
        emsSummaryLink: "/web/ReservationSummary.aspx?data=abc",
        sessions: [{ sessionId: "s1", emsRoomId: 4640, roomName: "Cummings 208", approvalStatus: "Confirmed" }],
      },
    });
  });

  it("allows a missing summary link", () => {
    const r = parseBookingSave(body({ emsSummaryLink: undefined }));
    expect(r.ok && r.value.emsSummaryLink).toBeNull();
  });

  it("maps pending to the stored status", () => {
    const r = parseBookingSave(body({ sessions: [session({ approvalStatus: "pending" })] }));
    expect(r.ok && r.value.sessions[0]!.approvalStatus).toBe("Pending");
  });

  it.each([
    ["a non-object", null],
    ["a string reservation id", body({ emsReservationId: "619612" })],
    ["a zero reservation id", body({ emsReservationId: 0 })],
    ["a fractional reservation id", body({ emsReservationId: 1.5 })],
    ["a summary link off EMS", body({ emsSummaryLink: "https://evil.example/web/ReservationSummary.aspx" })],
    ["no sessions", body({ sessions: [] })],
    ["sessions not a list", body({ sessions: "s1" })],
    ["a session without an id", body({ sessions: [session({ sessionId: "" })] })],
    ["a repeated session", body({ sessions: [session(), session()] })],
    ["a bad room id", body({ sessions: [session({ emsRoomId: -4 })] })],
    ["a blank room name", body({ sessions: [session({ roomName: "   " })] })],
    ["a denied status", body({ sessions: [session({ approvalStatus: "denied" })] })],
    ["an unknown status", body({ sessions: [session({ approvalStatus: "Confirmed" })] })],
    ["too many sessions", body({ sessions: Array.from({ length: 201 }, (_, i) => session({ sessionId: `s${i}` })) })],
  ])("rejects %s", (_label, b) => {
    expect(error(b)).toEqual(expect.any(String));
  });
});

describe("approval status mapping", () => {
  it("round-trips every status", () => {
    for (const s of ["confirmed", "pending", "denied"] as const) expect(toApiStatus(parseApiStatus(s)!)).toBe(s);
  });

  it("ignores prototype keys and other values", () => {
    expect(parseApiStatus("toString")).toBeNull();
    expect(parseApiStatus(null)).toBeNull();
  });
});
