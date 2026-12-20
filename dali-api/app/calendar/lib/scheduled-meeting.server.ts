// Shared helper for creating a ScheduledMeeting. Called by the web API
// (app/calendar/routes/api.scheduled-meetings.ts) and the MCP schedule_meeting
// tool. Handles scope resolution, optional Google Calendar push, and
// participant notification fan-out.

import { prisma } from "~/lib/db.server";
import { memberActor, SYSTEM, withEvents, type EventTx } from "~/lib/events/emit.server";
import { recordMeetingCancelled, recordMeetingCreated, recordMeetingUpdated } from "~/calendar/lib/meeting-events.server";
import { markCalendarChanged } from "~/calendar/lib/external-cache.server";
import { notify } from "~/lib/notify.server";
import { resolveGroupMembers } from "~/lib/groups.server";
import {
  createGoogleCalendarEvent,
  patchGoogleCalendarEvent,
  getGoogleEvent,
  deleteGoogleCalendarEvent,
} from "~/calendar/lib/google-calendar.server";
import { resolveUserTimeZone } from "~/lib/timezone";
import { isCore } from "~/lib/roles";
import { isGeneralCalendarEvent } from "~/calendar/lib/general-calendar";
import { loadEditableNotebook, NotebookError } from "~/calendar/lib/notebooks.server";
import { isExistingChoice, type NotebookChoice, type NotebookSpaceChoice } from "~/calendar/lib/notebook-choice";
import { normalizeGuestEmails } from "~/calendar/lib/guest-emails";
import { syncMeetingShares } from "~/calendar/lib/meeting-shares.server";
import { markPushPending, readBeforeWrite, recordPushedSnapshot } from "~/calendar/lib/google-reconcile.server";
import {
  googleSeriesBase,
  googleSeriesBaseUID,
  googleInstanceOriginalStart,
  lineageRowAt,
  rruleWithUntil,
  followingRule,
  tracksAttendance,
  ownsGoogleEvent,
  buildRule,
} from "~/calendar/lib/meeting-occurrences";
import { cancelTrackedMeeting, updateTrackedMeeting } from "~/calendar/lib/tracked-edit-write.server";
import { trackedBlockedMessage } from "~/calendar/lib/tracked-edit.server";
import { rekeyOccurrences } from "~/calendar/lib/occurrence-keys.server";
import { planSeriesCut } from "~/calendar/lib/series-cut";
import { splitSeriesInGoogle, type GoogleSplit } from "~/calendar/lib/series-cut.server";
import { moveHoldsAfterCommit, type HoldMove } from "~/rooms/lib/continuation-holds.server";
import { readEventForLink, type GoogleEventView } from "~/calendar/lib/google-event-reads.server";
import { adoptionFor, pruneOptional, type AdoptWrite } from "~/calendar/lib/google-reconcile-plan";
import { createContinuationRow, meetingSelect } from "~/calendar/lib/google-reconcile-apply.server";
import { trackedSeriesFromMaster } from "~/calendar/lib/tracked-series";
import type { Prisma, ScheduledMeeting, MeetingType, AttendanceMode } from "~/generated/prisma/client";
import { seedMeetingRoster, ensureOccurrenceRoster } from "~/calendar/lib/meeting-roster.server";
import { buildPerRecipientIcs, googleAttendeesFor, sendMeetingInvites } from "~/calendar/lib/meeting-invites.server";
import { withdrawRequestsForCancelled, withdrawRequestsForRemovedGuests } from "~/calendar/lib/excuse-requests.server";
import {
  buildMeetingArtifactPage,
  type ResolvedNotebook,
  projectOpenTo,
  resolveFolderFiling,
  resolveNotebookChoice,
  typeForNotebookFiling,
  seedNoteFromTemplate,
} from "~/calendar/lib/meeting-artifacts.server";

export type ScheduledMeetingScope =
  | { type: "None" }
  // extraUserIds: guests invited on top of the group (e.g. added after the
  // fact), kept so the meeting stays scoped to the group — and on that group's
  // calendar — instead of collapsing into a plain list.
  | { type: "Group"; groupId: string; extraUserIds?: string[] }
  | { type: "UserList"; participantUserIds: string[] };

async function resolveScope(
  scope: ScheduledMeetingScope,
): Promise<{ participantUserIds: string[]; scopeId: string | null }> {
  if (scope.type === "Group") {
    const members = await resolveGroupMembers(scope.groupId);
    return {
      participantUserIds: Array.from(new Set([...members, ...(scope.extraUserIds ?? [])])),
      scopeId: scope.groupId,
    };
  }
  if (scope.type === "UserList") {
    return { participantUserIds: Array.from(new Set(scope.participantUserIds)), scopeId: null };
  }
  return { participantUserIds: [], scopeId: null };
}

export type MeetingSource = "manual" | "booking" | "partner" | "tracked_external";

export type CreateScheduledMeetingInput = {
  source?: MeetingSource;
  organizerId: string;
  organizerEmail: string;
  title: string;
  durationMinutes: number;
  scope: ScheduledMeetingScope;
  startTime?: string | null;
  recurrenceRule?: string | null;
  organizerCalendarLinkId?: string | null;
  /** A calendar inside that link. Omitted = the account's primary calendar. */
  organizerCalendarId?: string | null;
  /** Save the meeting without pushing a Google event (a continuation of a Google event DALI doesn't own). */
  skipGoogle?: boolean;
  /** Stored on the meeting and mirrored onto the Google event / ICS invite. */
  location?: string | null;
  description?: string | null;
  /** The DALI rooms this meeting occupies. The caller checks they're free (assertMeetingRoomsFree). */
  roomIds?: string[];
  // Meeting-asset fields. When meetingType is set, the meeting records its type
  // and a MeetingAttendance row is fanned out per participant (incl. the
  // organizer). meetingTypeLabel supplies the display label — required when
  // meetingType is "Other", ignored otherwise (Team/Partner have fixed labels).
  meetingType?: MeetingType | null;
  meetingTypeLabel?: string | null;
  projectId?: string | null;
  // Which assets to create for the meeting (both file under the resolved
  // location/folder). Default: a note when createNote is omitted but meetingType
  // is set (back-compat for callers that only set meetingType), no whiteboard.
  createNote?: boolean;
  createWhiteboard?: boolean;
  /** Which notebook the first note files into (and the series defaults to).
   *  When set without a meetingType, the type is derived from it. */
  notebook?: NotebookChoice | null;
  request?: Request;
  /** A split carrying its master's project and notebook, which the organizer already holds. */
  inherited?: boolean;
  // Roster (default): organizer/Core check attendees off by hand (needs a
  // meeting note for the checklist UI). SelfCheckIn: attendees mark themselves
  // present via the check-in route — works with or without a meeting note (QR
  // lives on the note when present, otherwise on /calendar/check-in/:id).
  attendanceMode?: AttendanceMode;
  recordPrompt?: boolean;
  // Core marker — see ScheduledMeeting.isCoreMeeting. Callers are responsible
  // for checking the setter is Core; this layer just persists the flag. It also
  // decides where a project-less note is filed: Core's own meeting-notes folder
  // rather than the Lab's.
  isCoreMeeting?: boolean;
  // Mint a Google Meet link for the meeting. Only takes effect when the meeting
  // is actually pushed to the organizer's linked Google calendar (a start time,
  // participants, and an enabled calendar link) — the link is born on that
  // event and Google's invite carries it. No-op otherwise.
  addMeet?: boolean;
  // Invitees with no DALI profile — see ScheduledMeeting.guestEmails. They
  // reach the meeting only through the Google event, so they need a linked
  // organizer calendar and a start time to be invited.
  guestEmails?: string[];
  optionalUserIds?: string[];
  guestsCanSeeOtherGuests?: boolean;
};

export type CreateScheduledMeetingResult =
  | {
      ok: true;
      meeting: ScheduledMeeting & { externalEventId: string | null };
      notifiedCount: number;
      gcalError: string | null;
      notePageId: string | null;
      /** The notebook the note is a tab of, and whether this call created it. */
      notebookId: string | null;
      createdNotebook: boolean;
      whiteboardPageId: string | null;
    }
  | { ok: false; error: string };

async function insertMeeting(data: Prisma.ScheduledMeetingUncheckedCreateInput, source: MeetingSource) {
  return withEvents(async (tx) => {
    const created = await tx.scheduledMeeting.create({ data });
    await recordMeetingCreated(tx, {
      meetingId: created.id,
      actor: source === "booking" ? SYSTEM : memberActor(data.organizerId),
      source,
      recurring: Boolean(data.recurrenceRule),
      projectId: data.projectId ?? null,
    });
    return created;
  });
}

async function createScheduledMeetingImpl(
  input: CreateScheduledMeetingInput,
): Promise<CreateScheduledMeetingResult> {
  // Hard constraint (defense in depth alongside the route schema): Team/Partner
  // are project meetings. "Other" may be General (no project) or a custom-named
  // project meeting.
  if ((input.meetingType === "Team" || input.meetingType === "Partner") && !input.projectId) {
    return { ok: false, error: "A project is required for Team and Partner meetings" };
  }

  const { participantUserIds, scopeId } = await resolveScope(input.scope);

  const startDate = input.startTime ? new Date(input.startTime) : null;

  let organizerLink: {
    id: string;
    userId: string;
    externalEmail: string;
    enabled: boolean;
  } | null = null;
  if (input.organizerCalendarLinkId) {
    organizerLink = await prisma.userCalendarLink.findUnique({
      where: { id: input.organizerCalendarLinkId },
      select: { id: true, userId: true, externalEmail: true, enabled: true },
    });
    if (!organizerLink || organizerLink.userId !== input.organizerId) {
      return { ok: false, error: "Invalid calendar link" };
    }
  }

  const wantsAssets = !!input.notebook || input.createNote === true || input.createWhiteboard === true;
  const newChoice = input.notebook && !isExistingChoice(input.notebook) ? input.notebook : null;
  let folderSpace: NotebookSpaceChoice | undefined;
  if (newChoice?.folderPageId) {
    try {
      folderSpace = (await resolveFolderFiling(newChoice.folderPageId, input.organizerId, input.request)).space;
    } catch (err) {
      if (err instanceof NotebookError) return { ok: false, error: err.message };
      throw err;
    }
  }
  const chosenSpace = folderSpace ?? newChoice?.space;
  const givenProjectId = chosenSpace?.kind === "project" ? chosenSpace.projectId : (input.projectId ?? null);
  if (givenProjectId && !input.inherited) {
    const core = await isCore(input.organizerId, input.request);
    if (!(await projectOpenTo(input.organizerId, givenProjectId, core))) {
      return { ok: false, error: "You can't schedule a meeting under that project" };
    }
  }
  const isCoreMeeting = (input.isCoreMeeting ?? false) || folderSpace?.kind === "core";
  if (chosenSpace?.kind === "core" && !isCoreMeeting) {
    return { ok: false, error: "Only Core can start a notebook in Core" };
  }
  let notebookPlan: ResolvedNotebook | null = null;
  if (input.notebook) {
    try {
      notebookPlan = await resolveNotebookChoice(
        input.notebook,
        input.organizerId,
        (title) => ({
          authorId: input.organizerId,
          ...typeForNotebookFiling(input, givenProjectId, title),
          projectId: givenProjectId,
          isCoreMeeting: isCoreMeeting,
        }),
        input.request,
        { inherited: input.inherited },
      );
    } catch (err) {
      if (err instanceof NotebookError) return { ok: false, error: err.message };
      throw err;
    }
  }
  const recorded =
    input.meetingType || wantsAssets
      ? typeForNotebookFiling(input, givenProjectId, notebookPlan?.title ?? input.title)
      : null;

  const attendanceMode = input.attendanceMode ?? "Roster";
  // A self-check-in event this large (an all-lab Group meeting, a big
  // workshop) is exactly the "too many people to usefully record" case the
  // record prompt isn't built for — default its three surfaces off rather
  // than make the organizer turn it off after the fact.
  const recordPrompt = input.recordPrompt ?? !(attendanceMode === "SelfCheckIn" && participantUserIds.length > 30);

  // Blank is the same as unset here: an untouched field shouldn't persist as "".
  const location = input.location?.trim() || null;
  const description = input.description?.trim() || null;
  const guestEmails = normalizeGuestEmails(input.guestEmails ?? []);
  const optionalUserIds = pruneOptional(input.optionalUserIds ?? [], participantUserIds, input.organizerId);

  const meeting = await insertMeeting(
    {
      organizerId: input.organizerId,
      title: input.title,
      durationMinutes: input.durationMinutes,
      location,
      description,
      ...(input.roomIds?.length ? { rooms: { connect: input.roomIds.map((id) => ({ id })) } } : {}),
      scopeType: input.scope.type,
      scopeId,
      participantUserIds,
      optionalUserIds,
      guestEmails,
      recurrenceRule: input.recurrenceRule ?? null,
      selectedAt: startDate,
      status: startDate ? "Confirmed" : "Searching",
      ownerCalendarEmail: organizerLink?.externalEmail ?? input.organizerEmail,
      organizerCalendarLinkId: organizerLink?.id ?? null,
      organizerCalendarId: organizerLink ? (input.organizerCalendarId ?? null) : null,
      meetingType: recorded?.meetingType ?? null,
      meetingTypeLabel: recorded?.meetingType === "Other" ? recorded.meetingTypeLabel : null,
      projectId: recorded ? givenProjectId : null,
      notebookId: notebookPlan?.id ?? null,
      attendanceMode,
      selfCheckInSince: attendanceMode === "SelfCheckIn" ? new Date() : null,
      isCoreMeeting: isCoreMeeting,
      recordPrompt,
    },
    input.source ?? "manual",
  );
  let externalEventId: string | null = null;
  let meetingUrl: string | null = null;
  let gcalError: string | null = null;
  if (
    !input.skipGoogle &&
    organizerLink &&
    organizerLink.enabled &&
    startDate &&
    (participantUserIds.length > 0 || guestEmails.length > 0)
  ) {
    const attendees = await googleAttendeesFor(participantUserIds, guestEmails, optionalUserIds);
    if (attendees.length > 0) {
      const endDate = new Date(startDate.getTime() + input.durationMinutes * 60_000);
      // A recurring insert must name the zone its RRULE expands in — anchor it
      // to the organizer's so weekly slots hold their wall-clock time.
      const organizerUser = await prisma.user.findUnique({
        where: { id: input.organizerId },
        select: { timeZone: true },
      });
      try {
        const result = await createGoogleCalendarEvent({
          linkId: organizerLink.id,
          summary: input.title,
          location: location ?? undefined,
          description: description ?? undefined,
          startIso: startDate.toISOString(),
          endIso: endDate.toISOString(),
          recurrenceRule: input.recurrenceRule ?? null,
          timeZone: resolveUserTimeZone(organizerUser),
          attendees,
          addMeet: input.addMeet ?? false,
          guestsCanSeeOtherGuests: input.guestsCanSeeOtherGuests,
          // Google refuses an insert into a calendar the account can't write,
          // so an unusable id here fails the invite rather than silently
          // filing it somewhere else — the picker only offers writable ones.
          calendarId: input.organizerCalendarId ?? undefined,
        });
        externalEventId = result.eventId;
        meetingUrl = result.meetUrl;
        await prisma.scheduledMeeting.update({
          where: { id: meeting.id },
          data: {
            externalEventId,
            googleEventOrigin: "Created",
            // Stable RFC 5545 join key — see ScheduledMeeting.iCalUID. Captured
            // at push time so new meetings never depend on the mutable event id.
            iCalUID: result.iCalUID,
            googleSnapshot: {
              startIso: startDate?.toISOString() ?? null,
              durationMinutes: input.durationMinutes,
              rule: input.recurrenceRule ?? null,
              title: input.title,
            },
            // Google's own invite carries the join link; we store it too so the
            // meeting page can show a Join button and MCP can return it.
            ...(meetingUrl ? { meetingUrl, videoProvider: "GoogleMeet" as const } : {}),
          },
        });
      } catch (err) {
        gcalError = err instanceof Error ? err.message : "Google Calendar push failed";
      }
    }
  }

  // Note-page creation is optional (driven by meetingType). Attendance rows
  // fan out for notes (roster checklist), for SelfCheckIn (QR / self-serve
  // present), and for any meeting with guests — the organizer can mark/scan a
  // roster regardless of whether a note exists. Scope is always the meeting's
  // participants (+ organizer), never the whole lab.
  let notePageId: string | null = null;
  let whiteboardPageId: string | null = null;
  let notebookId: string | null = null;
  let createdNotebook = false;
  if (recorded) {
    // Default to a note (and no board) when the caller only set meetingType —
    // matches the pre-whiteboard behaviour for MCP and other callers.
    const wantNote = input.createNote ?? true;
    const wantWhiteboard = input.createWhiteboard ?? false;
    const common = {
      meetingId: meeting.id,
      authorId: input.organizerId,
      meetingType: recorded.meetingType,
      meetingTypeLabel: recorded.meetingTypeLabel,
      projectId: givenProjectId,
      isCoreMeeting: isCoreMeeting,
      startDate,
      ...(newChoice?.audience ? { labAudience: newChoice.audience } : {}),
    };
    if (wantNote) {
      const note = await buildMeetingArtifactPage({
        ...common,
        artifact: "note",
        occurrenceStart: startDate ?? meeting.createdAt,
        notebookId: notebookPlan?.id ?? null,
      });
      notePageId = note.id;
      notebookId = note.notebookId;
      createdNotebook = notebookPlan?.created ?? note.createdNotebook;
      if (notebookPlan) {
        await seedNoteFromTemplate(note.id, givenProjectId, recorded.meetingType, notebookPlan.templatePageId);
      }
    }
    if (wantWhiteboard) {
      whiteboardPageId = (
        await buildMeetingArtifactPage({ ...common, artifact: "whiteboard", fileAt: notebookPlan?.primary })
      ).id;
    }
  }

  if (notebookPlan || notePageId || whiteboardPageId) await syncMeetingShares(meeting.id, input.request);

  if (recorded || attendanceMode === "SelfCheckIn" || participantUserIds.length > 0) {
    await seedMeetingRoster({
      id: meeting.id,
      organizerId: input.organizerId,
      participantUserIds,
      selectedAt: startDate,
      createdAt: meeting.createdAt,
    });
  }

  const notifyIds = participantUserIds.filter((id) => id !== input.organizerId);
  let notifiedCount = 0;
  if (notifyIds.length > 0) {
    const result = await sendMeetingInvites({
      meetingId: meeting.id,
      actorUserId: input.organizerId,
      title: input.title,
      startDate,
      durationMinutes: input.durationMinutes,
      recurrenceRule: input.recurrenceRule ?? null,
      ownerCalendarEmail: meeting.ownerCalendarEmail,
      googleManaged: externalEventId !== null,
      sourceGroupId: scopeId,
      location,
      description,
      recipientIds: notifyIds,
    });
    notifiedCount = result.inApp;
  }

  return {
    ok: true,
    meeting: { ...meeting, externalEventId, meetingUrl },
    notifiedCount,
    gcalError,
    notePageId,
    notebookId,
    createdNotebook,
    whiteboardPageId,
  };
}

export async function canCancelMeeting(
  organizerId: string,
  actorUserId: string,
  allowCore?: boolean,
): Promise<boolean> {
  if (organizerId === actorUserId) return true;
  return !!allowCore && (await isCore(actorUserId));
}

// A tracked Google series can arrive without an RRULE, so it may still have
// occurrences of its own to cancel or edit.
function isOneOff(meeting: { recurrenceRule: string | null; googleEventOrigin: "Created" | "Tracked" | null }): boolean {
  return !meeting.recurrenceRule && meeting.googleEventOrigin !== "Tracked";
}

export type CancelScheduledMeetingResult =
  | { ok: true; alreadyCancelled: boolean }
  | { ok: false; error: string; status: number };

/**
 * Cancel a meeting. The organizer may cancel; Core can also cancel (used by
 * Admin → Attendance to remove a self-check-in event from the list). Supports
 * scoped cancellation: "this" cancels one occurrence via MeetingException,
 * "following" truncates the series, "all" (default) cancels the whole meeting.
 */
async function cancelScheduledMeetingImpl(
  meetingId: string,
  actorUserId: string,
  opts?: {
    allowCore?: boolean;
    scope?: "this" | "following" | "all";
    occurrenceStart?: string;
    occurrenceEventId?: string;
    sendUpdates?: "all" | "none";
    inGoogle?: boolean;
  },
): Promise<CancelScheduledMeetingResult> {
  const meeting = await prisma.scheduledMeeting.findUnique({
    where: { id: meetingId },
    select: {
      id: true,
      organizerId: true,
      status: true,
      title: true,
      participantUserIds: true,
      selectedAt: true,
      durationMinutes: true,
      recurrenceRule: true,
      ownerCalendarEmail: true,
      externalEventId: true,
      organizerCalendarLinkId: true,
      organizerCalendarId: true,
      googleEventOrigin: true,
      createdAt: true,
      iCalUID: true,
      googleOrganizerEmail: true,
      location: true,
      description: true,
    },
  });
  if (!meeting) return { ok: false, error: "Not found", status: 404 };
  const ownsGoogle = ownsGoogleEvent(meeting);
  if (!(await canCancelMeeting(meeting.organizerId, actorUserId, opts?.allowCore))) {
    return { ok: false, error: "Only the organizer can cancel", status: 403 };
  }

  const requestedCancelScope = isOneOff(meeting) ? "all" : (opts?.scope ?? "all");
  const startsAtFirstOccurrence =
    !!opts?.occurrenceStart &&
    !!meeting.selectedAt &&
    new Date(opts.occurrenceStart).getTime() <= meeting.selectedAt.getTime();
  const cancelScope =
    requestedCancelScope === "following" && (startsAtFirstOccurrence || !meeting.recurrenceRule)
      ? "all"
      : requestedCancelScope;
  if (!ownsGoogle && opts?.inGoogle) {
    const cancelled = await cancelTrackedMeeting({
      meeting,
      actorUserId,
      scope: cancelScope,
      occurrenceStart: opts.occurrenceStart,
      occurrenceEventId: opts.occurrenceEventId,
      sendUpdates: opts.sendUpdates,
    });
    return cancelled.ok ? { ok: true, alreadyCancelled: false } : cancelled;
  }
  if (!ownsGoogle && requestedCancelScope !== "all") {
    return { ok: false, error: await trackedBlockedMessage(meeting), status: 409 };
  }

  // ── "this" occurrence ────────────────────────────────────────────────────
  if (cancelScope === "this") {
    const occurrenceStart = opts?.occurrenceStart;
    if (!occurrenceStart) {
      return { ok: false, error: "occurrenceStart is required for scope=this", status: 400 };
    }
    await withEvents(async (tx) => {
      await tx.meetingException.upsert({
        where: {
          scheduledMeetingId_originalStart: {
            scheduledMeetingId: meetingId,
            originalStart: new Date(occurrenceStart),
          },
        },
        create: {
          scheduledMeetingId: meetingId,
          originalStart: new Date(occurrenceStart),
          cancelled: true,
        },
        update: { cancelled: true },
      });
      await withdrawRequestsForCancelled(tx, meetingId, { at: new Date(occurrenceStart) });
      await recordMeetingCancelled(tx, { meetingId, actor: memberActor(actorUserId), scope: "this" });
    });
    if (opts?.occurrenceEventId && meeting.organizerCalendarLinkId) {
      try {
        const link = await prisma.userCalendarLink.findUnique({
          where: { id: meeting.organizerCalendarLinkId },
          select: { id: true, enabled: true },
        });
        if (link?.enabled) {
          await deleteGoogleCalendarEvent({
            linkId: link.id,
            calendarId: meeting.organizerCalendarId ?? undefined,
            eventId: opts.occurrenceEventId,
            sendUpdates: opts.sendUpdates,
          });
        }
      } catch {
        // best-effort
      }
    }
    const recipients = (meeting.participantUserIds ?? []).filter((id) => id !== actorUserId);
    if (recipients.length > 0) {
      try {
        await notify({
          eventType: "meeting.cancelled",
          createdByUserId: actorUserId,
          message: {
            copyKey: "meeting.cancelled.occurrence",
      vars: { itemTitle: meeting.title },
            link: "/calendar",
          },
          recipients: recipients.map((userId) => ({ userId, ics: null })),
        });
      } catch (err) {
        console.error(`meeting ${meetingId}: occurrence cancel notify failed`, err);
      }
    }
    return { ok: true, alreadyCancelled: false };
  }

  // ── "following" occurrences ───────────────────────────────────────────────
  if (cancelScope === "following") {
    const occurrenceStart = opts?.occurrenceStart;
    if (!occurrenceStart) {
      return { ok: false, error: "occurrenceStart is required for scope=following", status: 400 };
    }
    const untilDate = new Date(new Date(occurrenceStart).getTime() - 1000);
    const truncatedRule = rruleWithUntil(meeting.recurrenceRule!, untilDate);
    if (truncatedRule) {
      await withEvents(async (tx) => {
        await tx.scheduledMeeting.update({
          where: { id: meetingId },
          data: { recurrenceRule: truncatedRule },
        });
        await withdrawRequestsForCancelled(tx, meetingId, { from: new Date(occurrenceStart) });
        await recordMeetingCancelled(tx, { meetingId, actor: memberActor(actorUserId), scope: "following" });
      });
      if (meeting.externalEventId && meeting.organizerCalendarLinkId) {
        try {
          const link = await prisma.userCalendarLink.findUnique({
            where: { id: meeting.organizerCalendarLinkId },
            select: { id: true, enabled: true },
          });
          if (link?.enabled) {
            await patchGoogleCalendarEvent({
              linkId: link.id,
              calendarId: meeting.organizerCalendarId ?? undefined,
              eventId: meeting.externalEventId,
          sendUpdates: opts?.sendUpdates,
              recurrenceRule: truncatedRule,
            });
          }
        } catch {
          // best-effort
        }
      }
    }
    return { ok: true, alreadyCancelled: false };
  }

  // ── "all" (default) ───────────────────────────────────────────────────────
  if (meeting.status === "Cancelled") return { ok: true, alreadyCancelled: true };

  await withEvents(async (tx) => {
    await tx.scheduledMeeting.update({
      where: { id: meetingId },
      data: { status: "Cancelled", cancelReason: ownsGoogle ? "CancelledInDali" : "Stopped" },
    });
    await withdrawRequestsForCancelled(tx, meetingId);
    await recordMeetingCancelled(tx, { meetingId, actor: memberActor(actorUserId), scope: "all" });
  });

  // Google owns the invite and its cancellation notices for a tracked event.
  if (!ownsGoogle) return { ok: true, alreadyCancelled: false };

  // Delete the Google event best-effort.
  if (meeting.externalEventId && meeting.organizerCalendarLinkId) {
    try {
      const link = await prisma.userCalendarLink.findUnique({
        where: { id: meeting.organizerCalendarLinkId },
        select: { id: true, enabled: true },
      });
      if (link?.enabled) {
        await deleteGoogleCalendarEvent({
          linkId: link.id,
          calendarId: meeting.organizerCalendarId ?? undefined,
          eventId: meeting.externalEventId,
        });
      }
    } catch (err) {
      console.error(`meeting ${meetingId}: Google delete failed`, err);
    }
  }

  // Tell everyone who was invited. Deliberately NOT stamped with
  // scheduledMeetingId — surfaces hide rows whose meeting is Cancelled, which
  // would make this very notification invisible. Best-effort: the cancel
  // already happened, a delivery hiccup shouldn't fail the request.
  const recipients = (meeting.participantUserIds ?? []).filter(
    (id) => id !== actorUserId,
  );
  if (recipients.length > 0) {
    try {
      // A METHOD:CANCEL ICS (same UID as the invite) removes the event from
      // recipients' calendars — only where we sent the invite ICS ourselves,
      // i.e. not for Google-managed events.
      const icsByUser =
        meeting.selectedAt && !meeting.externalEventId
          ? await buildPerRecipientIcs({
              meetingId: meeting.id,
              method: "CANCEL",
              title: meeting.title,
              startTime: meeting.selectedAt,
              durationMinutes: meeting.durationMinutes,
              organizerEmail: meeting.ownerCalendarEmail,
              recurrenceRule: meeting.recurrenceRule,
              userIds: recipients,
            })
          : null;
      await notify({
        eventType: "meeting.cancelled",
        createdByUserId: actorUserId,
        message: {
          copyKey: "meeting.cancelled.series",
      vars: { itemTitle: meeting.title },
          link: "/calendar",
        },
        recipients: recipients.map((userId) => ({
          userId,
          ics: icsByUser?.get(userId) ?? null,
        })),
      });
    } catch (err) {
      console.error(`meeting ${meetingId}: cancellation notify failed`, err);
    }
  }
  return { ok: true, alreadyCancelled: false };
}

export type UpdateScheduledMeetingInput = {
  title: string;
  durationMinutes: number;
  scope: ScheduledMeetingScope;
  startTime?: string | null;
  recurrenceRule?: string | null;
  // Omitted (undefined) leaves them unchanged; a set value, including "", is
  // written (so clearing a location clears it both here and on Google). A
  // scope="this" edit only writes them to that occurrence's Google event —
  // MeetingException carries no per-occurrence copy of either field.
  location?: string;
  description?: string;
  // Omitted leaves the rooms alone; a list (possibly empty) replaces them.
  // Rooms belong to the whole series, so a scope="this" edit ignores them.
  // The caller checks they're free.
  roomIds?: string[];
  // Omitted leaves the stored guest emails alone; a set list replaces them.
  guestEmails?: string[];
  optionalUserIds?: string[];
  // Scoped edit fields (optional, default "all"):
  editScope?: "this" | "following" | "all";
  occurrenceStart?: string;   // ISO of this occurrence's ORIGINAL start
  occurrenceEventId?: string; // Google instance event id (for "this" patch)
};

// The occurrence a guest added by an edit is put on: the next one still ahead
// of a series, or the only one of a one-off. A series that has ended has none.
function seedOccurrence(rule: string | null, start: Date | null, createdAt: Date, now: Date): Date | null {
  if (!rule || !start) return start ?? createdAt;
  const horizon = new Date(now.getTime() + 400 * 24 * 60 * 60_000);
  return buildRule(rule, start)?.between(now, horizon, true)[0] ?? null;
}

export type UpdateScheduledMeetingResult =
  | { ok: true; meeting: ScheduledMeeting; gcalError: string | null }
  | { ok: false; error: string; status: number };

/**
 * Edit a meeting's title, time, and guest list. The organizer may edit; Core can
 * too (mirrors cancel). Meeting type, project, and any note page are intentionally
 * left untouched — edit is for the schedule and roster, not for turning a meeting
 * into a different kind. The attendance roster is reconciled to the new guest list
 * (rows added for new guests, removed for dropped ones; retained rows keep their
 * present/absenceNote state), and a linked Google event is events.patch'd so the
 * organizer's calendar and its guests stay in sync. Edits apply to the whole
 * series for a recurring meeting.
 */
async function updateScheduledMeetingImpl(
  meetingId: string,
  actorUserId: string,
  input: UpdateScheduledMeetingInput,
): Promise<UpdateScheduledMeetingResult> {
  if ((input.editScope ?? "all") === "all") await readBeforeWrite(meetingId);
  const meeting = await prisma.scheduledMeeting.findUnique({
    where: { id: meetingId },
    select: {
      id: true,
      organizerId: true,
      status: true,
      title: true,
      participantUserIds: true,
      optionalUserIds: true,
      guestEmails: true,
      selectedAt: true,
      createdAt: true,
      durationMinutes: true,
      ownerCalendarEmail: true,
      externalEventId: true,
      organizerCalendarLinkId: true,
      organizerCalendarId: true,
      googleEventOrigin: true,
      meetingType: true,
      notebookId: true,
      attendanceMode: true,
      recordPrompt: true,
      videoProvider: true,
      recurrenceRule: true,
      scopeType: true,
      scopeId: true,
      isCoreMeeting: true,
      meetingTypeLabel: true,
      projectId: true,
      location: true,
      description: true,
      iCalUID: true,
      googleOrganizerEmail: true,
      rooms: { select: { id: true } },
    },
  });
  if (!meeting) return { ok: false, error: "Not found", status: 404 };
  if (meeting.status === "Cancelled") {
    return { ok: false, error: "This meeting has been cancelled", status: 400 };
  }

  if (meeting.organizerId !== actorUserId && !(await isCore(actorUserId))) {
    return { ok: false, error: "Only the organizer or Core can edit this meeting", status: 403 };
  }

  if (!ownsGoogleEvent(meeting)) {
    const requested = input.editScope ?? "all";
    const { participantUserIds } = await resolveScope(input.scope);
    const written = await updateTrackedMeeting({
      meeting,
      actorUserId,
      input,
      editScope: requested === "following" && !meeting.recurrenceRule ? "all" : requested,
      participantUserIds,
      guestEmails: input.guestEmails !== undefined ? normalizeGuestEmails(input.guestEmails) : meeting.guestEmails,
      optionalUserIds: pruneOptional(input.optionalUserIds ?? meeting.optionalUserIds, participantUserIds, meeting.organizerId),
    });
    if (!written.ok) return written;
    const refreshed = await prisma.scheduledMeeting.findUnique({ where: { id: meetingId } });
    return { ok: true, meeting: refreshed!, gcalError: null };
  }

  const requestedScope = input.editScope ?? "all";
  const editScope = requestedScope === "following" && isOneOff(meeting) ? "all" : requestedScope;

  // ── "this" occurrence ────────────────────────────────────────────────────
  if (editScope === "this") {
    const occurrenceStart = input.occurrenceStart;
    if (!occurrenceStart) {
      return { ok: false, error: "occurrenceStart is required for scope=this", status: 400 };
    }
    const startDate = input.startTime ? new Date(input.startTime) : null;
    await withEvents(async (tx) => {
      await tx.meetingException.upsert({
        where: {
          scheduledMeetingId_originalStart: {
            scheduledMeetingId: meetingId,
            originalStart: new Date(occurrenceStart),
          },
        },
        create: {
          scheduledMeetingId: meetingId,
          originalStart: new Date(occurrenceStart),
          overrideStart: startDate,
          overrideDurationMin: input.durationMinutes,
          overrideTitle: input.title,
          cancelled: false,
        },
        update: {
          overrideStart: startDate,
          overrideDurationMin: input.durationMinutes,
          overrideTitle: input.title,
          cancelled: false,
        },
      });
      await recordMeetingUpdated(tx, { meetingId, actor: memberActor(actorUserId), scope: "this" });
    });

    let gcalError: string | null = null;
    if (input.occurrenceEventId && meeting.organizerCalendarLinkId) {
      try {
        const link = await prisma.userCalendarLink.findUnique({
          where: { id: meeting.organizerCalendarLinkId },
          select: { id: true, enabled: true },
        });
        if (link?.enabled && startDate) {
          const endDate = new Date(startDate.getTime() + input.durationMinutes * 60_000);
          await patchGoogleCalendarEvent({
            linkId: link.id,
            calendarId: meeting.organizerCalendarId ?? undefined,
            eventId: input.occurrenceEventId,
            summary: input.title,
            startIso: startDate.toISOString(),
            endIso: endDate.toISOString(),
            ...(input.location !== undefined ? { location: input.location } : {}),
            ...(input.description !== undefined ? { description: input.description } : {}),
            sendUpdates: "all",
          });
        }
      } catch (err) {
        gcalError = err instanceof Error ? err.message : "Google Calendar update failed";
      }
    }

    const updated = await prisma.scheduledMeeting.findUnique({ where: { id: meetingId } });
    return { ok: true, meeting: updated!, gcalError };
  }

  // ── "following" occurrences ───────────────────────────────────────────────
  if (editScope === "following") {
    const occurrenceStart = input.occurrenceStart;
    if (!occurrenceStart) {
      return { ok: false, error: "occurrenceStart is required for scope=following", status: 400 };
    }
    let notebook: { existingId: string } | undefined;
    if (meeting.notebookId) {
      try {
        await loadEditableNotebook(meeting.notebookId, meeting.organizerId);
        notebook = { existingId: meeting.notebookId };
      } catch (err) {
        if (!(err instanceof NotebookError)) throw err;
      }
    }

    const cut = new Date(occurrenceStart);
    const truncatedRule = rruleWithUntil(meeting.recurrenceRule!, new Date(cut.getTime() - 1000));
    if (!truncatedRule) {
      return { ok: false, error: "This meeting's repeat rule can't be split", status: 400 };
    }
    const newRule = followingRule(meeting.recurrenceRule!, meeting.selectedAt ?? meeting.createdAt, cut);

    const cutException = await prisma.meetingException.findUnique({
      where: { scheduledMeetingId_originalStart: { scheduledMeetingId: meetingId, originalStart: cut } },
      select: { overrideStart: true },
    });
    const shownAt = cutException?.overrideStart ?? cut;
    const shiftMs = input.startTime ? new Date(input.startTime).getTime() - shownAt.getTime() : 0;
    const newStart = new Date(cut.getTime() + shiftMs);

    const ownerLink = meeting.organizerCalendarLinkId
      ? await prisma.userCalendarLink.findUnique({
          where: { id: meeting.organizerCalendarLinkId },
          select: { id: true, externalEmail: true },
        })
      : null;

    const newMeetingResult = await createScheduledMeeting({
      organizerId: meeting.organizerId,
      organizerEmail: ownerLink?.externalEmail ?? meeting.ownerCalendarEmail,
      title: input.title,
      durationMinutes: input.durationMinutes,
      // The new series carries the edit's guest list (the composer's picker),
      // not the master's — a "this and following" edit applies guest changes too.
      scope: input.scope,
      startTime: newStart.toISOString(),
      recurrenceRule: newRule,
      organizerCalendarLinkId: meeting.organizerCalendarLinkId,
      organizerCalendarId: meeting.organizerCalendarId,
      meetingType: meeting.meetingType,
      meetingTypeLabel: meeting.meetingTypeLabel,
      projectId: meeting.projectId,
      isCoreMeeting: meeting.isCoreMeeting,
      attendanceMode: meeting.attendanceMode,
      recordPrompt: meeting.recordPrompt,
      addMeet: meeting.videoProvider === "GoogleMeet",
      location: input.location ?? meeting.location,
      description: input.description ?? meeting.description,
      roomIds: input.roomIds ?? meeting.rooms.map((r) => r.id),
      guestEmails: input.guestEmails ?? meeting.guestEmails,
      optionalUserIds: input.optionalUserIds ?? meeting.optionalUserIds,
      notebook,
      createNote: false,
      inherited: true,
    });

    if (!newMeetingResult.ok) {
      return { ok: false, error: newMeetingResult.error, status: 500 };
    }
    const newMeetingId = newMeetingResult.meeting.id;

    try {
      await withEvents(async (tx) => {
        await tx.scheduledMeeting.update({
          where: { id: meetingId },
          data: { recurrenceRule: truncatedRule },
        });
        await rekeyOccurrences(meetingId, { kind: "move", toMeetingId: newMeetingId, fromKey: cut, shiftMs }, tx);
        await recordMeetingUpdated(tx, { meetingId, actor: memberActor(actorUserId), scope: "following" });
      });
    } catch (err) {
      await cancelScheduledMeetingImpl(newMeetingId, actorUserId, { allowCore: true }).catch(() => {});
      throw err;
    }

    if (meeting.externalEventId && meeting.organizerCalendarLinkId) {
      try {
        const link = await prisma.userCalendarLink.findUnique({
          where: { id: meeting.organizerCalendarLinkId },
          select: { id: true, enabled: true },
        });
        if (link?.enabled) {
          await patchGoogleCalendarEvent({
            linkId: link.id,
            calendarId: meeting.organizerCalendarId ?? undefined,
            eventId: meeting.externalEventId,
            recurrenceRule: truncatedRule,
          });
        }
      } catch {
        // Best-effort; the DALI truncation already landed.
      }
    }
    await Promise.all([syncMeetingShares(meetingId), syncMeetingShares(newMeetingId)]);
    return { ok: true, meeting: newMeetingResult.meeting, gcalError: newMeetingResult.gcalError };
  }

  // ── "all" (default) — existing behavior ──────────────────────────────────
  const { participantUserIds, scopeId } = await resolveScope(input.scope);
  const guestEmails =
    input.guestEmails !== undefined ? normalizeGuestEmails(input.guestEmails) : meeting.guestEmails;
  const optionalUserIds = pruneOptional(
    input.optionalUserIds ?? meeting.optionalUserIds,
    participantUserIds,
    meeting.organizerId,
  );

  const startDate = input.startTime ? new Date(input.startTime) : null;
  const now = new Date();

  // The time on screen is the occurrence's override when it was moved, so an
  // unchanged time is a zero shift and the series keeps its own start.
  let seriesStart = startDate;
  if (startDate && meeting.selectedAt && !isOneOff(meeting)) {
    const anchor = input.occurrenceStart ? new Date(input.occurrenceStart) : meeting.selectedAt;
    const moved = await prisma.meetingException.findUnique({
      where: { scheduledMeetingId_originalStart: { scheduledMeetingId: meetingId, originalStart: anchor } },
      select: { overrideStart: true },
    });
    const shown = moved?.overrideStart ?? anchor;
    seriesStart = new Date(meeting.selectedAt.getTime() + (startDate.getTime() - shown.getTime()));
  }
  const shiftMs = meeting.selectedAt && seriesStart ? seriesStart.getTime() - meeting.selectedAt.getTime() : 0;

  const desiredIds = tracksAttendance({ ...meeting, participantUserIds })
    ? new Set([...participantUserIds, meeting.organizerId])
    : new Set<string>();
  const existingRows = await prisma.meetingAttendance.findMany({
    where: { scheduledMeetingId: meetingId },
    select: { userId: true, occurrenceStart: true },
  });
  const existingIds = new Set(existingRows.map((r) => r.userId));
  const toAdd = [...desiredIds].filter((id) => !existingIds.has(id));
  const toDeleteRows = [
    ...new Set(
      existingRows
        .filter((r) => !desiredIds.has(r.userId) && r.occurrenceStart >= now)
        .map((r) => r.userId),
    ),
  ];
  const keptIds = new Set(participantUserIds);
  const toRemove = [
    ...new Set([
      ...toDeleteRows,
      ...meeting.participantUserIds.filter((id) => !keptIds.has(id) && id !== meeting.organizerId),
    ]),
  ];
  const seriesCut = planSeriesCut({
    rule: meeting.recurrenceRule,
    selectedAt: meeting.selectedAt,
    newRule: input.recurrenceRule ?? null,
    seriesStart,
    durationMinutes: meeting.durationMinutes,
    newDurationMinutes: input.durationMinutes,
    now,
  });
  const seedKey = seriesCut
    ? seedOccurrence(seriesCut.continuedRule, seriesCut.newFirst, meeting.createdAt, now)
    : seedOccurrence(input.recurrenceRule ?? null, seriesStart, meeting.createdAt, now);

  let googleSplit: GoogleSplit | null = null;
  if (seriesCut && meeting.externalEventId && meeting.organizerCalendarLinkId) {
    const organizerUser = await prisma.user.findUnique({ where: { id: meeting.organizerId }, select: { timeZone: true } });
    const split = await splitSeriesInGoogle({
      meeting: {
        externalEventId: meeting.externalEventId,
        organizerCalendarLinkId: meeting.organizerCalendarLinkId,
        organizerCalendarId: meeting.organizerCalendarId,
        recurrenceRule: meeting.recurrenceRule!,
        videoProvider: meeting.videoProvider,
      },
      cut: seriesCut,
      title: input.title,
      durationMinutes: input.durationMinutes,
      location: input.location !== undefined ? input.location.trim() : undefined,
      description: input.description !== undefined ? input.description.trim() : undefined,
      attendees: await googleAttendeesFor(participantUserIds, guestEmails, optionalUserIds),
      timeZone: resolveUserTimeZone(organizerUser),
    });
    if (!split.ok) return { ok: false, error: split.error, status: 502 };
    googleSplit = split.split;
  }

  let continuationId: string | null = null;
  let holdMove: HoldMove | null = null;
  const updated = await withEvents(async (tx) => {
    const row = await tx.scheduledMeeting.update({
      where: { id: meetingId },
      data: {
        title: input.title,
        scopeType: input.scope.type,
        scopeId,
        participantUserIds,
        optionalUserIds,
        guestEmails,
        ...(seriesCut
          ? {}
          : {
              durationMinutes: input.durationMinutes,
              recurrenceRule: input.recurrenceRule ?? null,
              selectedAt: seriesStart,
            }),
        status: startDate ? "Confirmed" : "Searching",
        ...(input.location !== undefined ? { location: input.location.trim() || null } : {}),
        ...(input.description !== undefined ? { description: input.description.trim() || null } : {}),
        ...(input.roomIds !== undefined ? { rooms: { set: input.roomIds.map((id) => ({ id })) } } : {}),
      },
    });
    if (isOneOff(meeting) && startDate) {
      await tx.meetingException.deleteMany({ where: { scheduledMeetingId: meetingId } });
    }
    if (seriesCut) {
      const parent = await tx.scheduledMeeting.findUniqueOrThrow({ where: { id: meetingId }, select: meetingSelect });
      const created = await createContinuationRow(tx, {
        parentId: meetingId,
        parent,
        spec: {
          externalEventId: googleSplit?.eventId ?? null,
          iCalUID: googleSplit?.iCalUID ?? null,
          selectedAt: seriesCut.newFirst,
          durationMinutes: input.durationMinutes,
          recurrenceRule: seriesCut.continuedRule,
          title: input.title,
          googleOrganizerEmail: meeting.googleOrganizerEmail,
        },
        cut: seriesCut.cut,
        shiftMs: seriesCut.shiftMs,
        parentRule: seriesCut.parentRule,
        transferred: false,
        fold: false,
        now,
        actor: memberActor(actorUserId),
        ...(googleSplit?.meetUrl ? { overrides: { meetingUrl: googleSplit.meetUrl } } : {}),
      });
      continuationId = created.id;
      holdMove = created.holdMove;
    } else {
      await rekeyOccurrences(meetingId, { kind: "shift", ms: shiftMs }, tx);
    }
    const rosterMeetingId = continuationId ?? meetingId;
    if (toAdd.length > 0 && seedKey) {
      await tx.meetingAttendance.createMany({
        data: toAdd.map((userId) => ({ scheduledMeetingId: rosterMeetingId, occurrenceStart: seedKey, userId })),
        skipDuplicates: true,
      });
    }
    if (toDeleteRows.length > 0) {
      await tx.meetingAttendance.deleteMany({
        where: { scheduledMeetingId: rosterMeetingId, userId: { in: toDeleteRows }, occurrenceStart: { gte: now } },
      });
    }
    await withdrawRequestsForRemovedGuests(tx, meetingId, toRemove);
    if (continuationId) await withdrawRequestsForRemovedGuests(tx, continuationId, toRemove);
    await recordMeetingUpdated(tx, { meetingId, actor: memberActor(actorUserId), scope: "all" });
    return row;
  });
  await Promise.all([syncMeetingShares(meetingId), ...(continuationId ? [syncMeetingShares(continuationId)] : [])]);
  await moveHoldsAfterCommit([holdMove]);
  if (seriesCut && googleSplit) {
    await recordPushedSnapshot(meetingId, {
      startIso: meeting.selectedAt?.toISOString() ?? null,
      durationMinutes: meeting.durationMinutes,
      rule: seriesCut.parentRule,
      title: input.title,
    }).catch(() => {});
  }

  // Re-sync the Google event (title, time, guests, recurrence) when one exists.
  // Best-effort — the DALI-side edit already landed; a Google hiccup is surfaced
  // to the caller, not fatal. sendUpdates:"all" has Google email guests (added,
  // removed, and retained) about the change.
  let gcalError: string | null = null;
  if (meeting.externalEventId && meeting.organizerCalendarLinkId && !seriesCut) {
    try {
      const link = await prisma.userCalendarLink.findUnique({
        where: { id: meeting.organizerCalendarLinkId },
        select: { id: true, enabled: true },
      });
      if (link?.enabled) {
        const attendees = await googleAttendeesFor(participantUserIds, guestEmails, optionalUserIds);
        const organizerUser = await prisma.user.findUnique({
          where: { id: meeting.organizerId },
          select: { timeZone: true },
        });
        const endDate = seriesStart
          ? new Date(seriesStart.getTime() + input.durationMinutes * 60_000)
          : null;
        await patchGoogleCalendarEvent({
          linkId: link.id,
          calendarId: meeting.organizerCalendarId ?? undefined,
          eventId: meeting.externalEventId,
          summary: input.title,
          ...(seriesStart && endDate
            ? { startIso: seriesStart.toISOString(), endIso: endDate.toISOString() }
            : {}),
          ...(input.location !== undefined ? { location: input.location } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          recurrenceRule: input.recurrenceRule ?? null,
          timeZone: resolveUserTimeZone(organizerUser),
          attendees,
          sendUpdates: "all",
        });
        await recordPushedSnapshot(meetingId, {
          startIso: seriesStart?.toISOString() ?? null,
          durationMinutes: input.durationMinutes,
          rule: input.recurrenceRule ?? null,
          title: input.title,
        });
      }
    } catch (err) {
      gcalError = err instanceof Error ? err.message : "Google Calendar update failed";
      await markPushPending(meetingId).catch(() => {});
    }
  }

  // Tell the people whose invitation changed: new guests get an invite, dropped
  // guests get a cancellation. Retained guests are handled by Google's own email
  // above (or, for a non-Google meeting, left as-is — an in-app time change is
  // visible on their calendar). An ICS is attached only when we manage the invite
  // ourselves, i.e. there's no Google event mirroring it.
  const selfManaged = !meeting.externalEventId && seriesStart !== null;
  const previouslyInvited = new Set(meeting.participantUserIds);
  const addedRecipients = participantUserIds.filter((id) => id !== meeting.organizerId && !previouslyInvited.has(id));
  const removedRecipients = toRemove.filter((id) => id !== meeting.organizerId);
  try {
    if (addedRecipients.length > 0) {
      await sendMeetingInvites({
        meetingId: updated.id,
        actorUserId,
        title: input.title,
        startDate: seriesStart,
        durationMinutes: input.durationMinutes,
        recurrenceRule: input.recurrenceRule ?? null,
        ownerCalendarEmail: meeting.ownerCalendarEmail,
        googleManaged: meeting.externalEventId !== null,
        sourceGroupId: scopeId,
        location: updated.location,
        description: updated.description,
        recipientIds: addedRecipients,
      });
    }
    if (removedRecipients.length > 0) {
      const ics = selfManaged
        ? await buildPerRecipientIcs({
            meetingId: updated.id,
            method: "CANCEL",
            title: input.title,
            startTime: seriesStart!,
            durationMinutes: input.durationMinutes,
            organizerEmail: meeting.ownerCalendarEmail,
            recurrenceRule: input.recurrenceRule ?? null,
            userIds: removedRecipients,
          })
        : null;
      await notify({
        eventType: "meeting.cancelled",
        createdByUserId: actorUserId,
        message: {
          copyKey: "meeting.removed",
      vars: { itemTitle: input.title },
          link: "/calendar",
        },
        recipients: removedRecipients.map((userId) => ({
          userId,
          ics: ics?.get(userId) ?? null,
        })),
      });
    }
  } catch (err) {
    console.error(`meeting ${meetingId}: edit notify failed`, err);
  }

  const result = continuationId ? await prisma.scheduledMeeting.findUnique({ where: { id: continuationId } }) : updated;
  return { ok: true, meeting: result ?? updated, gcalError };
}

export type TrackExternalEventInput = {
  actorId: string;
  /** The Google event the viewer is looking at, and its master when it's one
   *  instance of a series. */
  eventId: string;
  recurringEventId?: string | null;
  linkId: string;
  calendarId: string;
};

export type TrackExternalEventResult =
  | { ok: true; meeting: Pick<ScheduledMeeting, "id"> }
  | { ok: false; error: string; status: number };

/**
 * Give an external Google event the DALI meeting it never had.
 *
 * The lab's general calendar is authored in Google Calendar, not in DALI, and a
 * member's own event can be created as a plain event too, so
 * these reach the grid as plain external events: there is no
 * ScheduledMeeting row behind them, and therefore no meeting note and no
 * attendance roster — the gap that made those events look broken next to every
 * other meeting on the same grid. This creates the missing row, bound to the
 * Google event through `externalEventId`, after which the ordinary note and
 * attendance affordances work exactly as they do for a DALI-created meeting.
 *
 * Deliberately NOT built on createScheduledMeeting, which exists to bring an
 * event into being: it pushes to Google and fans out invites. Both are wrong
 * here — the event already exists and Google has already invited everyone, so
 * doing either would duplicate the event on people's calendars and mail them
 * an invite to a meeting they are already going to.
 *
 * A series binds to its master id, matching how meetingsForExternalEvents
 * resolves an expanded instance, so tracking one occurrence covers the series —
 * one note and one roster for a weekly lab meeting, not one per week.
 *
 * Re-tracking an already-tracked event joins the actor to its roster instead of
 * refusing, because an incomplete roster — e.g. an organizer Google didn't list
 * as a guest — must not lock that person out of their own meeting.
 */
export async function trackExternalEventAsMeeting(
  input: TrackExternalEventInput,
): Promise<TrackExternalEventResult> {
  const link = await prisma.userCalendarLink.findUnique({
    where: { id: input.linkId },
    select: {
      id: true,
      userId: true,
      externalEmail: true,
      user: { select: { daliEmail: true, dartmouthEmail: true } },
    },
  });
  if (!link || link.userId !== input.actorId) {
    return { ok: false, error: "Not found", status: 404 };
  }
  const actorEmails = new Set(
    [link.externalEmail, link.user?.daliEmail, link.user?.dartmouthEmail]
      .filter((e): e is string => !!e)
      .map((e) => e.toLowerCase()),
  );

  // The form names the event; Google is asked what it actually is. Title,
  // times and attendees all come from the read, never from the client.
  let event: Awaited<ReturnType<typeof getGoogleEvent>>;
  try {
    event = await getGoogleEvent({
      linkId: link.id,
      calendarId: input.calendarId,
      eventId: input.eventId,
    });
  } catch {
    return { ok: false, error: "Couldn't read that event from Google", status: 502 };
  }

  // Core can track any event it can read (the general calendar's have no guest
  // list). Anyone else has to be on the event: its organizer or a guest, as
  // Google reports it for their own account.
  const labWide = isGeneralCalendarEvent(input.calendarId);
  if (!event.viewerInvited && !(await isCore(input.actorId))) {
    return { ok: false, error: "Only someone on this event can track it in DALI", status: 403 };
  }

  const seriesId = input.recurringEventId || (event.recurrence.length > 0 ? event.id : null);
  let master: GoogleEventView | null = null;
  if (seriesId) {
    try {
      master = await readEventForLink({
        linkId: link.id,
        calendarId: input.calendarId,
        eventId: seriesId,
        iCalUID: event.iCalUID,
      });
    } catch {
      return { ok: false, error: "Couldn't read that event from Google", status: 502 };
    }
  }
  const seriesRead = master ? trackedSeriesFromMaster(master) : null;
  const series = seriesRead?.ok ? seriesRead.series : null;

  const externalEventId = master?.id ?? (input.recurringEventId || event.id);
  const iCalUID = master?.iCalUID ?? event.iCalUID;
  const googleOrganizerEmail = (master?.organizerEmail ?? event.organizerEmail)?.toLowerCase() ?? null;
  const claim = (m: TrackedClaimMeeting) =>
    actorMayClaimTrackedMeeting({
      meeting: m,
      actorId: input.actorId,
      actorEmails,
      eventOrganizerEmail: googleOrganizerEmail,
      labWide,
    });
  const refused: TrackExternalEventResult = { ok: false, error: "This event is already tracked in DALI", status: 409 };

  const clickedStart = event.startIso
    ? new Date(event.startIso)
    : event.startDate
      ? new Date(`${event.startDate}T00:00:00Z`)
      : null;
  const endDate = event.endIso
    ? new Date(event.endIso)
    : event.endDate
      ? new Date(`${event.endDate}T00:00:00Z`)
      : null;
  if (!clickedStart || Number.isNaN(clickedStart.getTime())) {
    return { ok: false, error: "That event has no start time", status: 400 };
  }
  const clickedDuration =
    endDate && endDate > clickedStart
      ? Math.round((endDate.getTime() - clickedStart.getTime()) / 60_000)
      : 60;
  const instanceAt = googleInstanceOriginalStart(input.eventId, input.recurringEventId) ?? clickedStart;
  const startDate = series?.start ?? clickedStart;
  const durationMinutes = series?.durationMinutes ?? clickedDuration;

  const baseEventId = googleSeriesBase(externalEventId);
  const baseUID = iCalUID ? googleSeriesBaseUID(iCalUID) : null;
  const isSplit = baseEventId !== externalEventId;
  const candidates = await prisma.scheduledMeeting.findMany({
    where: {
      status: { not: "Cancelled" },
      OR: [
        { externalEventId },
        ...(isSplit ? [{ externalEventId: baseEventId }, { externalEventId: { startsWith: `${baseEventId}_R` } }] : []),
        ...(iCalUID ? [{ iCalUID }] : []),
        ...(baseUID && baseUID !== iCalUID ? [{ iCalUID: baseUID }] : []),
        ...(isSplit ? [{ iCalUID: { startsWith: `${baseEventId}_R` } }] : []),
      ],
    },
    select: {
      ...trackedClaimSelect,
      id: true,
      iCalUID: true,
      continuesFromId: true,
      selectedAt: true,
      recurrenceRule: true,
    },
  });
  const exact = candidates.filter(
    (m) => m.externalEventId === externalEventId || (iCalUID != null && m.iCalUID === iCalUID),
  );
  let existing = exact[0] ? lineageRowAt(exact[0], candidates, instanceAt) : null;

  if (!existing && isSplit && candidates.length > 0) {
    const parentRow = candidates
      .filter((m) => m.recurrenceRule && m.selectedAt && series && m.selectedAt <= series.start)
      .sort((a, b) => b.selectedAt!.getTime() - a.selectedAt!.getTime())[0];
    const adoption =
      parentRow && master
        ? adoptionFor(
            parentRow.externalEventId ?? baseEventId,
            { rule: parentRow.recurrenceRule!, start: parentRow.selectedAt! },
            master,
            event.summary?.trim() || "Untitled event",
          )
        : null;
    if (parentRow && adoption && series) {
      if (!(await claim(parentRow))) return refused;
      const joined = await joinSplitLineage({
        parentId: parentRow.id,
        adoption,
        actorId: input.actorId,
        exceptions: series.cancelledOccurrences,
        instanceAt,
      });
      if (joined) return { ok: true, meeting: { id: joined } };
    }
  }
  existing ??= candidates[0] ?? null;
  if (existing) {
    if (existing.organizerId === input.actorId || existing.participantUserIds.includes(input.actorId)) {
      return { ok: true, meeting: { id: existing.id } };
    }
    if ((event.viewerInvited || labWide) && (await claim(existing))) {
      const updated = await prisma.scheduledMeeting.update({
        where: { id: existing.id },
        data: { participantUserIds: { push: input.actorId } },
      });
      await ensureOccurrenceRoster(updated, instanceAt);
      await syncMeetingShares(updated.id);
      return { ok: true, meeting: { id: updated.id } };
    }
    return refused;
  }

  const stopped = await prisma.scheduledMeeting.findFirst({
    where: {
      status: "Cancelled",
      cancelReason: "Stopped",
      googleEventOrigin: "Tracked",
      OR: [{ externalEventId }, ...(iCalUID ? [{ iCalUID }] : [])],
    },
    orderBy: { createdAt: "desc" },
    select: { id: true, ...trackedClaimSelect },
  });
  if (stopped) {
    if (!(await claim(stopped))) return refused;
    const reopened = await prisma.scheduledMeeting.update({
      where: { id: stopped.id },
      data: {
        status: "Confirmed",
        cancelReason: null,
        externalEventId,
        organizerCalendarLinkId: link.id,
        organizerCalendarId: input.calendarId,
        ownerCalendarEmail: link.externalEmail,
        ...(stopped.organizerId === input.actorId || stopped.participantUserIds.includes(input.actorId)
          ? {}
          : { participantUserIds: { push: input.actorId } }),
      },
    });
    await ensureOccurrenceRoster(reopened, instanceAt);
    await syncMeetingShares(reopened.id);
    return { ok: true, meeting: { id: reopened.id } };
  }

  // The roster starts as Google's organizer plus guests, resolved to DALI
  // members. An event on the general calendar often has no guest list at
  // all, and that's fine — the roster is editable on the meeting page, and the
  // actor is always on it.
  const attendeeEmails = Array.from(
    new Set(
      [...event.attendeeEmails, ...(event.organizerEmail ? [event.organizerEmail] : [])].map((e) =>
        e.toLowerCase(),
      ),
    ),
  );
  const attendees = attendeeEmails.length
    ? await prisma.user.findMany({
        where: {
          daliMember: { isNot: null },
          OR: [
            { daliEmail: { in: attendeeEmails, mode: "insensitive" } },
            { dartmouthEmail: { in: attendeeEmails, mode: "insensitive" } },
          ],
        },
        select: { id: true, daliEmail: true, dartmouthEmail: true },
      })
    : [];
  const participantUserIds = attendees
    .map((u) => u.id)
    .filter((id) => id !== input.actorId);
  // Everyone else on the Google event stays on it as an email guest, so editing
  // the tracked meeting later doesn't strip them from Google's guest list.
  const guestEmails = normalizeGuestEmails(
    attendeeEmails,
    attendees.flatMap((u) => [u.daliEmail, u.dartmouthEmail].filter((e): e is string => !!e)),
  );

  const meeting = await insertMeeting(
    {
      // The actor, not the Google organizer: organizerId is who may manage the
      // meeting in DALI, and the Google organizer may not even be a member.
      organizerId: input.actorId,
      title: event.summary?.trim() || "Untitled event",
      durationMinutes,
      location: event.location,
      description: event.description,
      // "None" — not scoped to a group or a hand-picked list. It is the marker
      // the meeting page reads to let any lab member see a lab-wide meeting,
      // which is right for the general calendar and wrong for anyone's own
      // event: that one stays with the people on it.
      scopeType: labWide ? "None" : "UserList",
      participantUserIds,
      guestEmails,
      selectedAt: startDate,
      status: "Confirmed",
      externalEventId,
      iCalUID,
      googleEventOrigin: "Tracked",
      googleOrganizerEmail,
      recurrenceRule: series?.rule ?? null,
      ...(series && series.cancelledOccurrences.length > 0
        ? { exceptions: { create: series.cancelledOccurrences.map((originalStart) => ({ originalStart, cancelled: true })) } }
        : {}),
      ownerCalendarEmail: link.externalEmail,
      organizerCalendarLinkId: link.id,
      organizerCalendarId: input.calendarId,
    },
    "tracked_external",
  );

  // The roster the attendance checklist reads. The actor is always present on
  // it so the meeting page is never an empty shell.
  await seedMeetingRoster(
    {
      id: meeting.id,
      organizerId: input.actorId,
      participantUserIds,
      selectedAt: startDate,
      createdAt: meeting.createdAt,
    },
    instanceAt,
  );

  return { ok: true, meeting };
}

const trackedClaimSelect = {
  organizerId: true,
  participantUserIds: true,
  guestEmails: true,
  googleOrganizerEmail: true,
  externalEventId: true,
  organizerCalendarLinkId: true,
  organizerCalendarId: true,
} as const;

type TrackedClaimMeeting = Prisma.ScheduledMeetingGetPayload<{ select: typeof trackedClaimSelect }>;

// A Google account can hold an event with any id, iCalUID or organizer, so the caller's copy proves nothing.
async function actorMayClaimTrackedMeeting(args: {
  meeting: TrackedClaimMeeting;
  actorId: string;
  actorEmails: Set<string>;
  eventOrganizerEmail: string | null;
  labWide: boolean;
}): Promise<boolean> {
  const { meeting, actorId, actorEmails } = args;
  const storedOrganizer = meeting.googleOrganizerEmail?.toLowerCase() ?? null;
  if (storedOrganizer && args.eventOrganizerEmail !== storedOrganizer) return false;
  if (meeting.organizerId === actorId || meeting.participantUserIds.includes(actorId)) return true;
  if (args.labWide && isGeneralCalendarEvent(meeting.organizerCalendarId)) return true;
  if (storedOrganizer && actorEmails.has(storedOrganizer)) return true;
  if (meeting.guestEmails.some((e) => actorEmails.has(e.toLowerCase()))) return true;
  if (!meeting.organizerCalendarLinkId || !meeting.externalEventId) return false;
  const storedLink = await prisma.userCalendarLink.findUnique({
    where: { id: meeting.organizerCalendarLinkId },
    select: { userId: true, enabled: true },
  });
  if (!storedLink?.enabled || storedLink.userId === actorId) return false;
  try {
    const stored = await getGoogleEvent({
      linkId: meeting.organizerCalendarLinkId,
      calendarId: meeting.organizerCalendarId ?? undefined,
      eventId: meeting.externalEventId,
    });
    return [...stored.attendeeEmails, ...(stored.organizerEmail ? [stored.organizerEmail] : [])].some((e) =>
      actorEmails.has(e.toLowerCase()),
    );
  } catch {
    return false;
  }
}

async function joinSplitLineage(args: {
  parentId: string;
  adoption: AdoptWrite;
  actorId: string;
  exceptions: Date[];
  instanceAt: Date;
}): Promise<string | null> {
  const { parentId, adoption, actorId } = args;
  const spec = adoption.continuation;
  const now = new Date();
  const result = await withEvents(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "ScheduledMeeting" WHERE "id" = ${parentId} FOR UPDATE`;
    const taken = await tx.scheduledMeeting.findFirst({
      where: { externalEventId: spec.externalEventId, status: { not: "Cancelled" } },
      select: { id: true },
    });
    if (taken) return { id: taken.id, created: false };
    const parent = await tx.scheduledMeeting.findUnique({ where: { id: parentId }, select: meetingSelect });
    if (!parent) return null;
    const created = await createContinuationRow(tx, {
      parentId,
      parent,
      spec,
      cut: adoption.cut,
      shiftMs: adoption.shiftMs,
      parentRule: adoption.parentRule,
      transferred: false,
      fold: adoption.parentRule === null,
      now,
      actor: memberActor(actorId),
    });
    if (parent.organizerId !== actorId && !parent.participantUserIds.includes(actorId)) {
      await tx.scheduledMeeting.update({ where: { id: created.id }, data: { participantUserIds: { push: actorId } } });
    }
    if (args.exceptions.length > 0) {
      await tx.meetingException.createMany({
        data: args.exceptions.map((originalStart) => ({ scheduledMeetingId: created.id, originalStart, cancelled: true })),
        skipDuplicates: true,
      });
    }
    return { id: created.id, created: true };
  });
  if (!result) return null;
  const row = await prisma.scheduledMeeting.findUnique({
    where: { id: result.id },
    select: { id: true, organizerId: true, participantUserIds: true, selectedAt: true, createdAt: true },
  });
  if (row) await ensureOccurrenceRoster(row, args.instanceAt);
  await syncMeetingShares(result.id);
  if (result.created) await syncMeetingShares(parentId);
  return result.id;
}

/**
 * The public create/update/cancel entry points. Each can change the organizer's
 * and every internal attendee's Google calendar, so a success stamps them all
 * and no caller (route, MCP tool, partner flow) has to remember to.
 */
export async function createScheduledMeeting(
  input: CreateScheduledMeetingInput,
): Promise<CreateScheduledMeetingResult> {
  const result = await createScheduledMeetingImpl(input);
  if (result.ok) {
    await markCalendarChanged(result.meeting.organizerId, result.meeting.participantUserIds ?? []);
  }
  return result;
}

export async function updateScheduledMeeting(
  meetingId: string,
  actorUserId: string,
  input: UpdateScheduledMeetingInput,
): Promise<UpdateScheduledMeetingResult> {
  const result = await updateScheduledMeetingImpl(meetingId, actorUserId, input);
  if (result.ok) {
    await (await import("~/booking/lib/booking.server")).syncBookingsToMeeting(meetingId, actorUserId);
    await markCalendarChanged(actorUserId, [result.meeting.organizerId, ...(result.meeting.participantUserIds ?? [])]);
  }
  return result;
}

export async function cancelScheduledMeeting(
  meetingId: string,
  actorUserId: string,
  opts?: Parameters<typeof cancelScheduledMeetingImpl>[2],
): Promise<CancelScheduledMeetingResult> {
  const result = await cancelScheduledMeetingImpl(meetingId, actorUserId, opts);
  if (result.ok && !result.alreadyCancelled) {
    await (await import("~/booking/lib/booking.server")).syncBookingsToMeeting(meetingId, actorUserId);
    const meeting = await prisma.scheduledMeeting.findUnique({
      where: { id: meetingId },
      select: { organizerId: true, participantUserIds: true },
    });
    await markCalendarChanged(actorUserId, [
      ...(meeting ? [meeting.organizerId, ...meeting.participantUserIds] : []),
    ]);
  }
  return result;
}
