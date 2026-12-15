// Partner CRM scheduling: the server-side half of specs/partner-crm.md §6.
// Three flows:
//   - Core schedules an interview (CreateEventModal via ScheduleInterviewModal)
//     and links the resulting ScheduledMeeting back to the application —
//     linkScheduledMeetingToApplication.
//   - A partner requests a meeting from the portal's real-scheduler grid —
//     createMeetingRequest.
//   - Core accepts or declines that request — respondToMeetingRequest.
// listPartnerMeetingsForContact and resolveMeetingParticipantIds are read-only
// helpers the API routes and portal loaders share.

import { prisma } from "~/lib/db.server";
import { emit, memberActor, SYSTEM, withEvents, withEventsTx, type EventTx } from "~/lib/events/emit.server";
import { NotFoundError } from "~/lib/http-error";
import type { PartnerMeetingOutcome } from "~/generated/prisma/enums";
import { currentTerm } from "~/lib/roles";
import { createScheduledMeeting } from "~/calendar/lib/scheduled-meeting.server";
import { computeUserFreeBusy } from "~/calendar/lib/availability.server";
import { slotStatus } from "~/calendar/lib/slot-availability";
import { logPartnerActivity } from "~/partners/lib/partner-activity.server";
import { notifyPartners, notifyPartnerContact, partnerNotifyRecipients } from "~/partners/lib/partner-notify.server";
import { sendMeetingRequestDeclinedEmail } from "~/partners/lib/partner-emails.server";

export type PartnerMeetingSummary = {
  id: string;
  title: string;
  startTime: string;
  durationMinutes: number;
  meetingUrl: string | null;
};

export type PartnerMeetingRequestSummary = {
  id: string;
  startTime: string;
  durationMinutes: number;
  status: "Pending" | "Declined" | "Expired";
  note: string | null;
  responseNote: string | null;
};

// ── Linking a real ScheduledMeeting to an application ───────────────────────

/**
 * Creates the PartnerMeeting CRM-link row for a ScheduledMeeting that was
 * just created (by Core's scheduler or by accepting a request), clears the
 * application's pending-request flag, and logs MeetingScheduled. When
 * `requestId` is given (the accept path), also resolves that request.
 */
export async function linkScheduledMeetingToApplication(input: {
  applicationId: string;
  scheduledMeetingId: string;
  actorUserId: string | null;
  requestId?: string | null;
}, tx?: EventTx): Promise<{ id: string; scheduledAt: Date } | null> {
  const [application, meeting] = await Promise.all([
    prisma.partnerApplication.findUnique({
      where: { id: input.applicationId },
      select: { id: true, applicantContactId: true },
    }),
    prisma.scheduledMeeting.findUnique({
      where: { id: input.scheduledMeetingId },
      select: { id: true, selectedAt: true, participantUserIds: true, meetingUrl: true },
    }),
  ]);
  if (!application || !meeting) return null;

  const scheduledAt = meeting.selectedAt ?? new Date();

  return withEventsTx(tx, async (tx) => {
    const row = await tx.partnerMeeting.create({
      data: {
        applicationId: input.applicationId,
        scheduledAt,
        attendeeUserIds: meeting.participantUserIds,
        contactId: application.applicantContactId ?? null,
        scheduledMeetingId: meeting.id,
      },
      select: { id: true, scheduledAt: true },
    });

    await tx.partnerApplication.updateMany({
      where: { id: input.applicationId },
      data: { meetingRequestedAt: null },
    });

    await logPartnerActivity(tx, {
      applicationId: input.applicationId,
      actorUserId: input.actorUserId,
      type: "MeetingScheduled",
      metadata: { scheduledMeetingId: meeting.id, meetingUrl: meeting.meetingUrl ?? null },
    });

    if (input.requestId) {
      await tx.partnerMeetingRequest.updateMany({
        where: { id: input.requestId },
        data: {
          status: "Accepted",
          scheduledMeetingId: meeting.id,
          respondedByUserId: input.actorUserId,
          respondedAt: new Date(),
        },
      });
    }

    await emit(tx, {
      type: "partner.meeting.linked",
      entityId: row.id,
      actor: input.actorUserId ? memberActor(input.actorUserId) : SYSTEM,
      data: { applicationId: input.applicationId, scheduledMeetingId: meeting.id },
    });
    return row;
  });
}

// ── Resolving who a meeting request's availability grid shows ──────────────

/**
 * The team a partner sees mutual availability for: the interview panel
 * (PartnerCrmSettings, default all active Core) for an application, or the
 * project's current-term assignments for a project page.
 */
export async function resolveMeetingParticipantIds(scope: {
  applicationId?: string | null;
  projectId?: string | null;
}): Promise<string[]> {
  if (scope.applicationId) {
    const settings = await prisma.partnerCrmSettings.findUnique({
      where: { id: "default" },
      select: { interviewPanelUserIds: true },
    });
    if (settings?.interviewPanelUserIds && settings.interviewPanelUserIds.length > 0) {
      return settings.interviewPanelUserIds;
    }
    return partnerNotifyRecipients();
  }
  if (scope.projectId) {
    const term = await currentTerm();
    if (!term) return [];
    const rows = await prisma.projectAssignment.findMany({
      where: { projectId: scope.projectId, termId: term.id },
      select: { userId: true },
    });
    return Array.from(new Set(rows.map((r) => r.userId)));
  }
  return [];
}

async function resolveNotifyLink(scope: {
  applicationId?: string | null;
  projectId?: string | null;
}): Promise<string | null> {
  if (scope.applicationId) return `/core/partners?application=${scope.applicationId}`;
  if (scope.projectId) {
    const link = await prisma.projectPartner.findFirst({
      where: { projectId: scope.projectId },
      select: { partnerOrgId: true },
    });
    return link ? `/core/partners/orgs/${link.partnerOrgId}` : null;
  }
  return null;
}

// ── A partner requests a meeting from the portal grid ───────────────────────

export async function createMeetingRequest(input: {
  contactId: string;
  applicationId?: string | null;
  projectId?: string | null;
  startTime: Date;
  durationMinutes: number;
  note?: string | null;
  actorUserId?: string | null;
}): Promise<{ id: string }> {
  const participantUserIds = await resolveMeetingParticipantIds({
    applicationId: input.applicationId ?? null,
    projectId: input.projectId ?? null,
  });
  const note = input.note?.trim() || null;

  const request = await withEvents(async (tx) => {
    const row = await tx.partnerMeetingRequest.create({
      data: {
        applicationId: input.applicationId ?? null,
        projectId: input.projectId ?? null,
        contactId: input.contactId,
        startTime: input.startTime,
        durationMinutes: input.durationMinutes,
        participantUserIds,
        note,
      },
      select: { id: true },
    });

    if (input.applicationId) {
      await tx.partnerApplication.updateMany({
        where: { id: input.applicationId },
        data: { meetingRequestedAt: new Date() },
      });
    }

    await logPartnerActivity(tx, {
      applicationId: input.applicationId ?? null,
      contactId: input.contactId,
      type: "MeetingRequested",
      metadata: { requestId: row.id, startTime: input.startTime.toISOString() },
    });
    await emit(tx, {
      type: "partner.meeting_request.created",
      entityId: row.id,
      actor: input.actorUserId ? memberActor(input.actorUserId) : SYSTEM,
      data: { applicationId: input.applicationId ?? null, projectId: input.projectId ?? null },
    });
    return row;
  });

  await notifyPartners({
    eventType: "partner.meeting_requested",
    title: "New meeting request",
    body: note,
    link: await resolveNotifyLink(input),
    dedupKey: `partner.meeting_requested:${request.id}`,
  });

  return { id: request.id };
}

// ── Core responds to a request ──────────────────────────────────────────────

export type RespondToMeetingRequestResult =
  | {
      ok: true;
      conflict?: true;
      busyUserIds?: string[];
      outsideHoursUserIds?: string[];
      scheduledMeetingId?: string;
    }
  | { ok: false; error: string };

export async function respondToMeetingRequest(input: {
  requestId: string;
  actorUserId: string;
  action: "accept" | "decline";
  note?: string | null;
}): Promise<RespondToMeetingRequestResult> {
  const request = await prisma.partnerMeetingRequest.findUnique({
    where: { id: input.requestId },
    include: { contact: { select: { id: true, name: true, email: true, userId: true } } },
  });
  if (!request) return { ok: false, error: "Meeting request not found" };
  if (request.status !== "Pending") {
    return { ok: false, error: "This request has already been handled" };
  }

  if (input.action === "decline") {
    const responseNote = input.note?.trim() || null;
    await withEvents(async (tx) => {
      await tx.partnerMeetingRequest.update({
        where: { id: request.id },
        data: {
          status: "Declined",
          responseNote,
          respondedByUserId: input.actorUserId,
          respondedAt: new Date(),
        },
      });
      await logPartnerActivity(tx, {
        applicationId: request.applicationId,
        contactId: request.contactId,
        actorUserId: input.actorUserId,
        type: "MeetingRequestDeclined",
        metadata: { requestId: request.id, note: responseNote },
      });
      await emit(tx, {
        type: "partner.meeting_request.responded",
        entityId: request.id,
        actor: memberActor(input.actorUserId),
        data: { action: "decline", applicationId: request.applicationId },
      });
    });
    await sendMeetingRequestDeclinedEmail(request.contact.email, request.contact.name, responseNote, {
      applicationId: request.applicationId,
      actorUserId: input.actorUserId,
    });
    return { ok: true };
  }

  // accept
  const [organizer, link] = await Promise.all([
    prisma.user.findUnique({
      where: { id: input.actorUserId },
      select: { daliEmail: true, dartmouthEmail: true },
    }),
    prisma.userCalendarLink.findFirst({
      where: { userId: input.actorUserId, provider: "Google", enabled: true },
      orderBy: { linkedAt: "asc" },
      select: { id: true },
    }),
  ]);
  const organizerEmail = organizer?.daliEmail ?? organizer?.dartmouthEmail;
  if (!organizerEmail) {
    return { ok: false, error: "You have no email on file to organize this meeting" };
  }

  const windowEnd = new Date(request.startTime.getTime() + request.durationMinutes * 60_000);
  const perUser = request.participantUserIds.length
    ? await Promise.all(
        request.participantUserIds.map((uid) => computeUserFreeBusy(uid, request.startTime, windowEnd)),
      )
    : [];
  const startMs = request.startTime.getTime();
  const endMs = windowEnd.getTime();
  const statuses = perUser.map((u) => ({ userId: u.userId, status: slotStatus(u, startMs, endMs) }));
  const busyUserIds = statuses.filter((u) => u.status === "busy").map((u) => u.userId);
  const outsideHoursUserIds = statuses.filter((u) => u.status === "outsideHours").map((u) => u.userId);
  const conflict = busyUserIds.length > 0 || outsideHoursUserIds.length > 0;

  const created = await createScheduledMeeting({
    source: "partner",
    organizerId: input.actorUserId,
    organizerEmail,
    title: `DALI x ${request.contact.name}`,
    durationMinutes: request.durationMinutes,
    scope: { type: "UserList", participantUserIds: request.participantUserIds },
    startTime: request.startTime.toISOString(),
    organizerCalendarLinkId: link?.id,
    guestEmails: [request.contact.email],
    addMeet: true,
  });
  if (!created.ok) return { ok: false, error: created.error };

  const applicationId = request.applicationId;
  if (applicationId) {
    await withEvents(async (tx) => {
      await linkScheduledMeetingToApplication(
        {
          applicationId,
          scheduledMeetingId: created.meeting.id,
          actorUserId: input.actorUserId,
          requestId: request.id,
        },
        tx,
      );
      await emit(tx, {
        type: "partner.meeting_request.responded",
        entityId: request.id,
        actor: memberActor(input.actorUserId),
        data: { action: "accept", applicationId },
      });
    });
  } else {
    // Project-scoped request: no PartnerApplication to link — resolve the
    // request itself and log on the contact/org timeline directly.
    await withEvents(async (tx) => {
      await tx.partnerMeetingRequest.update({
        where: { id: request.id },
        data: {
          status: "Accepted",
          scheduledMeetingId: created.meeting.id,
          respondedByUserId: input.actorUserId,
          respondedAt: new Date(),
        },
      });
      await logPartnerActivity(tx, {
        contactId: request.contactId,
        actorUserId: input.actorUserId,
        type: "MeetingScheduled",
        metadata: {
          scheduledMeetingId: created.meeting.id,
          meetingUrl: created.meeting.meetingUrl ?? null,
          projectId: request.projectId,
        },
      });
      await emit(tx, {
        type: "partner.meeting_request.responded",
        entityId: request.id,
        actor: memberActor(input.actorUserId),
        data: { action: "accept", applicationId: null },
      });
    });
  }

  await notifyPartnerContact({
    eventType: "partner.meeting_request_accepted",
    contact: request.contact,
    title: "Your meeting request was accepted",
    body: "The meeting is on your calendar. Check your email for the invite.",
    link: request.applicationId ? `/partner/applications/${request.applicationId}` : "/partner",
  });

  return {
    ok: true,
    ...(conflict ? { conflict: true as const, busyUserIds, outsideHoursUserIds } : {}),
    scheduledMeetingId: created.meeting.id,
  };
}

// ── Read helpers for the portal ─────────────────────────────────────────────

/** Upcoming ScheduledMeetings the contact is a guest on, across every
 *  application/project — shown in the portal's Meetings section. */
export async function listPartnerMeetingsForContact(
  contactEmail: string,
): Promise<PartnerMeetingSummary[]> {
  const rows = await prisma.scheduledMeeting.findMany({
    where: {
      guestEmails: { has: contactEmail.toLowerCase() },
      status: { not: "Cancelled" },
      selectedAt: { gte: new Date() },
    },
    orderBy: { selectedAt: "asc" },
    select: { id: true, title: true, selectedAt: true, durationMinutes: true, meetingUrl: true },
  });
  return rows
    .filter((r): r is typeof r & { selectedAt: Date } => r.selectedAt !== null)
    .map((r) => ({
      id: r.id,
      title: r.title,
      startTime: r.selectedAt.toISOString(),
      durationMinutes: r.durationMinutes,
      meetingUrl: r.meetingUrl,
    }));
}

export type PartnerMeetingGroups = {
  upcoming: PartnerMeetingSummary[];
  past: PartnerMeetingSummary[];
};

const MEETING_SELECT = {
  id: true,
  title: true,
  selectedAt: true,
  durationMinutes: true,
  meetingUrl: true,
} as const;

type MeetingRow = {
  id: string;
  title: string;
  selectedAt: Date | null;
  durationMinutes: number;
  meetingUrl: string | null;
};

function toMeetingSummaries(rows: MeetingRow[]): PartnerMeetingSummary[] {
  return rows
    .filter((r): r is MeetingRow & { selectedAt: Date } => r.selectedAt !== null)
    .map((r) => ({
      id: r.id,
      title: r.title,
      startTime: r.selectedAt.toISOString(),
      durationMinutes: r.durationMinutes,
      meetingUrl: r.meetingUrl,
    }));
}

const PAST_MEETINGS_LIMIT = 20;

/** Meetings scoped to one project that the contact is a guest on. */
export async function listPartnerProjectMeetings(input: {
  projectId: string;
  contactEmail: string;
}): Promise<PartnerMeetingGroups> {
  const where = {
    scopeType: "Project" as const,
    scopeId: input.projectId,
    guestEmails: { has: input.contactEmail.toLowerCase() },
    status: { not: "Cancelled" as const },
  };
  const now = new Date();
  const [upcoming, past] = await Promise.all([
    prisma.scheduledMeeting.findMany({
      where: { ...where, selectedAt: { gte: now } },
      orderBy: { selectedAt: "asc" },
      select: MEETING_SELECT,
    }),
    prisma.scheduledMeeting.findMany({
      where: { ...where, selectedAt: { lt: now } },
      orderBy: { selectedAt: "desc" },
      take: PAST_MEETINGS_LIMIT,
      select: MEETING_SELECT,
    }),
  ]);
  return { upcoming: toMeetingSummaries(upcoming), past: toMeetingSummaries(past) };
}

/** Meetings linked to one application through its PartnerMeeting rows. */
export async function listPartnerApplicationMeetings(applicationId: string): Promise<PartnerMeetingGroups> {
  const rows = await prisma.partnerMeeting.findMany({
    where: {
      applicationId,
      scheduledMeeting: { is: { status: { not: "Cancelled" }, selectedAt: { not: null } } },
    },
    select: { scheduledMeeting: { select: MEETING_SELECT } },
  });
  const meetings = toMeetingSummaries(
    rows.map((r) => r.scheduledMeeting).filter((m): m is MeetingRow => m !== null),
  );
  const now = Date.now();
  return {
    upcoming: meetings.filter((m) => Date.parse(m.startTime) >= now).sort((a, b) => a.startTime.localeCompare(b.startTime)),
    past: meetings.filter((m) => Date.parse(m.startTime) < now).sort((a, b) => b.startTime.localeCompare(a.startTime)),
  };
}

/** Pending and declined requests for one application or project, for the
 *  portal's Meetings section (and Core's modal Meetings tab). */
export async function listPartnerMeetingRequests(scope: {
  applicationId?: string | null;
  projectId?: string | null;
}): Promise<{ pending: PartnerMeetingRequestSummary[]; declined: PartnerMeetingRequestSummary[] }> {
  const rows = await prisma.partnerMeetingRequest.findMany({
    where: {
      ...(scope.applicationId ? { applicationId: scope.applicationId } : {}),
      ...(scope.projectId ? { projectId: scope.projectId } : {}),
      status: { in: ["Pending", "Declined"] },
    },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      startTime: true,
      durationMinutes: true,
      status: true,
      note: true,
      responseNote: true,
    },
  });
  const toSummary = (r: (typeof rows)[number]): PartnerMeetingRequestSummary => ({
    id: r.id,
    startTime: r.startTime.toISOString(),
    durationMinutes: r.durationMinutes,
    status: r.status as "Pending" | "Declined",
    note: r.note,
    responseNote: r.responseNote,
  });
  return {
    pending: rows.filter((r) => r.status === "Pending").map(toSummary),
    declined: rows.filter((r) => r.status === "Declined").map(toSummary),
  };
}

export async function logPartnerMeeting(input: {
  applicationId: string;
  scheduledAt: Date;
  attendeeUserIds: string[];
  notes: string | null;
  actorUserId: string;
}): Promise<{ id: string; scheduledAt: Date }> {
  const app = await prisma.partnerApplication.findUnique({
    where: { id: input.applicationId },
    select: { applicantContactId: true },
  });
  if (!app) throw new NotFoundError(`Partner application ${input.applicationId} not found`);
  const meeting = await withEvents(async (tx) => {
    const row = await tx.partnerMeeting.create({
      data: {
        applicationId: input.applicationId,
        scheduledAt: input.scheduledAt,
        attendeeUserIds: input.attendeeUserIds,
        notes: input.notes,
        contactId: app.applicantContactId ?? null,
      },
      select: { id: true },
    });
    await logPartnerActivity(tx, {
      applicationId: input.applicationId,
      actorUserId: input.actorUserId,
      type: "MeetingScheduled",
      metadata: { meetingId: row.id, scheduledAt: input.scheduledAt.toISOString() },
    });
    await emit(tx, {
      type: "partner.meeting.logged",
      entityId: row.id,
      actor: memberActor(input.actorUserId),
      data: { applicationId: input.applicationId },
    });
    return row;
  });
  return { id: meeting.id, scheduledAt: input.scheduledAt };
}

export async function debriefPartnerMeeting(input: {
  applicationId: string;
  meetingId: string;
  debrief?: string | null;
  outcome?: PartnerMeetingOutcome | null;
  actorUserId: string;
}): Promise<void> {
  const { applicationId, meetingId, debrief, outcome } = input;
  await withEvents(async (tx) => {
    const { count } = await tx.partnerMeeting.updateMany({
      where: { id: meetingId, applicationId },
      data: {
        ...(debrief !== undefined ? { debrief } : {}),
        ...(outcome ? { outcome } : {}),
      },
    });
    if (count === 0) throw new NotFoundError(`Partner meeting ${meetingId} not found`);
    await logPartnerActivity(tx, {
      applicationId,
      actorUserId: input.actorUserId,
      type: "MeetingDebriefed",
      metadata: { meetingId, ...(outcome ? { outcome } : {}) },
    });
    await emit(tx, {
      type: "partner.meeting.debriefed",
      entityId: meetingId,
      actor: memberActor(input.actorUserId),
      data: { applicationId, ...(outcome ? { outcome } : {}) },
    });
  });
}
