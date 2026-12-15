import { prisma } from "~/lib/db.server";
import { isCore } from "~/lib/roles";
import { APPLICATION_TZ, getZonedParts } from "~/lib/timezone";
import { sessionEnd } from "~/education/lib/session-invites";
import { toApiStatus, type BookingRequest } from "~/ems/booking-request";
import type { EmsBookingSource } from "./types";

const pad = (n: number) => String(n).padStart(2, "0");

function wallClock(date: Date): { date: string; time: string } {
  const p = getZonedParts(date, APPLICATION_TZ);
  return { date: `${p.year}-${pad(p.month)}-${pad(p.day)}`, time: `${pad(p.hour)}:${pad(p.minute)}` };
}

type SessionRow = {
  id: string;
  sequence: number;
  title: string | null;
  datetime: Date;
  endsAt: Date | null;
  emsBooking: {
    emsReservationId: number;
    emsSummaryLink: string | null;
    emsRoomId: number;
    roomName: string;
    approvalStatus: "Confirmed" | "Pending" | "Denied";
  } | null;
};

export function toBookingRequest(s: SessionRow, headcount: number): BookingRequest {
  const start = wallClock(s.datetime);
  const end = wallClock(sessionEnd(s));
  const b = s.emsBooking;
  return {
    sessionId: s.id,
    title: s.title?.trim() || `Session ${s.sequence}`,
    date: start.date,
    start: start.time,
    end: end.time,
    headcount,
    emsReservationId: b?.emsReservationId ?? null,
    emsSummaryLink: b?.emsSummaryLink ?? null,
    emsRoomId: b?.emsRoomId ?? null,
    roomName: b?.roomName ?? null,
    emsApprovalStatus: b ? toApiStatus(b.approvalStatus) : null,
  };
}

const BOOKABLE_STATUSES = ["Draft", "Published"] as const;

export const educationSource: EmsBookingSource = {
  kind: "education",
  linkField: "educationSessionId",

  canUse: (userId, request) => isCore(userId, request),

  async list(now = new Date()) {
    const offerings = await prisma.educationOffering.findMany({
      where: {
        status: { in: [...BOOKABLE_STATUSES] },
        sessions: { some: { OR: [{ endsAt: { gte: now } }, { endsAt: null, datetime: { gte: now } }] } },
      },
      select: {
        id: true,
        title: true,
        type: true,
        sessions: {
          orderBy: { datetime: "asc" },
          select: { datetime: true, endsAt: true, emsBooking: { select: { approvalStatus: true } } },
        },
      },
    });
    return offerings
      .map((o) => ({
        id: o.id,
        title: o.title,
        type: o.type,
        sessionCount: o.sessions.length,
        unbookedCount: o.sessions.filter(
          (s) => sessionEnd(s) >= now && (!s.emsBooking || s.emsBooking.approvalStatus === "Denied"),
        ).length,
        firstSessionAt: o.sessions[0]?.datetime.toISOString() ?? null,
      }))
      .sort((a, b) => (a.firstSessionAt ?? "").localeCompare(b.firstSessionAt ?? ""));
  },

  async get(id) {
    const offering = await prisma.educationOffering.findFirst({
      where: { id, status: { in: [...BOOKABLE_STATUSES] } },
      select: {
        id: true,
        title: true,
        capacity: true,
        sessions: {
          orderBy: { sequence: "asc" },
          select: {
            id: true,
            sequence: true,
            title: true,
            datetime: true,
            endsAt: true,
            emsBooking: {
              select: { emsReservationId: true, emsSummaryLink: true, emsRoomId: true, roomName: true, approvalStatus: true },
            },
          },
        },
      },
    });
    if (!offering) return null;
    return {
      id: offering.id,
      title: offering.title,
      headcount: offering.capacity,
      sessions: offering.sessions.map((s) => toBookingRequest(s, offering.capacity)),
    };
  },

  async sessionIdsBelongTo(id, sessionIds) {
    const count = await prisma.educationSession.count({ where: { offeringId: id, id: { in: sessionIds } } });
    return count === sessionIds.length;
  },

  async applyRoom(tx, sessionId, roomName) {
    await tx.educationSession.update({ where: { id: sessionId }, data: { location: roomName } });
  },
};
