import { prisma } from "~/lib/db.server";
import { resolveGroupMembers } from "~/lib/groups.server";
import { fullName } from "~/lib/display";
import { resolvePhotoUrl } from "~/lib/photo";
import { resolvePageGeneralAccess, type PageShape } from "~/lib/pageAccess.server";
import { simpleFilingEnabled } from "~/calendar/lib/simple-filing.server";
import { seriesRuleOf } from "~/calendar/lib/series-offer.server";
import type { NoteMeetingInfo } from "~/components/notebooks/note-meeting-info";

const FACES = 6;

/** What a meeting note page says about its notebook: who can open it when only the people invited can, and where the meeting's new pages go. Null with the flag off. */
export async function noteMeetingInfo(input: {
  notebook: PageShape;
  meetingId: string;
  viewerId: string;
  request?: Request;
}): Promise<NoteMeetingInfo | null> {
  const { notebook, meetingId, viewerId, request } = input;
  if (!(await simpleFilingEnabled(viewerId, request))) return null;
  const meeting = await prisma.scheduledMeeting.findUnique({
    where: { id: meetingId },
    select: {
      organizerId: true,
      participantUserIds: true,
      scopeType: true,
      scopeId: true,
      notebookId: true,
    },
  });
  if (!meeting) return null;

  const restricted =
    notebook.workspaceType === "Lab" && (await resolvePageGeneralAccess(notebook)).linkAccess !== "LabMembers";
  const [invited, series] = await Promise.all([
    restricted ? invitedPeople(meeting, notebook.id) : null,
    meeting.notebookId === notebook.id ? seriesRuleOf(meetingId, viewerId, request) : null,
  ]);
  const rule = series
    ? { meetingId, notebookTitle: series.notebookTitle, setByName: series.setByName, setAt: series.setAt, canStop: series.canStop }
    : null;
  return { restricted: invited, rule };
}

async function invitedPeople(
  meeting: { organizerId: string; participantUserIds: string[]; scopeType: string; scopeId: string | null },
  notebookId: string,
): Promise<NonNullable<NoteMeetingInfo["restricted"]>> {
  const [members, shares] = await Promise.all([
    meeting.scopeType === "Group" && meeting.scopeId ? resolveGroupMembers(meeting.scopeId) : [],
    prisma.pageShare.findMany({
      where: { pageId: notebookId, principalType: "User" },
      select: { principalId: true },
    }),
  ]);
  const ids = [...new Set([meeting.organizerId, ...meeting.participantUserIds, ...members])];
  const total = new Set([...ids, ...shares.map((s) => s.principalId)]).size;
  const users = await prisma.user.findMany({
    where: { id: { in: ids.slice(0, FACES) } },
    select: { id: true, firstName: true, lastName: true, daliEmail: true, photoUrl: true },
  });
  const byId = new Map(users.map((u) => [u.id, u]));
  const people = await Promise.all(
    ids.slice(0, FACES).flatMap((id) => {
      const u = byId.get(id);
      return u
        ? [
            (async () => ({
              id,
              name: fullName(u) || u.daliEmail || id,
              photoUrl: await resolvePhotoUrl(u.photoUrl),
            }))(),
          ]
        : [];
    }),
  );
  return { total, people };
}
