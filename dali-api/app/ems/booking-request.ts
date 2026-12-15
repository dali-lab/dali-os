import type { EmsApprovalStatus } from "~/generated/prisma/enums";

export type ApiApprovalStatus = "confirmed" | "pending" | "denied";

export type BookingRequest = {
  sessionId: string;
  title: string;
  date: string;
  start: string;
  end: string;
  headcount: number;
  emsReservationId: number | null;
  emsSummaryLink: string | null;
  emsRoomId: number | null;
  roomName: string | null;
  emsApprovalStatus: ApiApprovalStatus | null;
};

export type BookingSaveSession = {
  sessionId: string;
  emsRoomId: number;
  roomName: string;
  approvalStatus: EmsApprovalStatus;
};

export type BookingSave = {
  emsReservationId: number;
  emsSummaryLink: string | null;
  sessions: BookingSaveSession[];
};

const TO_DB: Record<ApiApprovalStatus, EmsApprovalStatus> = {
  confirmed: "Confirmed",
  pending: "Pending",
  denied: "Denied",
};

export function toApiStatus(status: EmsApprovalStatus): ApiApprovalStatus {
  return status.toLowerCase() as ApiApprovalStatus;
}

export function parseApiStatus(value: unknown): EmsApprovalStatus | null {
  return typeof value === "string" && Object.hasOwn(TO_DB, value) ? TO_DB[value as ApiApprovalStatus] : null;
}

export const SUMMARY_LINK_PREFIX = "/web/ReservationSummary.aspx";
const MAX_SESSIONS = 200;
const MAX_ROOM_NAME = 200;

const isPositiveInt = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v > 0;

export function parseBookingSave(body: unknown): { ok: true; value: BookingSave } | { ok: false; error: string } {
  if (!body || typeof body !== "object") return { ok: false, error: "Send a JSON object." };
  const b = body as Record<string, unknown>;

  if (!isPositiveInt(b.emsReservationId)) return { ok: false, error: "emsReservationId must be a positive integer." };

  let emsSummaryLink: string | null = null;
  if (b.emsSummaryLink != null) {
    if (typeof b.emsSummaryLink !== "string" || !b.emsSummaryLink.startsWith(SUMMARY_LINK_PREFIX)) {
      return { ok: false, error: `emsSummaryLink must start with ${SUMMARY_LINK_PREFIX}.` };
    }
    emsSummaryLink = b.emsSummaryLink;
  }

  if (!Array.isArray(b.sessions) || b.sessions.length === 0) return { ok: false, error: "sessions must be a non-empty list." };
  if (b.sessions.length > MAX_SESSIONS) return { ok: false, error: `Send at most ${MAX_SESSIONS} sessions.` };

  const sessions: BookingSaveSession[] = [];
  const seen = new Set<string>();
  for (const raw of b.sessions) {
    if (!raw || typeof raw !== "object") return { ok: false, error: "Each session must be an object." };
    const s = raw as Record<string, unknown>;
    if (typeof s.sessionId !== "string" || !s.sessionId) return { ok: false, error: "Each session needs a sessionId." };
    if (seen.has(s.sessionId)) return { ok: false, error: "A session is listed twice." };
    seen.add(s.sessionId);
    if (!isPositiveInt(s.emsRoomId)) return { ok: false, error: "emsRoomId must be a positive integer." };
    const roomName = typeof s.roomName === "string" ? s.roomName.trim() : "";
    if (!roomName || roomName.length > MAX_ROOM_NAME) return { ok: false, error: "Each session needs a roomName." };
    const status = parseApiStatus(s.approvalStatus);
    if (status !== "Confirmed" && status !== "Pending") {
      return { ok: false, error: "approvalStatus must be confirmed or pending." };
    }
    sessions.push({ sessionId: s.sessionId, emsRoomId: s.emsRoomId, roomName, approvalStatus: status });
  }

  return { ok: true, value: { emsReservationId: b.emsReservationId, emsSummaryLink, sessions } };
}
