import type { Route } from "./+types/api.attendance.feed";
import { requireAuth, forbidden, isLabMemberSession } from "~/lib/auth";
import { isCore } from "~/lib/roles";
import { loadAttendanceCard, loadAttendanceFeed } from "~/lib/attendance-feed.server";
import { parseOccurrenceParam } from "~/calendar/lib/meeting-occurrences";

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return auth.response;
  if (!(await isLabMemberSession(auth, request))) return forbidden(request);

  const url = new URL(request.url);
  const core = await isCore(auth.user.sub, request);
  const viewer = { userId: auth.user.sub, core };
  const meetingId = url.searchParams.get("meetingId");
  if (meetingId) {
    const occurrenceStart = parseOccurrenceParam(url.searchParams.get("occurrenceStart"));
    if (!occurrenceStart) return Response.json({ error: "Missing occurrenceStart" }, { status: 400 });
    const card = await loadAttendanceCard(viewer, meetingId, occurrenceStart);
    return Response.json({ card }, { status: card ? 200 : 404 });
  }
  return Response.json(
    await loadAttendanceFeed(viewer, {
      q: url.searchParams.get("q") ?? "",
      cursor: url.searchParams.get("cursor") ?? "",
    }),
  );
}
