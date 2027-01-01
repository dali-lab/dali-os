import { prisma } from "~/lib/db.server";
import { getAppEnv, getFrontendUrl } from "~/lib/app-env";
import { getGmailAccessToken } from "~/lib/gmail";
import { getCalendarSender, noteSenderHealth } from "~/lib/gmail-integration.server";
import {
  createGoogleCalendarEvent,
  deleteGoogleCalendarEvent,
  patchGoogleCalendarEvent,
} from "~/calendar/lib/google-calendar.server";
import { recipientEmail } from "./notifications.server";
import { inviteStatus, planSessionInvite, type InviteEvent } from "./session-invites";
import { sessionEnd } from "./session-time";
import { jobFailures } from "~/lib/job-failures.server";
import type { JobResult } from "~/jobs/registry";

const MAX_GOOGLE_CALLS = 60;
const LOOKBACK_MS = 24 * 3_600_000;

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));
const isGone = (err: unknown) => /\((404|410)\)/.test(errorMessage(err));

const PERSON = { id: true, firstName: true, daliEmail: true, dartmouthEmail: true, personalEmail: true, netId: true } as const;

const INVITEES = {
  applications: { where: { status: "Approved" as const }, select: { applicant: { select: PERSON } } },
  instructors: { select: { user: { select: PERSON } } },
};

type Person = { id: string; firstName: string; daliEmail: string | null; dartmouthEmail: string | null; personalEmail: string | null; netId: string | null };

export function inviteeEmails(offering: { applications: { applicant: Person }[]; instructors: { user: Person }[] }): string[] {
  if (offering.applications.length === 0) return [];
  return [...offering.applications.map((a) => a.applicant), ...offering.instructors.map((i) => i.user)]
    .map((p) => recipientEmail(p))
    .filter((e): e is string => !!e);
}

export const invitesGoOut = () => getAppEnv() === "prod";

export async function syncSessionInvites({ now, offeringId }: { now: Date; offeringId?: string }): Promise<JobResult> {
  if (!invitesGoOut()) return { note: "Session invites only go out from prod" };
  const sender = await getCalendarSender("Education");
  if (!sender) throw new Error("No Education sender with calendar access. Connect one in Admin → Email senders");

  let accessToken: string;
  try {
    accessToken = await getGmailAccessToken(sender.refreshToken);
  } catch (err) {
    await noteSenderHealth(sender.id, errorMessage(err));
    throw err;
  }
  const auth = { accessToken };
  const toGoogle = (e: InviteEvent) => ({
    summary: e.summary,
    description: e.description,
    location: e.location,
    startIso: e.startIso,
    endIso: e.endIso,
    attendees: e.attendees.map((email) => ({ email })),
  });

  const failures = jobFailures("session-invite-sync");
  let calls = 0;
  let changed = 0;

  const cancellations = offeringId
    ? []
    : await prisma.educationInviteCancellation.findMany({
        orderBy: { createdAt: "asc" },
        take: MAX_GOOGLE_CALLS,
      });
  for (const c of cancellations) {
    calls += 1;
    try {
      await deleteGoogleCalendarEvent({ ...auth, eventId: c.eventId, sendUpdates: "all" });
      await prisma.educationInviteCancellation.delete({ where: { eventId: c.eventId } });
      changed += 1;
    } catch (err) {
      failures.record(`cancel ${c.eventId}`, err);
    }
  }

  const sessions = await prisma.educationSession.findMany({
    where: {
      ...(offeringId ? { offeringId } : {}),
      datetime: { gt: new Date(now.getTime() - LOOKBACK_MS) },
      OR: [{ offering: { status: "Published", closedOutAt: null } }, { inviteEventId: { not: null } }],
    },
    orderBy: { datetime: "asc" },
    select: {
      id: true,
      sequence: true,
      title: true,
      datetime: true,
      endsAt: true,
      location: true,
      notes: true,
      inviteEventId: true,
      inviteSignature: true,
      offering: {
        select: {
          id: true,
          title: true,
          status: true,
          closedOutAt: true,
          ...INVITEES,
        },
      },
    },
  });

  let capped = false;
  for (const s of sessions) {
    if (sessionEnd(s) <= now) continue;
    const plan = planSessionInvite({
      session: s,
      live: s.offering.status === "Published" && s.offering.closedOutAt === null,
      offering: { title: s.offering.title, url: `${getFrontendUrl()}/education/${s.offering.id}` },
      attendees: inviteeEmails(s.offering),
      now,
    });
    if (plan.kind === "skip") continue;
    if (calls >= MAX_GOOGLE_CALLS) {
      capped = true;
      break;
    }
    calls += 1;
    try {
      if (plan.kind === "delete") {
        await deleteGoogleCalendarEvent({ ...auth, eventId: plan.eventId, sendUpdates: "all" });
        await prisma.educationSession.update({
          where: { id: s.id },
          data: { inviteEventId: null, inviteSignature: null },
        });
      } else {
        let eventId = plan.kind === "patch" ? plan.eventId : null;
        if (eventId) {
          try {
            await patchGoogleCalendarEvent({ ...auth, eventId, ...toGoogle(plan.event), sendUpdates: "all" });
          } catch (err) {
            if (!isGone(err)) throw err;
            eventId = null;
          }
        }
        if (!eventId) {
          const created = await createGoogleCalendarEvent({
            ...auth,
            ...toGoogle(plan.event),
            guestsCanSeeOtherGuests: false,
            privateProperties: { daliEducationSessionId: s.id },
            sendUpdates: "all",
          });
          eventId = created.eventId;
        }
        await prisma.educationSession.update({
          where: { id: s.id },
          data: { inviteEventId: eventId, inviteSignature: plan.signature },
        });
      }
      changed += 1;
    } catch (err) {
      failures.record(`session ${s.id}`, err);
    }
  }

  await noteSenderHealth(sender.id, failures.count > 0 ? `${failures.count} session invite updates failed` : null);
  return {
    items: changed,
    ...failures.result(),
    ...(capped ? { note: `stopped at ${MAX_GOOGLE_CALLS} calendar calls, the rest go next run` } : {}),
  };
}

export type OfferingInviteStatus = ReturnType<typeof inviteStatus> & { sendsFromHere: boolean };

export async function offeringInviteStatus(offeringId: string, now: Date): Promise<OfferingInviteStatus | null> {
  const offering = await prisma.educationOffering.findUnique({
    where: { id: offeringId },
    select: {
      status: true,
      closedOutAt: true,
      sessions: { select: { datetime: true, endsAt: true, inviteSignature: true } },
      ...INVITEES,
    },
  });
  if (!offering || offering.status !== "Published" || offering.closedOutAt) return null;
  return { ...inviteStatus(offering.sessions, inviteeEmails(offering), now), sendsFromHere: invitesGoOut() };
}
