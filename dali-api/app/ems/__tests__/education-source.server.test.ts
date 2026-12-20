import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    educationOffering: { findMany: vi.fn(), findFirst: vi.fn() },
    educationSession: { count: vi.fn() },
  },
}));
vi.mock("~/lib/roles", () => ({ isCore: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { isCore } from "~/lib/roles";
import { educationSource, toBookingRequest } from "../sources/education.server";

const db = prisma as any;

const row = (over: Record<string, unknown> = {}) => ({
  id: "s1",
  sequence: 1,
  title: null,
  datetime: new Date("2027-01-15T21:00:00Z"),
  endsAt: new Date("2027-01-15T22:30:00Z"),
  emsBooking: null,
  ...over,
});

beforeEach(() => vi.resetAllMocks());

describe("toBookingRequest", () => {
  it("gives Eastern wall-clock date and times and a Session N title", () => {
    expect(toBookingRequest(row(), 25)).toEqual({
      sessionId: "s1",
      title: "Session 1",
      date: "2027-01-15",
      start: "16:00",
      end: "17:30",
      headcount: 25,
      emsReservationId: null,
      emsSummaryLink: null,
      emsRoomId: null,
      roomName: null,
      emsApprovalStatus: null,
    });
  });

  it("keeps the local time across daylight saving", () => {
    const summer = toBookingRequest(row({ datetime: new Date("2027-04-15T20:00:00Z"), endsAt: new Date("2027-04-15T21:00:00Z") }), 10);
    expect(summer).toMatchObject({ date: "2027-04-15", start: "16:00", end: "17:00" });
  });

  it("uses the local date for a late evening session", () => {
    const late = toBookingRequest(row({ datetime: new Date("2027-01-16T03:00:00Z"), endsAt: new Date("2027-01-16T04:00:00Z") }), 10);
    expect(late).toMatchObject({ date: "2027-01-15", start: "22:00", end: "23:00" });
  });

  it("carries the session title and the saved booking", () => {
    const booked = toBookingRequest(
      row({
        title: " Intro to Figma ",
        emsBooking: {
          emsReservationId: 619612,
          emsSummaryLink: "/web/ReservationSummary.aspx?data=x",
          emsRoomId: 6845,
          roomName: "ECSC B12",
          approvalStatus: "Pending",
        },
      }),
      12,
    );
    expect(booked).toMatchObject({
      title: "Intro to Figma",
      emsReservationId: 619612,
      emsRoomId: 6845,
      roomName: "ECSC B12",
      emsApprovalStatus: "pending",
    });
  });
});

describe("educationSource", () => {
  it("is for Core only", async () => {
    vi.mocked(isCore).mockResolvedValue(false);
    expect(await educationSource.canUse("u1")).toBe(false);
    vi.mocked(isCore).mockResolvedValue(true);
    expect(await educationSource.canUse("u1")).toBe(true);
  });

  it("lists draft and published offerings with upcoming sessions, soonest first, counting upcoming unbooked and denied sessions as left to book", async () => {
    const now = new Date("2027-01-01T00:00:00Z");
    db.educationOffering.findMany.mockResolvedValue([
      {
        id: "late",
        title: "Python",
        type: "Miniseries",
        sessions: [{ datetime: new Date("2027-02-01T00:00:00Z"), endsAt: new Date("2027-02-01T00:00:00Z"), emsBooking: null }],
      },
      {
        id: "soon",
        title: "Web",
        type: "Workshop",
        sessions: [
          { datetime: new Date("2026-12-20T00:00:00Z"), endsAt: new Date("2026-12-20T00:00:00Z"), emsBooking: null },
          { datetime: new Date("2027-01-10T00:00:00Z"), endsAt: new Date("2027-01-10T00:00:00Z"), emsBooking: { approvalStatus: "Confirmed" } },
          { datetime: new Date("2027-01-17T00:00:00Z"), endsAt: new Date("2027-01-17T00:00:00Z"), emsBooking: { approvalStatus: "Denied" } },
          { datetime: new Date("2027-01-24T00:00:00Z"), endsAt: new Date("2027-01-24T00:00:00Z"), emsBooking: null },
        ],
      },
    ]);
    const items = await educationSource.list(now);
    expect(items).toEqual([
      { id: "soon", title: "Web", type: "Workshop", sessionCount: 4, unbookedCount: 2, firstSessionAt: "2026-12-20T00:00:00.000Z" },
      { id: "late", title: "Python", type: "Miniseries", sessionCount: 1, unbookedCount: 1, firstSessionAt: "2027-02-01T00:00:00.000Z" },
    ]);
    const where = db.educationOffering.findMany.mock.calls[0][0].where;
    expect(where.status).toEqual({ in: ["Draft", "Published"] });
    expect(where.sessions.some).toEqual({ endsAt: { gte: now } });
  });

  it("gets an offering with capacity as headcount", async () => {
    db.educationOffering.findFirst.mockResolvedValue({ id: "o1", title: "Web", capacity: 25, sessions: [row()] });
    const got = await educationSource.get("o1");
    expect(got).toMatchObject({ id: "o1", title: "Web", headcount: 25 });
    expect(got!.sessions[0]).toMatchObject({ sessionId: "s1", headcount: 25 });
    expect(db.educationOffering.findFirst.mock.calls[0][0].where).toEqual({ id: "o1", status: { in: ["Draft", "Published"] } });
  });

  it("returns null for a missing or archived offering", async () => {
    db.educationOffering.findFirst.mockResolvedValue(null);
    expect(await educationSource.get("o1")).toBeNull();
  });

  it("checks every session belongs to the offering", async () => {
    db.educationSession.count.mockResolvedValue(1);
    expect(await educationSource.sessionIdsBelongTo("o1", ["s1", "s2"])).toBe(false);
    db.educationSession.count.mockResolvedValue(2);
    expect(await educationSource.sessionIdsBelongTo("o1", ["s1", "s2"])).toBe(true);
    expect(db.educationSession.count).toHaveBeenCalledWith({ where: { offeringId: "o1", id: { in: ["s1", "s2"] } } });
  });

  it("writes the room name into the session location", async () => {
    const tx = { educationSession: { update: vi.fn() } };
    await educationSource.applyRoom(tx as never, "s1", "ECSC B12");
    expect(tx.educationSession.update).toHaveBeenCalledWith({ where: { id: "s1" }, data: { location: "ECSC B12" } });
  });
});
