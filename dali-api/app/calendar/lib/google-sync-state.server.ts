import { prisma } from "~/lib/db.server";
import { memberActor, withEvents } from "~/lib/events/emit.server";
import { recordMeetingCancelled } from "~/calendar/lib/meeting-events.server";
import { markCalendarChanged } from "~/calendar/lib/external-cache.server";
import { isGeneralCalendarEvent } from "~/calendar/lib/general-calendar";
import { googleReconcileEnabled } from "~/calendar/lib/google-reconcile.server";
import { revokedLinkIds } from "~/calendar/lib/google-read-error";
import { MAYBE_DELETED_TEXT } from "~/calendar/lib/google-sync-copy";
import {
  describeContinuation,
  maybeDeletedVisible,
  summarizeGoogleUpdate,
  unreachableText,
  UPDATED_WINDOW_MS,
  type ContinuationNote,
} from "~/calendar/lib/google-sync-ux";

export type GoogleSyncState = {
  updated: { what: "Time" | "Title" | "Guests" | null; atIso: string } | null;
  continuation: ContinuationNote | null;
  unreachable: { kind: "reconnect" | "other"; text: string } | null;
  maybeDeleted: { text: string } | null;
};

const rowSelect = {
  id: true,
  selectedAt: true,
  recurrenceRule: true,
  durationMinutes: true,
  exceptions: { select: { originalStart: true, overrideStart: true, overrideDurationMin: true, cancelled: true } },
} as const;

export async function loadGoogleSyncState(args: {
  meetingId: string;
  viewerId: string;
  isCore: boolean;
  now?: Date;
}): Promise<GoogleSyncState | null> {
  if (!(await googleReconcileEnabled())) return null;
  const now = args.now ?? new Date();
  const meeting = await prisma.scheduledMeeting.findUnique({
    where: { id: args.meetingId },
    select: {
      ...rowSelect,
      organizerId: true,
      status: true,
      externalEventId: true,
      organizerCalendarId: true,
      continuesFromId: true,
      googleReadFailures: true,
      googleReadError: true,
      googleMaybeDeletedAt: true,
      googleMaybeDeletedDismissedAt: true,
      continuesFrom: { select: rowSelect },
      continuations: {
        where: { status: { not: "Cancelled" } },
        orderBy: { selectedAt: "asc" },
        take: 1,
        select: rowSelect,
      },
    },
  });
  if (!meeting) return null;

  const isOrganizer = meeting.organizerId === args.viewerId;
  const canAct = isOrganizer || (args.isCore && isGeneralCalendarEvent(meeting.organizerCalendarId));

  const logs = meeting.externalEventId
    ? await prisma.googleReconcileLog.findMany({
        where: {
          scheduledMeetingId: meeting.id,
          createdAt: { gte: new Date(now.getTime() - UPDATED_WINDOW_MS) },
          kind: { in: ["exception", "clear_exception", "fields", "restart_in_place", "guests"] },
        },
        orderBy: { createdAt: "desc" },
        take: 30,
        select: { kind: true, runId: true, after: true, createdAt: true },
      })
    : [];
  const summary = summarizeGoogleUpdate(logs, now);

  const child = meeting.continuations[0];
  const parent = meeting.continuesFrom;
  const continuation = child
    ? describeContinuation({ side: "parent", parent: meeting, continuation: child, otherId: child.id })
    : parent
      ? describeContinuation({ side: "continuation", parent, continuation: meeting, otherId: parent.id })
      : null;

  const revoked = revokedLinkIds(meeting.googleReadError);
  const ownsRevoked =
    canAct && revoked.length > 0
      ? (await prisma.userCalendarLink.count({ where: { id: { in: revoked }, userId: args.viewerId } })) > 0
      : false;

  return {
    updated: summary ? { what: summary.what, atIso: summary.at.toISOString() } : null,
    continuation,
    unreachable: unreachableText({
      failures: meeting.googleReadFailures,
      canAct: canAct && meeting.status !== "Cancelled",
      viewerOwnsRevokedLink: ownsRevoked,
    }),
    maybeDeleted: maybeDeletedVisible({
      isOrganizer,
      status: meeting.status,
      flaggedAt: meeting.googleMaybeDeletedAt,
      dismissedAt: meeting.googleMaybeDeletedDismissedAt,
    })
      ? { text: MAYBE_DELETED_TEXT }
      : null,
  };
}

export type MaybeDeletedResult = { ok: true } | { ok: false; error: string; status: number };

async function flaggedMeeting(meetingId: string, viewerId: string) {
  if (!(await googleReconcileEnabled())) return { error: { ok: false, error: "Not found", status: 404 } as const };
  const meeting = await prisma.scheduledMeeting.findUnique({
    where: { id: meetingId },
    select: {
      organizerId: true,
      participantUserIds: true,
      status: true,
      googleMaybeDeletedAt: true,
      googleMaybeDeletedDismissedAt: true,
    },
  });
  if (!meeting) return { error: { ok: false, error: "Not found", status: 404 } as const };
  if (meeting.organizerId !== viewerId) return { error: { ok: false, error: "Forbidden", status: 403 } as const };
  const visible = maybeDeletedVisible({
    isOrganizer: true,
    status: meeting.status,
    flaggedAt: meeting.googleMaybeDeletedAt,
    dismissedAt: meeting.googleMaybeDeletedDismissedAt,
  });
  if (!visible) return { error: { ok: false, error: "Nothing to confirm for this meeting", status: 409 } as const };
  return { meeting };
}

export async function keepMaybeDeletedMeeting(meetingId: string, viewerId: string, now = new Date()): Promise<MaybeDeletedResult> {
  const found = await flaggedMeeting(meetingId, viewerId);
  if (found.error) return found.error;
  await prisma.scheduledMeeting.update({ where: { id: meetingId }, data: { googleMaybeDeletedDismissedAt: now } });
  return { ok: true };
}

export async function cancelMaybeDeletedMeeting(meetingId: string, viewerId: string): Promise<MaybeDeletedResult> {
  const found = await flaggedMeeting(meetingId, viewerId);
  if (found.error) return found.error;
  await withEvents(async (tx) => {
    await tx.scheduledMeeting.update({
      where: { id: meetingId },
      data: { status: "Cancelled", cancelReason: "CancelledInDali", googleMaybeDeletedAt: null },
    });
    await recordMeetingCancelled(tx, { meetingId, actor: memberActor(viewerId), scope: "all" });
  });
  await markCalendarChanged(viewerId, [found.meeting.organizerId, ...found.meeting.participantUserIds]);
  return { ok: true };
}
