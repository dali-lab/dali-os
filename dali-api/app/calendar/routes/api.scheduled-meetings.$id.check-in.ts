import type { Route } from "./+types/api.scheduled-meetings.$id.check-in";
import { requireAuth, forbidden, isLabMemberSession } from "~/lib/auth";
import { withCors, handlePreflight } from "~/lib/cors";
import { selfCheckIn } from "~/calendar/lib/attendance-write.server";

// POST /api/scheduled-meetings/:id/check-in
//
// Self-serve attendance for events too large to check off by hand (e.g. an
// all-lab Group meeting) — an alternative to the organizer/Core-facing
// AttendanceChecklist toggle route for meetings created with
// attendanceMode: "SelfCheckIn". The QR code / link shown on the meeting-note
// page just deep-links here with the meeting id; there is no token/secret
// checked server-side — the real authentication is the caller's own session,
// so a userId is always taken from auth.user.sub, never from the request
// body, and this can never mark someone else present.

export async function action({ request, params }: Route.ActionArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;

  const auth = await requireAuth(request);
  if (!auth.ok) return withCors(request, auth.response);
  if (!(await isLabMemberSession(auth, request))) return forbidden(request);

  if (request.method !== "POST") {
    return withCors(request, Response.json({ error: "Method not allowed" }, { status: 405 }));
  }

  const result = await selfCheckIn(params.id, auth.user.sub);
  if (result.kind === "not_found") {
    return withCors(request, Response.json({ error: "Not found" }, { status: 404 }));
  }
  if (result.kind === "closed") {
    return withCors(request, Response.json({ error: "Check-in window has closed" }, { status: 403 }));
  }
  if (result.kind === "invalid") {
    return withCors(request, Response.json({ error: result.error }, { status: 400 }));
  }
  return withCors(request, Response.json({ ok: true }));
}
