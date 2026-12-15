import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    emsBooking: { updateMany: vi.fn(), findMany: vi.fn(), findFirst: vi.fn(), delete: vi.fn() },
    educationSession: { updateMany: vi.fn() },
    $transaction: vi.fn(),
  },
}));

import { prisma } from "~/lib/db.server";
import { listOfferingEmsBookings, removeEducationEmsBooking, setEducationEmsApproval } from "../ems-booking.server";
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

describe("removeEducationEmsBooking", () => {
  it("deletes the booking and clears the location it set", async () => {
    db.emsBooking.findFirst.mockResolvedValue({ id: "b1", roomName: "ECSC B12", educationSessionId: "s1" });
    expect(await removeEducationEmsBooking("o1", "b1")).toBe(true);
    expect(db.emsBooking.findFirst.mock.calls[0][0].where).toEqual({ id: "b1", educationSession: { offeringId: "o1" } });
    expect(db.emsBooking.delete).toHaveBeenCalledWith({ where: { id: "b1" } });
    expect(db.educationSession.updateMany).toHaveBeenCalledWith({
      where: { id: "s1", location: "ECSC B12" },
      data: { location: null },
    });
  });

  it("leaves a location someone changed by hand, through the where clause", async () => {
    db.emsBooking.findFirst.mockResolvedValue({ id: "b1", roomName: "ECSC B12", educationSessionId: "s1" });
    db.educationSession.updateMany.mockResolvedValue({ count: 0 });
    expect(await removeEducationEmsBooking("o1", "b1")).toBe(true);
    expect(db.educationSession.updateMany.mock.calls[0][0].where.location).toBe("ECSC B12");
  });

  it("does nothing for a booking outside the offering", async () => {
    db.emsBooking.findFirst.mockResolvedValue(null);
    expect(await removeEducationEmsBooking("o1", "b9")).toBe(false);
    expect(db.emsBooking.delete).not.toHaveBeenCalled();
    expect(db.educationSession.updateMany).not.toHaveBeenCalled();
  });
});
