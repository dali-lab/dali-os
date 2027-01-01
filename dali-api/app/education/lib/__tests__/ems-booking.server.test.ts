import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    emsBooking: { updateMany: vi.fn(), findMany: vi.fn(), deleteMany: vi.fn() },
    educationSession: { updateMany: vi.fn() },
    $transaction: vi.fn(),
  },
}));

import { prisma } from "~/lib/db.server";
import { listOfferingEmsBookings, removeEducationEmsBookings, replaceEmsBookingsWithTypedRoom, setEducationEmsApproval } from "../ems-booking.server";
import { isEmsApprovalStatus } from "../ems-booking";

const db = prisma as any;

beforeEach(() => {
  vi.resetAllMocks();
  db.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(db));
});

describe("isEmsApprovalStatus", () => {
  it("accepts only the stored statuses", () => {
    expect(["Confirmed", "Pending", "Denied"].every(isEmsApprovalStatus)).toBe(true);
    expect(["confirmed", "Approved", null, 1].some(isEmsApprovalStatus)).toBe(false);
  });
});

describe("setEducationEmsApproval", () => {
  it("only updates a booking on a session of that offering", async () => {
    db.emsBooking.updateMany.mockResolvedValue({ count: 1 });
    expect(await setEducationEmsApproval("o1", "b1", "Confirmed")).toBe(true);
    expect(db.emsBooking.updateMany).toHaveBeenCalledWith({
      where: { id: "b1", educationSession: { offeringId: "o1" } },
      data: { approvalStatus: "Confirmed" },
    });
    db.emsBooking.updateMany.mockResolvedValue({ count: 0 });
    expect(await setEducationEmsApproval("o1", "b9", "Denied")).toBe(false);
  });
});

describe("listOfferingEmsBookings", () => {
  it("keys bookings by session and builds the full EMS summary link", async () => {
    db.emsBooking.findMany.mockResolvedValue([
      { id: "b1", educationSessionId: "s1", emsReservationId: 1, emsSummaryLink: "/web/ReservationSummary.aspx?data=x", roomName: "ECSC B12", approvalStatus: "Pending" },
      { id: "b2", educationSessionId: "s2", emsReservationId: 1, emsSummaryLink: null, roomName: "ECSC B12", approvalStatus: "Confirmed" },
    ]);
    expect(await listOfferingEmsBookings("o1")).toEqual({
      s1: { id: "b1", emsReservationId: 1, summaryUrl: "https://dartmouth.emscloudservice.com/web/ReservationSummary.aspx?data=x", roomName: "ECSC B12", approvalStatus: "Pending" },
      s2: { id: "b2", emsReservationId: 1, summaryUrl: null, roomName: "ECSC B12", approvalStatus: "Confirmed" },
    });
    expect(db.emsBooking.findMany.mock.calls[0][0].where).toEqual({ educationSession: { offeringId: "o1" } });
  });
});

describe("removeEducationEmsBookings", () => {
  const rows = [
    { id: "b1", roomName: "ECSC B12", educationSessionId: "s1" },
    { id: "b2", roomName: "ECSC B01", educationSessionId: "s2" },
    { id: "b3", roomName: "ECSC B12", educationSessionId: "s3" },
  ];

  it("deletes the bookings and clears only locations that still match the booked room", async () => {
    db.emsBooking.findMany.mockResolvedValue(rows);
    db.emsBooking.deleteMany.mockResolvedValue({ count: 3 });
    expect(await removeEducationEmsBookings("o1", ["b1", "b2", "b3"])).toBe(3);
    expect(db.emsBooking.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ["b1", "b2", "b3"] } } });
    expect(db.educationSession.updateMany.mock.calls.map(([arg]: any) => arg)).toEqual([
      { where: { id: { in: ["s1", "s3"] }, location: "ECSC B12" }, data: { location: null } },
      { where: { id: { in: ["s2"] }, location: "ECSC B01" }, data: { location: null } },
    ]);
  });

  it("only touches bookings on that offering's sessions", async () => {
    db.emsBooking.findMany.mockResolvedValue([rows[0]]);
    db.emsBooking.deleteMany.mockResolvedValue({ count: 1 });
    expect(await removeEducationEmsBookings("o1", ["b1", "other"])).toBe(1);
    expect(db.emsBooking.findMany.mock.calls[0][0].where).toEqual({
      id: { in: ["b1", "other"] },
      educationSession: { offeringId: "o1" },
    });
    expect(db.emsBooking.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ["b1"] } } });
  });

  it("does nothing when no booking belongs to the offering", async () => {
    db.emsBooking.findMany.mockResolvedValue([]);
    expect(await removeEducationEmsBookings("o1", ["b9"])).toBe(0);
    expect(db.emsBooking.deleteMany).not.toHaveBeenCalled();
    expect(db.educationSession.updateMany).not.toHaveBeenCalled();
  });
});

describe("replaceEmsBookingsWithTypedRoom", () => {
  const tx = {
    educationSession: { findMany: vi.fn() },
    emsBooking: { delete: vi.fn() },
    emsCancellationReminder: { create: vi.fn() },
  };
  const future = new Date(Date.now() + 7 * 86_400_000);
  const booked = (over: Record<string, unknown> = {}, booking: Record<string, unknown> = {}) => ({
    offeringId: "o1",
    sequence: 1,
    title: "Kickoff",
    datetime: future,
    endsAt: new Date(future.getTime() + 3_600_000),
    emsBooking: { id: "b1", emsReservationId: 620264, emsSummaryLink: null, roomName: "ECSC B12", approvalStatus: "Confirmed", ...booking },
    ...over,
  });
  const run = (location: string | null) => replaceEmsBookingsWithTypedRoom(tx as never, "o1", ["s1", "s2"], location);

  beforeEach(() => {
    tx.educationSession.findMany.mockReset();
    tx.emsBooking.delete.mockReset();
    tx.emsCancellationReminder.create.mockReset();
  });

  it("only looks at this offering's sessions that have a booking", async () => {
    tx.educationSession.findMany.mockResolvedValue([]);
    expect(await run("Makerspace")).toEqual([]);
    expect(tx.educationSession.findMany.mock.calls[0][0].where).toEqual({
      id: { in: ["s1", "s2"] },
      offeringId: "o1",
      emsBooking: { isNot: null },
    });
    expect(tx.emsBooking.delete).not.toHaveBeenCalled();
  });

  it("removes a booking for a different room and leaves a reminder to cancel it in EMS", async () => {
    tx.educationSession.findMany.mockResolvedValue([booked(), booked({ sequence: 2, title: null }, { id: "b2" })]);
    expect(await run("Makerspace")).toEqual([620264]);
    expect(tx.emsBooking.delete.mock.calls.map((c) => c[0])).toEqual([{ where: { id: "b1" } }, { where: { id: "b2" } }]);
    expect(tx.emsCancellationReminder.create).toHaveBeenCalledTimes(2);
    expect(tx.emsCancellationReminder.create.mock.calls[1][0].data).toMatchObject({
      offeringId: "o1",
      emsReservationId: 620264,
      roomName: "ECSC B12",
      sessionTitle: "Session 2",
    });
  });

  it("also removes the booking when the room is cleared", async () => {
    tx.educationSession.findMany.mockResolvedValue([booked()]);
    expect(await run(null)).toEqual([620264]);
    expect(tx.emsBooking.delete).toHaveBeenCalledOnce();
  });

  it("keeps a booking whose room is the one typed", async () => {
    tx.educationSession.findMany.mockResolvedValue([booked()]);
    expect(await run("ECSC B12")).toEqual([]);
    expect(tx.emsBooking.delete).not.toHaveBeenCalled();
    expect(tx.emsCancellationReminder.create).not.toHaveBeenCalled();
  });

  it("removes past and rejected bookings without a reminder, since there's nothing to cancel", async () => {
    const past = new Date(Date.now() - 7 * 86_400_000);
    tx.educationSession.findMany.mockResolvedValue([
      booked({ datetime: past, endsAt: new Date(past.getTime() + 3_600_000) }),
      booked({}, { id: "b2", emsReservationId: 7, approvalStatus: "Denied" }),
    ]);
    expect(await run("Makerspace")).toEqual([620264, 7]);
    expect(tx.emsBooking.delete).toHaveBeenCalledTimes(2);
    expect(tx.emsCancellationReminder.create).not.toHaveBeenCalled();
  });
});
