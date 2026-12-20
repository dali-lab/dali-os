import { describe, expect, it } from "vitest";
import { prisma } from "~/lib/db.server";
import { saveEmsBookings } from "~/ems/booking.server";
import { educationSource } from "~/ems/sources/education.server";
import { makeOffering, makeUser } from "../../../integration/factories-misc";

async function setup() {
  const user = await makeUser();
  const offering = await makeOffering(user.id);
  const sessions = await Promise.all(
    [1, 2].map((sequence) =>
      prisma.educationSession.create({
        data: { offeringId: offering.id, sequence, datetime: new Date("2027-01-15T21:00:00Z"), endsAt: new Date("2027-01-15T22:00:00Z"), location: "TBD" },
      }),
    ),
  );
  return { user, offering, sessions };
}

const body = (sessionIds: string[], emsReservationId = 619612) => ({
  emsReservationId,
  emsSummaryLink: "/web/ReservationSummary.aspx?data=x",
  sessions: sessionIds.map((sessionId) => ({ sessionId, emsRoomId: 6845, roomName: "ECSC B12", approvalStatus: "Confirmed" as const })),
});

describe("EMS bookings", () => {
  it("saves one booking per session, sets each location, and skips a second save", async () => {
    const { user, offering, sessions } = await setup();
    const ids = sessions.map((s) => s.id);

    expect(await saveEmsBookings(educationSource, offering.id, body(ids), user.id)).toEqual({ ok: true, saved: ids, skipped: [] });
    expect(await saveEmsBookings(educationSource, offering.id, body(ids, 700000), user.id)).toEqual({ ok: true, saved: [], skipped: ids });

    const rows = await prisma.emsBooking.findMany({ orderBy: { createdAt: "asc" } });
    expect(rows.map((r) => r.emsReservationId)).toEqual([619612, 619612]);
    const locations = await prisma.educationSession.findMany({ where: { offeringId: offering.id }, select: { location: true } });
    expect(locations.every((s) => s.location === "ECSC B12")).toBe(true);
  });

  it("allows one booking per session", async () => {
    const { sessions } = await setup();
    const data = { educationSessionId: sessions[0].id, emsReservationId: 1, emsRoomId: 2, roomName: "R", approvalStatus: "Pending" as const };
    await prisma.emsBooking.create({ data });
    await expect(prisma.emsBooking.create({ data })).rejects.toMatchObject({ code: "P2002" });
  });

  it("deletes the booking with its session", async () => {
    const { sessions } = await setup();
    await prisma.emsBooking.create({
      data: { educationSessionId: sessions[0].id, emsReservationId: 1, emsRoomId: 2, roomName: "R", approvalStatus: "Confirmed" },
    });
    await prisma.educationSession.delete({ where: { id: sessions[0].id } });
    expect(await prisma.emsBooking.count()).toBe(0);
  });
});
