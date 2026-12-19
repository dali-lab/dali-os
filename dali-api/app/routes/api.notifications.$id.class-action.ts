import type { Route } from "./+types/api.notifications.$id.class-action";
import { z } from "zod";
import { prisma } from "~/lib/db.server";
import { requireAuth, forbidden, isLabMemberSession } from "~/lib/auth";
import { withCors, handlePreflight } from "~/lib/cors";
import { parseJson } from "~/lib/validate";
import { publishNotificationChange } from "~/lib/notify-stream.server";
import {
  MemberClassError,
  keepClassVersion,
  loadPendingChanges,
  optOutOfClassTerm,
  refreshClass,
} from "~/lib/member-class.server";

const Schema = z.object({ action: z.enum(["update", "keep", "not-taking"]) });

function updatedSummary(pending: { kinds: string[] } | null, rooms: string[]): string {
  if (pending?.kinds.length === 1 && pending.kinds[0] === "room" && rooms.length === 1) {
    return `Updated. Every meeting is now in ${rooms[0]}.`;
  }
  if (pending?.kinds.length === 1 && pending.kinds[0] === "time") return "Updated. Your calendar has the new time.";
  return "Updated. Your calendar now matches Dartmouth.";
}

export async function action({ request, params }: Route.ActionArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;

  const auth = await requireAuth(request);
  if (!auth.ok) return withCors(request, auth.response);
  if (!(await isLabMemberSession(auth, request))) return forbidden(request);

  if (request.method !== "POST") {
    return withCors(request, Response.json({ error: "Method not allowed" }, { status: 405 }));
  }

  const body = await parseJson(request, Schema);
  if (body instanceof Response) return withCors(request, body);

  const userId = auth.user.sub;
  const notif = await prisma.notification.findUnique({
    where: { id: params.id! },
    select: { id: true, recipientUserId: true, eventType: true, memberClassId: true, termId: true },
  });
  if (!notif) return withCors(request, Response.json({ error: "Not found" }, { status: 404 }));
  if (notif.recipientUserId !== userId) return forbidden(request);

  const bad = (error: string) => withCors(request, Response.json({ error }, { status: 400 }));

  try {
    let summary: string;
    if (body.action === "not-taking") {
      if (notif.eventType !== "class.add_reminder" || !notif.termId) return bad("This notification can't do that.");
      const term = await optOutOfClassTerm(userId, notif.termId, true);
      summary = `Got it. We won't remind you to add ${term.code} classes.`;
    } else {
      if (notif.eventType !== "class.schedule_changed" || !notif.memberClassId) {
        return bad("This notification can't do that.");
      }
      const cls = await prisma.memberClass.findFirst({
        where: { id: notif.memberClassId, userId },
        select: { id: true, termId: true, periodCode: true, offeringCrn: true, meetings: true, keptOfferingFingerprint: true },
      });
      if (!cls) return bad("That class is no longer on your calendar.");

      if (body.action === "keep") {
        await keepClassVersion(userId, cls.id);
        summary = "Kept your version. We'll tell you if Dartmouth changes it again.";
      } else {
        const pending = (await loadPendingChanges([cls])).get(cls.id)?.pendingChange ?? null;
        await refreshClass(userId, cls.id);
        const after = await prisma.memberClass.findFirst({ where: { id: cls.id }, select: { meetings: true } });
        const meetings = Array.isArray(after?.meetings) ? (after.meetings as { location?: string | null }[]) : [];
        const rooms = [...new Set(meetings.map((m) => m.location).filter((l): l is string => Boolean(l)))];
        summary = updatedSummary(pending, rooms);
      }
    }

    await prisma.notification.update({ where: { id: notif.id }, data: { readAt: new Date() } });
    publishNotificationChange([userId]);
    return withCors(request, Response.json({ ok: true, summary }));
  } catch (err) {
    if (err instanceof MemberClassError) return bad(err.message);
    throw err;
  }
}
