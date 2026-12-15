import { beforeEach, describe, expect, it, vi } from "vitest";

const tx = {
  emsBooking: { findMany: vi.fn(), create: vi.fn(), update: vi.fn() },
};
vi.mock("~/lib/db.server", () => ({
  prisma: {
    $transaction: vi.fn((fn: (t: typeof tx) => unknown) => fn(tx)),
  },
}));

import { prisma } from "~/lib/db.server";
import { saveEmsBookings } from "../booking.server";
import type { EmsBookingSource } from "../sources/types";

const db = prisma as any;

const source = {
  kind: "education",
  linkField: "educationSessionId",
  canUse: vi.fn(),
  list: vi.fn(),
  get: vi.fn(),
  sessionIdsBelongTo: vi.fn(),
  applyRoom: vi.fn(),
} satisfies EmsBookingSource;

const save = {
  emsReservationId: 619612,
  emsSummaryLink: "/web/ReservationSummary.aspx?data=x",
  sessions: [
    { sessionId: "s1", emsRoomId: 6845, roomName: "ECSC B12", approvalStatus: "Confirmed" as const },
    { sessionId: "s2", emsRoomId: 4640, roomName: "Cummings 208", approvalStatus: "Pending" as const },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  source.sessionIdsBelongTo.mockResolvedValue(true);
  tx.emsBooking.findMany.mockResolvedValue([]);
});

describe("saveEmsBookings", () => {
  it("creates a booking per session and puts the room on each", async () => {
    expect(await saveEmsBookings(source, "o1", save, "u1")).toEqual({ ok: true, saved: ["s1", "s2"], skipped: [] });
    expect(tx.emsBooking.create).toHaveBeenCalledWith({
      data: {
        emsReservationId: 619612,
        emsSummaryLink: "/web/ReservationSummary.aspx?data=x",
        emsRoomId: 6845,
        roomName: "ECSC B12",
        approvalStatus: "Confirmed",
        bookedById: "u1",
        educationSessionId: "s1",
      },
    });
    expect(source.applyRoom).toHaveBeenCalledWith(tx, "s1", "ECSC B12");
    expect(source.applyRoom).toHaveBeenCalledWith(tx, "s2", "Cummings 208");
  });

  it("skips sessions that are already booked and leaves their room alone", async () => {
    tx.emsBooking.findMany.mockResolvedValue([{ id: "b1", approvalStatus: "Pending", educationSessionId: "s1" }]);
    expect(await saveEmsBookings(source, "o1", save, "u1")).toEqual({ ok: true, saved: ["s2"], skipped: ["s1"] });
    expect(tx.emsBooking.create).toHaveBeenCalledTimes(1);
    expect(source.applyRoom).not.toHaveBeenCalledWith(tx, "s1", expect.anything());
  });

  it("replaces a denied booking with the new reservation", async () => {
    tx.emsBooking.findMany.mockResolvedValue([{ id: "b1", approvalStatus: "Denied", educationSessionId: "s1" }]);
    expect(await saveEmsBookings(source, "o1", save, "u1")).toEqual({ ok: true, saved: ["s1", "s2"], skipped: [] });
    expect(tx.emsBooking.update).toHaveBeenCalledWith({
      where: { id: "b1" },
      data: expect.objectContaining({ emsReservationId: 619612, roomName: "ECSC B12", approvalStatus: "Confirmed" }),
    });
    expect(source.applyRoom).toHaveBeenCalledWith(tx, "s1", "ECSC B12");
  });

  it("refuses sessions from another offering and writes nothing", async () => {
    source.sessionIdsBelongTo.mockResolvedValue(false);
    expect(await saveEmsBookings(source, "o1", save, "u1")).toMatchObject({ ok: false, status: 404 });
    expect(source.sessionIdsBelongTo).toHaveBeenCalledWith("o1", ["s1", "s2"]);
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});
