import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: { emsBooking: { updateMany: vi.fn(), findMany: vi.fn() } },
}));

import { prisma } from "~/lib/db.server";
import { listOfferingEmsBookings, setEducationEmsApproval } from "../ems-booking.server";
import { isEmsApprovalStatus } from "../ems-booking";

const db = prisma as any;

beforeEach(() => vi.resetAllMocks());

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
