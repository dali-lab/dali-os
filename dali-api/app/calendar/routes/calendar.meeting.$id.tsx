import { PageTitle } from "~/components/PageTitle";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { reconcileForPageLoad } from "~/calendar/lib/google-reconcile.server";
import {
  cancelMaybeDeletedMeeting,
  keepMaybeDeletedMeeting,
  loadGoogleSyncState,
} from "~/calendar/lib/google-sync-state.server";
import { GoogleSyncRows, GoogleUpdatedLine } from "~/calendar/components/GoogleSyncRows";
import { Link, useFetcher, useFetchers, useLoaderData } from "react-router";
import QRCode from "qrcode";
import {
  ChevronLeft,
  ChevronRight,
  FileText,
  Users,
  Video,
  Pencil,
  Clock,
  MapPin,
  Shapes,
  Plus,
  QrCode,
  ScanLine,
  Tablet,
  X,
} from "lucide-react";
import { Select } from "~/components/ui/floating";
import { Radio } from "~/components/ui/Radio";
import { IconButton } from "~/components/ui/IconButton";
import { Modal, ModalFooter, ModalHeader } from "~/components/Modal";
import { useOsChrome } from "~/components/os-chrome";
import { Pill } from "~/components/ui/Pill";
import { cn } from "~/lib/cn";
import { requireAuth, redirectToPortalUnlessLabMember, isLabMemberSession } from "~/lib/auth";
import { redirectToLogin } from "~/lib/login-next";
import { prisma } from "~/lib/db.server";
import { getUserRoles, isProjectMember } from "~/lib/roles";
import { walletTokensConfigured } from "~/wallet/lib/wallet-token.server";
import { getActiveDisplayScan, startDisplayScan, stopDisplayScan } from "~/lib/display-scan.server";
import { useDialog } from "~/components/ui/dialog";
import { useToast } from "~/components/ui/toast";
import { fullName } from "~/lib/display";
import { AttendeeScanner } from "~/components/AttendeeScanner";
import { getAttendanceCaps } from "~/calendar/lib/attendance-access.server";
import { loadAttendancePanel } from "~/calendar/lib/attendance-panel.server";
import { AttendancePanel } from "~/components/meeting/attendance/AttendancePanel";
import { useMeetingAttendance } from "~/components/meeting/attendance/useMeetingAttendance";
import { CantMakeItButton } from "~/components/meeting/attendance/CantMakeItButton";
import { PendingRequestRow } from "~/components/meeting/attendance/PendingRequestRow";
import type { PanelRequest } from "~/components/meeting/attendance/types";
import { turnOffSelfCheckInLine } from "~/components/meeting/attendance/attendance-copy";
import { expandOccurrences, noteForOccurrence, ownsGoogleEvent, resolveOccurrence } from "~/calendar/lib/meeting-occurrences";
import { trackedEditAccess } from "~/calendar/lib/tracked-edit.server";
import { Tooltip } from "~/components/ui/floating";
import { meetingOccurrenceHref } from "~/calendar/lib/meeting-href";
import { patchScheduledMeeting } from "~/calendar/lib/meeting-events.server";
import { ensureOccurrenceRoster, seedMeetingRoster } from "~/calendar/lib/meeting-roster.server";
import { CHECK_IN_GRACE_MIN, parseOccurrenceParam } from "~/calendar/lib/meeting-occurrences";
import { CheckInPanel } from "~/components/CheckInPanel";
import { EditMeetingModal } from "~/calendar/components/EditMeetingModal";
import { AddMeetingNoteButton, OpenMeetingNoteButton } from "~/calendar/components/AddMeetingNoteModal";
import { AddMeetingWhiteboardButton } from "~/calendar/components/AddMeetingWhiteboardModal";
import { RecordPromptBanner } from "~/components/RecordPromptBanner";
import { NotebookPicker } from "~/components/notebooks/NotebookPicker";
import { useSeriesNotebook } from "~/calendar/lib/useSeriesNotebook";
import { pendingForm, pendingJson, useFetcherErrorToast } from "~/calendar/lib/fetcher-pending";
import { MeetingNotesCard } from "~/calendar/components/MeetingNotesCard";
import { loadNotesStream } from "~/calendar/lib/meeting-notes-stream.server";
import { simpleFilingEnabled } from "~/calendar/lib/simple-filing.server";
import type { Route } from "./+types/calendar.meeting.$id";
import { TextInput } from "~/components/ui/TextInput";
import { Button, buttonClasses } from "~/components/ui/Button";

export const meta: Route.MetaFunction = () => [{ title: "Meeting · DALI OS" }];

export const handle = {
  breadcrumb: (data: unknown) => {
    const d = data as { meetingLabel?: string } | undefined;
    return d?.meetingLabel || "Meeting";
  },
  // This page is the attendance/check-in surface for a meeting, so its home is
  // Attendance, not the URL-derived Calendar > Meeting trail.
  breadcrumbTrail: (data: unknown) => {
    const d = data as { meetingLabel?: string } | undefined;
    return [
      { label: "Attendance", to: "/attendance" },
      { label: d?.meetingLabel || "Event" },
    ];
  },
};

// One place for a meeting: its details + note + the whole attendance surface —
// the live roster (organizer marks present/absent), the self check-in QR (shared
// with attendees), and the wallet scan station — instead of those being spread
// across the note page, a standalone check-in route, and a separate scan route.
//
// A recurring meeting's note and roster are per occurrence: `?occurrence=` picks
// one (the calendar links each instance to its own), and without it the page
// opens on the occurrence nearest now.
const OCCURRENCE_NAV_BAND_MS = 40 * 24 * 60 * 60_000;

export async function loader({ request, params }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  const portalRedirect = await redirectToPortalUnlessLabMember(auth, request);
  if (portalRedirect) return portalRedirect;

  await reconcileForPageLoad(params.id);

  const [roles, meeting] = await Promise.all([
    getUserRoles(auth.user.sub, request),
    prisma.scheduledMeeting.findUnique({
    where: { id: params.id },
    select: {
      id: true,
      title: true,
      organizerId: true,
      meetingType: true,
      meetingTypeLabel: true,
      notebookId: true,
      notebook: { select: { id: true, title: true, archivedAt: true } },
      attendanceMode: true,
      projectId: true,
      project: { select: { name: true, recordingPolicy: true } },
      selectedAt: true,
      createdAt: true,
      durationMinutes: true,
      recurrenceRule: true,
      recordPrompt: true,
      externalEventId: true,
      googleEventOrigin: true,
      participantUserIds: true,
      optionalUserIds: true,
      location: true,
      description: true,
      status: true,
      scopeType: true,
      isCoreMeeting: true,
      meetingUrl: true,
      organizer: { select: { firstName: true, lastName: true } },
      exceptions: {
        select: { originalStart: true, overrideStart: true, overrideDurationMin: true, cancelled: true },
      },
      notePages: { where: { archivedAt: null }, select: { id: true, meetingOccurrenceStart: true } },
      whiteboardPage: { select: { id: true } },
    },
    }),
  ]);
  if (!meeting) {
    throw new Response("Not found", { status: 404 });
  }
  const cancelled = meeting.status === "Cancelled";

  const requested = parseOccurrenceParam(new URL(request.url).searchParams.get("occurrence"));
  const occurrence = resolveOccurrence(
    meeting,
    meeting.exceptions,
    requested ?? (meeting.recurrenceRule ? new Date() : null),
  );
  // Neighbours for the page's previous/next links — only a series with an
  // RRULE DALI can expand has any.
  const around = meeting.recurrenceRule
    ? expandOccurrences(
        meeting,
        meeting.exceptions,
        new Date(occurrence.originalStart.getTime() - OCCURRENCE_NAV_BAND_MS),
        new Date(occurrence.originalStart.getTime() + OCCURRENCE_NAV_BAND_MS),
      )
    : [];
  const at = around.findIndex((o) => o.originalStart.getTime() === occurrence.originalStart.getTime());
  const prevOccurrence = at > 0 ? around[at - 1]! : null;
  const nextOccurrence = at >= 0 && at < around.length - 1 ? around[at + 1]! : null;

  const isOrganizerOrCore = auth.user.sub === meeting.organizerId || roles.isCore;
  // Switching every door display to this event is the organizer's or Core's
  // call.
  const [attendance, projectMember, activeScan, recording] = await Promise.all([
    (cancelled ? Promise.resolve() : ensureOccurrenceRoster(meeting, occurrence.originalStart)).then(() =>
      prisma.meetingAttendance.findMany({
        where: { scheduledMeetingId: meeting.id, occurrenceStart: occurrence.originalStart },
        select: { userId: true },
      }),
    ),
    meeting.projectId ? isProjectMember(auth.user.sub, meeting.projectId, request) : false,
    isOrganizerOrCore ? getActiveDisplayScan() : null,
    // Meeting recording (specs/meeting-transcription.md): the occurrence's
    // most recent non-Failed row drives both the live "Recording · <name>"
    // pill and the Transcript link, and suppresses the record-prompt banner.
    // MeetingRecording.userId has no `user` relation, so the name (only
    // needed while it's actively Recording) is a separate lookup.
    prisma.meetingRecording
      .findMany({
        where: { scheduledMeetingId: meeting.id, occurrenceStart: occurrence.originalStart, status: { notIn: ["Failed"] } },
        select: { id: true, userId: true, status: true },
        orderBy: { createdAt: "desc" },
        take: 1,
      })
      .then(async ([row]) => ({
        row,
        liveUser:
          row?.status === "Recording"
            ? await prisma.user.findUnique({
                where: { id: row.userId },
                select: { firstName: true, lastName: true, daliEmail: true },
              })
            : null,
      })),
  ]);
  const { row: activeRecordingRow, liveUser: liveRecordingUser } = recording;

  // Managing (marking others, sharing the QR, scanning) is the organizer, Core,
  // or a project member — the same authority as the attendance-toggle route. An
  // invited attendee can still open the page to self check-in.
  const canManage = auth.user.sub === meeting.organizerId || roles.isCore || projectMember;
  const viewerRow = attendance.find((a) => a.userId === auth.user.sub);
  // A "None"-scoped meeting isn't addressed to a group or a hand-picked list —
  // it's the lab-wide kind, which is what an event on the general calendar
  // becomes when it's tracked. Any lab member can open it (read-only, since
  // canManage is unchanged); without this the popover would offer them an
  // Attendance link that 404s.
  const labWide = meeting.scopeType === "None" && roles.isCurrentMember;
  const invited = viewerRow !== undefined || meeting.participantUserIds.includes(auth.user.sub);
  if (!canManage && !invited && !labWide) throw new Response("Not found", { status: 404 });

  const selfCheckIn = meeting.attendanceMode === "SelfCheckIn";
  const caps = await getAttendanceCaps(auth, meeting, { request });
  const panel = await loadAttendancePanel({ meeting, occurrence, viewerId: auth.user.sub, caps });

  // Adding a note after the fact is the organizer's or Core's call — narrower
  // than canManage (a project member marks attendance but doesn't file the
  // meeting's doc), and the same authority attachMeetingNote re-checks.
  const canAddNote = isOrganizerOrCore && !cancelled;
  const canEdit = canAddNote;
  const trackedAccess = canEdit && !ownsGoogleEvent(meeting) ? await trackedEditAccess(meeting.id, auth.user.sub) : null;
  const googleSync = await loadGoogleSyncState({ meetingId: meeting.id, viewerId: auth.user.sub, isCore: roles.isCore });
  const canStartNote =
    !cancelled &&
    (canAddNote ||
      ((meeting.notePages.length > 0 || !!meeting.notebookId) &&
        (canManage || meeting.participantUserIds.includes(auth.user.sub))));

  const ipadScanOn =
    activeScan?.meetingId === meeting.id &&
    activeScan.occurrenceStart.getTime() === occurrence.originalStart.getTime();
  const ipadScan = canEdit && !cancelled
    ? {
        on: ipadScanOn,
        // Another event has the iPads; this one can take them over.
        busyWith: activeScan && !ipadScanOn ? activeScan.title : null,
        busyHref:
          activeScan && !ipadScanOn
            ? meetingOccurrenceHref(activeScan.meetingId, activeScan.occurrenceStart.toISOString())
            : null,
        ended:
          meeting.selectedAt !== null &&
          occurrence.end.getTime() + CHECK_IN_GRACE_MIN * 60_000 <= Date.now(),
      }
    : null;

  // The QR/link is a sharing affordance, so it's only generated for a manager.
  const checkInUrl =
    selfCheckIn && canManage && !cancelled ? `${new URL(request.url).origin}/calendar/check-in/${meeting.id}` : null;
  const [proposalRows, checkInQrSvg] = await Promise.all([
    canManage && !cancelled
      ? prisma.meetingTimeProposal.findMany({
          where: { scheduledMeetingId: meeting.id, status: "Pending" },
          select: {
            id: true,
            proposedStart: true,
            proposedBy: { select: { firstName: true, lastName: true } },
          },
          orderBy: { createdAt: "asc" },
        })
      : [],
    checkInUrl ? QRCode.toString(checkInUrl, { type: "svg", margin: 1, width: 180 }) : null,
  ]);

  const typeLabel =
    meeting.meetingType === "Other"
      ? meeting.meetingTypeLabel || "Meeting"
      : (meeting.meetingType ?? "Meeting");

  // A trashed notebook stays the series default so a restore re-attaches,
  // but the page treats it as none until then.
  const liveNotebook =
    meeting.notebook && meeting.notebook.archivedAt === null
      ? { id: meeting.notebook.id, title: meeting.notebook.title }
      : null;

  const searchParams = new URL(request.url).searchParams;
  const notesStream = (await simpleFilingEnabled(auth.user.sub, request))
    ? await loadNotesStream({
        meetingId: meeting.id,
        viewerId: auth.user.sub,
        request,
        earlier: searchParams.get("earlier") === "1",
      })
    : null;
  const earlierParams = new URLSearchParams(searchParams);
  earlierParams.set("earlier", "1");

  return {
    cancelled,
    googleSync,
    notesStream,
    earlierSearch: `?${earlierParams}`,
    meetingId: meeting.id,
    meetingLabel: meeting.title,
    typeLabel,
    isCoreMeeting: meeting.isCoreMeeting,
    organizerName: fullName(meeting.organizer),
    selectedAtIso: meeting.selectedAt ? occurrence.start.toISOString() : null,
    occurrenceStart: occurrence.originalStart.toISOString(),
    prevOccurrence: prevOccurrence
      ? { start: prevOccurrence.originalStart.toISOString(), when: prevOccurrence.start.toISOString() }
      : null,
    nextOccurrence: nextOccurrence
      ? { start: nextOccurrence.originalStart.toISOString(), when: nextOccurrence.start.toISOString() }
      : null,
    location: meeting.location,
    description: meeting.description,
    notePageId: noteForOccurrence(meeting.notePages, occurrence.originalStart)?.id ?? null,
    // The meeting keeps notes, so this occurrence's doc is made on demand.
    canOpenNote: (meeting.meetingType != null && meeting.notePages.length > 0) || liveNotebook !== null,
    notebook: liveNotebook,
    recurring: meeting.recurrenceRule !== null,
    whiteboardPageId: meeting.whiteboardPage?.id ?? null,
    // Adding a whiteboard is the same authority as adding a note. hasType lets
    // the add flow skip the About/type step when the meeting already knows it.
    canAddWhiteboard: canAddNote,
    hasType: meeting.meetingType != null,
    canAddNote,
    canStartNote,
    // Adding/changing the meeting's project after the fact (behind the
    // unified-core-project-meetings flag) is the same authority as adding a
    // note; the action re-checks organizer/Core + project membership.
    canSetProject: canAddNote,
    projectId: meeting.projectId,
    projectName: meeting.project?.name ?? null,
    meetingType: meeting.meetingType,
    meetingUrl: meeting.meetingUrl,
    canManage,
    // Narrower than canManage: editing the event is the organizer's or Core's
    // call, as updateScheduledMeeting enforces.
    canInvite: canEdit,
    editLockedReason: trackedAccess && !trackedAccess.editable ? trackedAccess.message : null,
    savesToGoogle: trackedAccess?.editable === true,
    ipadScan,
    selfCheckIn,
    // Switching an existing meeting to self check-in is the same authority as
    // editing it, narrowed to the roles that may create one (the create API's
    // canViewForms gate). The action re-checks both.
    canEnableSelfCheckIn:
      !cancelled && !selfCheckIn && (auth.user.sub === meeting.organizerId || roles.isCore) && roles.canViewForms,
    canDisableSelfCheckIn: !cancelled && selfCheckIn && isOrganizerOrCore,
    canRequestExcuse:
      !cancelled &&
      invited &&
      auth.user.sub !== meeting.organizerId &&
      meeting.selectedAt !== null &&
      occurrence.start.getTime() > Date.now(),
    panel,
    viewerInvited: viewerRow !== undefined,
    viewerPresent: panel.rows.some((r) => r.userId === auth.user.sub && r.status === "Here"),
    checkInUrl,
    checkInQrSvg,
    walletConfigured: walletTokensConfigured(),
    proposals: proposalRows.map((p) => ({
      id: p.id,
      proposedStartIso: p.proposedStart.toISOString(),
      proposerName: fullName(p.proposedBy),
    })),
    recordingPolicy: meeting.project?.recordingPolicy ?? "Allowed",
    recordPromptEnabled: meeting.recordPrompt,
    canDontSuggestRecording: auth.user.sub === meeting.organizerId || roles.isCore,
    windowEndIso: occurrence.end.toISOString(),
    activeRecording: activeRecordingRow ? { id: activeRecordingRow.id, userId: activeRecordingRow.userId } : null,
    liveRecordingName: liveRecordingUser ? fullName(liveRecordingUser) || liveRecordingUser.daliEmail || "Someone" : null,
    doneRecordingId: activeRecordingRow?.status === "Done" ? activeRecordingRow.id : null,
  };
}

// Turn on self check-in for a meeting created without it, so its QR code and
// link appear. The roster is backfilled the way attachMeetingNote does it, since
// check-in only marks people who already have an attendance row.
export async function action({ request, params }: Route.ActionArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return redirectToLogin(request);
  if (!(await isLabMemberSession(auth, request))) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }
  const form = await request.formData();
  const intent = form.get("intent");
  if (intent === "start-ipad-scan" || intent === "takeover-ipad-scan" || intent === "stop-ipad-scan") {
    return ipadScanAction(request, params.id, auth.user.sub, intent, form);
  }
  // "Don't suggest recording this meeting" (RecordPromptBanner's overflow):
  // organizer or Core silences the prompt for the whole series.
  if (intent === "keep-maybe-deleted" || intent === "cancel-maybe-deleted") {
    const result =
      intent === "keep-maybe-deleted"
        ? await keepMaybeDeletedMeeting(params.id, auth.user.sub)
        : await cancelMaybeDeletedMeeting(params.id, auth.user.sub);
    if (!result.ok) return Response.json({ error: result.error }, { status: result.status });
    return Response.json({ ok: true });
  }
  if (intent === "recordPrompt") {
    const meeting = await prisma.scheduledMeeting.findUnique({
      where: { id: params.id },
      select: { organizerId: true, status: true },
    });
    if (!meeting || meeting.status === "Cancelled") {
      return Response.json({ error: "Not found" }, { status: 404 });
    }
    const roles = await getUserRoles(auth.user.sub, request);
    if (auth.user.sub !== meeting.organizerId && !roles.isCore) {
      return Response.json({ error: "Forbidden" }, { status: 403 });
    }
    await patchScheduledMeeting(params.id, { recordPrompt: false }, "record_prompt", auth.user.sub);
    return Response.json({ ok: true });
  }
  if (intent !== "enable-self-check-in" && intent !== "disable-self-check-in") {
    return Response.json({ error: "Unknown intent" }, { status: 400 });
  }

  const meeting = await prisma.scheduledMeeting.findUnique({
    where: { id: params.id },
    select: {
      id: true,
      organizerId: true,
      participantUserIds: true,
      status: true,
      selectedAt: true,
      createdAt: true,
    },
  });
  if (!meeting || meeting.status === "Cancelled") {
    return Response.json({ error: "Not found" }, { status: 404 });
  }
  const roles = await getUserRoles(auth.user.sub, request);
  const canEdit = auth.user.sub === meeting.organizerId || roles.isCore;
  if (intent === "disable-self-check-in") {
    if (!canEdit) return Response.json({ error: "Forbidden" }, { status: 403 });
    await patchScheduledMeeting(
      meeting.id,
      { attendanceMode: "Roster", selfCheckInSince: null },
      "attendance_mode",
      auth.user.sub,
    );
    await stopDisplayScan(meeting.id);
    return Response.json({ ok: true });
  }
  if (!canEdit || !roles.canViewForms) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  await patchScheduledMeeting(
    meeting.id,
    { attendanceMode: "SelfCheckIn", selfCheckInSince: new Date() },
    "attendance_mode",
    auth.user.sub,
  );
  await seedMeetingRoster(meeting);
  return Response.json({ ok: true });
}

async function ipadScanAction(
  request: Request,
  meetingId: string,
  userId: string,
  intent: "start-ipad-scan" | "takeover-ipad-scan" | "stop-ipad-scan",
  form: FormData,
) {
  const meeting = await prisma.scheduledMeeting.findUnique({
    where: { id: meetingId },
    select: { organizerId: true, status: true },
  });
  if (!meeting || meeting.status === "Cancelled") {
    return Response.json({ error: "Not found" }, { status: 404 });
  }
  const roles = await getUserRoles(userId, request);
  if (meeting.organizerId !== userId && !roles.isCore) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  if (intent === "stop-ipad-scan") {
    await stopDisplayScan(meetingId);
    return Response.json({ ok: true });
  }
  const occurrenceStart = parseOccurrenceParam(form.get("occurrenceStart"));
  if (!occurrenceStart) return Response.json({ error: "Missing occurrenceStart" }, { status: 400 });
  const result = await startDisplayScan(meetingId, occurrenceStart, userId, {
    takeOver: intent === "takeover-ipad-scan",
  });
  if (!result.ok) return Response.json({ error: result.error }, { status: result.status });
  return Response.json({ ok: true, displaced: result.displaced });
}

const proposalKey = (proposalId: string) => `proposal:${proposalId}`;

type Proposal = { id: string; proposedStartIso: string; proposerName: string };

export function ProposedTimesCard({ meetingId, proposals }: { meetingId: string; proposals: Proposal[] }) {
  const { card, sectionTitle } = useOsChrome();
  const answered = new Set(
    useFetchers()
      .filter((f) => f.key.startsWith("proposal:"))
      .map((f) => pendingJson<{ proposalId: string }>(f)?.proposalId),
  );

  if (proposals.every((p) => answered.has(p.id))) return null;

  return (
    <section className={cn(card, "flex flex-col gap-5 p-6")}>
      <h2 className={cn(sectionTitle, "flex items-center gap-2")}>
        <Clock className="size-icon-lg text-muted-foreground" /> Proposed times
      </h2>
      <ul className="flex flex-col gap-4">
        {proposals.map((p) => (
          <ProposalRow key={p.id} meetingId={meetingId} proposal={p} />
        ))}
      </ul>
    </section>
  );
}

/** One fetcher per proposal: answering one must not abort another's in-flight answer. */
function ProposalRow({ meetingId, proposal: p }: { meetingId: string; proposal: Proposal }) {
  const fetcher = useFetcher<{ ok?: boolean; error?: string; gcalError?: string | null }>({ key: proposalKey(p.id) });
  useFetcherErrorToast(fetcher);

  if (pendingJson(fetcher)) return null;

  function respond(action: "accept" | "decline") {
    fetcher.submit(
      { action, proposalId: p.id },
      {
        method: "post",
        action: `/api/scheduled-meetings/${meetingId}/proposal`,
        encType: "application/json",
      },
    );
  }

  const busy = fetcher.state !== "idle";
  return (
    <li className="flex flex-col gap-3">
      <div>
        <p className="text-base font-medium text-foreground">{p.proposerName}</p>
        <p className="text-sm text-muted-foreground">
          {new Date(p.proposedStartIso).toLocaleString(undefined, {
            weekday: "short",
            month: "short",
            day: "numeric",
            hour: "numeric",
            minute: "2-digit",
          })}
        </p>
      </div>
      <div className="flex items-center gap-2">
        <Button variant="primary"
          type="button"
          disabled={busy}
          onClick={() => respond("accept")}
        >
          Accept
        </Button>
        <button type="button" disabled={busy} onClick={() => respond("decline")} className={buttonClasses("ghost")}>
          Decline
        </button>
      </div>
      {fetcher.data?.gcalError && (
        <p className="text-sm text-muted-foreground">Rescheduled, but Google Calendar sync failed: {fetcher.data.gcalError}</p>
      )}
    </li>
  );
}

// The design's outlined pill: every secondary action in the header row wears
// it, so "Add a project" reads as the same kind of control as "Add meeting notes".
const actionBtnClass = buttonClasses("secondary");

type MeetingTypeChoice = "Team" | "Partner" | "Other";

// Add or change the meeting's project after creation (behind the
// unified-core-project-meetings flag). Posts `set-meeting-project` to the
// calendar action, which sets the type/project and re-files the note into the
// project's meeting-notes folder. Shown only to the organizer or Core.
function MeetingProjectModal({
  meetingId,
  projectId,
  meetingType,
  onClose,
}: {
  meetingId: string;
  projectId: string | null;
  meetingType: "Team" | "Partner" | "Other" | null;
  onClose: () => void;
}) {
  const { formClass } = useOsChrome();
  const fetcher = useFetcher<{ ok?: boolean; error?: string }>();
  const [projects, setProjects] = useState<{ id: string; name: string }[]>([]);
  const [selProject, setSelProject] = useState(projectId ?? "");
  const [subtype, setSubtype] = useState<MeetingTypeChoice>(
    meetingType === "Partner" ? "Partner" : meetingType === "Other" ? "Other" : "Team",
  );
  const [label, setLabel] = useState("");

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        // Same authorized set the create form's About picker uses (Projects
        // only): all projects for Core, own for a member.
        const res = await fetch("/api/move-destinations", { credentials: "include" });
        const json = await res.json();
        const dests = (json.destinations ?? []) as { type: string; id: string | null; label: string }[];
        if (!cancelled) {
          setProjects(
            dests.filter((x) => x.type === "Project" && x.id).map((x) => ({ id: x.id!, name: x.label })),
          );
        }
      } catch {
        // Leave empty. The picker still renders, just with no options to pick.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Guards against stale fetcher.data from an earlier submit closing a
  // freshly reopened modal before this one has submitted anything.
  const submittedRef = useRef(false);
  // Closes as soon as the action result arrives rather than waiting for the
  // loader revalidation that follows to finish.
  useEffect(() => {
    if (submittedRef.current && fetcher.state !== "submitting" && fetcher.data?.ok) {
      submittedRef.current = false;
      onClose();
    }
  }, [fetcher.state, fetcher.data, onClose]);

  const submitting = fetcher.state !== "idle";
  const canSubmit = !!selProject && (subtype !== "Other" || label.trim().length > 0) && !submitting;

  function submit() {
    if (!canSubmit) return;
    const fields: Record<string, string> = {
      intent: "set-meeting-project",
      meetingId,
      projectId: selProject,
      meetingType: subtype,
    };
    if (subtype === "Other") fields.meetingTypeLabel = label.trim();
    submittedRef.current = true;
    fetcher.submit(fields, { method: "post", action: "/calendar" });
  }

  return (
    <Modal open onClose={onClose} labelledBy="meeting-project-title">
      <ModalHeader
        titleId="meeting-project-title"
        title={projectId ? "Change project" : "Add a project"}
        subtitle="Files the meeting's note in the project and puts it on the project's calendar."
        onClose={onClose}
      />
      <div className={cn(formClass, "flex flex-col gap-5")}>
        <div className="flex flex-col gap-2">
          <span className="os-field-label">Project</span>
          <Select
            value={selProject}
            onChange={setSelProject}
            options={[
              { value: "", label: "Select a project…" },
              ...projects.map((p) => ({ value: p.id, label: p.name })),
            ]}
            buttonClassName="w-full"
          />
        </div>
        <div className="flex flex-col gap-2">
          <span className="os-field-label">Meeting type</span>
          <div className="flex items-center gap-5">
            <Radio name="mp-subtype" checked={subtype === "Team"} onChange={() => setSubtype("Team")} label="Team" />
            <Radio name="mp-subtype" checked={subtype === "Partner"} onChange={() => setSubtype("Partner")} label="Partner" />
            <Radio name="mp-subtype" checked={subtype === "Other"} onChange={() => setSubtype("Other")} label="Other" />
          </div>
          {subtype === "Other" && (
            <TextInput
              aria-label="Meeting type name"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="e.g. Design review"
              maxLength={80}
            />
          )}
        </div>
        {fetcher.data?.error && <p className="text-sm text-destructive">{fetcher.data.error}</p>}
      </div>
      <ModalFooter onCancel={onClose}>
        <Button pending={submitting} variant="primary" type="button" disabled={!canSubmit} onClick={submit}>
          Save
        </Button>
      </ModalFooter>
    </Modal>
  );
}

function Fact({ label, children, note }: { label: string; children: ReactNode; note?: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <span className="os-field-label">{label}</span>
      <div className="flex min-w-0 items-center gap-2 text-base text-foreground">{children}</div>
      {note}
    </div>
  );
}

// Format in the viewer's own timezone (browser locale). No server tz needed.
function formatWhen(iso: string) {
  return new Date(iso).toLocaleString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export default function CalendarMeetingPage() {
  const d = useLoaderData<typeof loader>();
  const { pageTitle, sectionTitle } = useOsChrome();
  const when = d.selectedAtIso ? formatWhen(d.selectedAtIso) : "Time not set";
  const att = useMeetingAttendance(d.panel);
  const [scanning, setScanning] = useState(true);
  // Same gate as the Add-to-Wallet buttons and the standalone scan station;
  // the /calendar/scan route re-checks both server-side. The checklist only
  // renders with a roster, since scanning into a meeting with no
  // MeetingAttendance rows only ever returns "not invited".
  const [editing, setEditing] = useState(false);
  const [projectOpen, setProjectOpen] = useState(false);
  const [notebookPickerOpen, setNotebookPickerOpen] = useState(false);
  const seriesNotebook = useSeriesNotebook();
  const notebook = seriesNotebook.shownNotebook(d.meetingId, d.notebook);
  const selfCheckInFetcher = useFetcher<{ ok?: boolean; error?: string }>();
  const ipadFetcher = useFetcher<{ ok?: boolean; error?: string }>();
  const dialog = useDialog();
  const toast = useToast();

  async function dontSuggestRecording() {
    const fd = new FormData();
    fd.set("intent", "recordPrompt");
    const res = await fetch(`/calendar/meeting/${d.meetingId}`, {
      method: "POST",
      credentials: "include",
      body: fd,
    }).catch(() => null);
    if (!res?.ok) toast.error("Couldn't turn off the record prompt for this meeting.");
  }

  const sentIpadIntent = pendingForm(ipadFetcher)?.get("intent");
  const ipadScan =
    d.ipadScan && sentIpadIntent
      ? sentIpadIntent === "stop-ipad-scan"
        ? { ...d.ipadScan, on: false }
        : { ...d.ipadScan, on: true, busyWith: null }
      : d.ipadScan;

  async function toggleIpadScan() {
    if (!ipadScan) return;
    const { on, busyWith } = ipadScan;
    let intent: "start-ipad-scan" | "takeover-ipad-scan" | "stop-ipad-scan" = "stop-ipad-scan";
    if (!on && busyWith) {
      // Pulls the iPads out from under another event's live check-in.
      const ok = await dialog.confirm({
        title: `Switch iPads from "${busyWith}"?`,
        description: `Check-in stops for "${busyWith}" and every door display starts scanning for this event instead.`,
        confirmLabel: "Switch",
        tone: "destructive",
      });
      if (!ok) return;
      intent = "takeover-ipad-scan";
    } else if (!on) {
      const ok = await dialog.confirm({
        title: "Track attendance from iPads?",
        description: "Every door display becomes a pass scanner for this event until you turn it off or the event ends.",
        confirmLabel: "Enable",
      });
      if (!ok) return;
      intent = "start-ipad-scan";
    }
    ipadFetcher.submit({ intent, occurrenceStart: d.occurrenceStart }, { method: "post" });
  }
  const showProject = d.projectId || d.canSetProject;
  const showScanner = d.walletConfigured && d.panel.canChangeNow;
  const canDecideRequests = (d.panel.isOrganizer || d.panel.isCoreOrAdmin) && d.panel.canChangeNow;
  const renderRequest = (q: PanelRequest) => (
    <PendingRequestRow
      meetingId={d.meetingId}
      request={q}
      started={Date.now() >= new Date(d.panel.startIso).getTime()}
    />
  );

  async function turnOffSelfCheckIn() {
    const checkedIn = d.panel.rows.filter((r) => r.status === "Here").length;
    const ok = await dialog.confirm({
      title: "Turn off self check-in?",
      description: turnOffSelfCheckInLine(checkedIn),
      confirmLabel: "Turn off",
    });
    if (ok) selfCheckInFetcher.submit({ intent: "disable-self-check-in" }, { method: "post" });
  }

  return (
    // Full-bleed and left-aligned: the app shell already supplies the page
    // gutters, so this surface only owns its vertical rhythm.
    <div className="flex w-full flex-col items-stretch gap-10 pb-10 text-left">
      {!d.cancelled && d.notePageId && d.recordingPolicy !== "Disabled" && (
        <RecordPromptBanner
          meetingId={d.meetingId}
          occurrenceStart={d.occurrenceStart}
          windowEndIso={d.windowEndIso}
          canEdit={d.canAddNote}
          recordPromptEnabled={d.recordPromptEnabled}
          hasActiveRecording={d.activeRecording !== null}
          canDontSuggest={d.canDontSuggestRecording}
          recordHref={`/documents/${d.notePageId}?record=1`}
          onDontSuggest={() => void dontSuggestRecording()}
        />
      )}
      <header className="flex flex-col gap-5">
        {d.cancelled && (
          <div className="flex flex-wrap items-center gap-2">
            <Pill>Cancelled</Pill>
          </div>
        )}
        {d.liveRecordingName && !d.cancelled && (
          <div className="flex flex-wrap items-center gap-2">
            <Pill dot="stopped">
              Recording · {d.liveRecordingName}
            </Pill>
          </div>
        )}
        <PageTitle>{d.meetingLabel}</PageTitle>
        {d.description && (
          <p className="max-w-3xl whitespace-pre-wrap text-base text-muted-foreground">{d.description}</p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          {d.meetingUrl && (
            <a href={d.meetingUrl} target="_blank" rel="noreferrer" className={buttonClasses("primary")}>
              <Video className="size-icon" /> Join Google Meet
            </a>
          )}
          {d.notePageId ? (
            <Link to={`/documents/${d.notePageId}`} className={actionBtnClass}>
              <FileText className="size-icon" /> Open meeting note
            </Link>
          ) : d.canOpenNote ? (
            <OpenMeetingNoteButton
              meetingId={d.meetingId}
              occurrenceStart={d.occurrenceStart}
              actionPath="/calendar"
              className={actionBtnClass}
            />
          ) : (
            d.canStartNote && (
              // A meeting created before notes existed (or with the note
              // toggle off) has no doc and, unless it synced to Google, never
              // appears on the calendar grid either, so this page is the only
              // place its organizer can start one. The action lives on
              // /calendar, which is also where the grid's popover posts it.
              <AddMeetingNoteButton
                meetingId={d.meetingId}
                meetingTitle={d.meetingLabel}
                occurrenceStart={d.occurrenceStart}
                isCoreMeeting={d.isCoreMeeting}
                actionPath="/calendar"
                className={actionBtnClass}
              />
            )
          )}
          {d.notePageId && d.doneRecordingId && (
            <Link to={`/documents/${d.notePageId}?transcript=${d.doneRecordingId}`} className={actionBtnClass}>
              <FileText className="size-icon" /> Transcript
            </Link>
          )}
          {d.whiteboardPageId ? (
            <Link to={`/whiteboard/${d.whiteboardPageId}`} className={actionBtnClass}>
              <Shapes className="size-icon" /> Open whiteboard
            </Link>
          ) : (
            d.canAddWhiteboard && (
              <AddMeetingWhiteboardButton
                meetingId={d.meetingId}
                isCoreMeeting={d.isCoreMeeting}
                hasType={d.hasType}
                actionPath="/calendar"
                className={actionBtnClass}
              />
            )
          )}
          {d.canSetProject && !d.projectId && (
            <button type="button" onClick={() => setProjectOpen(true)} className={actionBtnClass}>
              <Plus className="size-icon" /> Add a project
            </button>
          )}
          {d.canInvite &&
            (d.editLockedReason ? (
              <Tooltip content={d.editLockedReason}>
                <span className="inline-flex">
                  <button type="button" disabled className={actionBtnClass}>
                    <Pencil className="size-icon" /> Edit event
                  </button>
                </span>
              </Tooltip>
            ) : (
              <button type="button" onClick={() => setEditing(true)} className={actionBtnClass}>
                <Pencil className="size-icon" /> Edit event
              </button>
            ))}
        </div>
      </header>

      <div className="-mt-4 rounded-os-card bg-muted/40 grid gap-6 p-6 sm:grid-cols-2 lg:grid-cols-4">
        <Fact label="When" note={<GoogleUpdatedLine updated={d.googleSync?.updated ?? null} />}>
          {d.prevOccurrence && (
            <Link
              to={meetingOccurrenceHref(d.meetingId, d.prevOccurrence.start)}
              aria-label={`Previous: ${formatWhen(d.prevOccurrence.when)}`}
              title={`Previous: ${formatWhen(d.prevOccurrence.when)}`}
              className="text-muted-foreground hover:text-foreground"
            >
              <ChevronLeft className="size-icon" />
            </Link>
          )}
          <span>{when}</span>
          {d.nextOccurrence && (
            <Link
              to={meetingOccurrenceHref(d.meetingId, d.nextOccurrence.start)}
              aria-label={`Next: ${formatWhen(d.nextOccurrence.when)}`}
              title={`Next: ${formatWhen(d.nextOccurrence.when)}`}
              className="text-muted-foreground hover:text-foreground"
            >
              <ChevronRight className="size-icon" />
            </Link>
          )}
        </Fact>
        {d.organizerName && <Fact label="Organizer">{d.organizerName}</Fact>}
        {d.location && (
          <Fact label="Location">
            <MapPin className="size-icon shrink-0 text-muted-foreground" />
            <span className="truncate">{d.location}</span>
          </Fact>
        )}
        {showProject && d.projectId && (
          <Fact label="Project">
            <Link to={`/projects/${d.projectId}`} className="truncate font-medium hover:underline">
              {d.projectName ?? "Project"}
            </Link>
            {d.canSetProject && (
              <IconButton label="Change project" icon={Pencil} onClick={() => setProjectOpen(true)} />
            )}
          </Fact>
        )}
        {!d.notesStream && (notebook || d.canAddNote) && (
          <Fact label="Notebook">
            {notebook ? (
              <Link to={`/documents/${notebook.id}`} className="truncate font-medium hover:underline">
                {notebook.title}
              </Link>
            ) : (
              <span className="text-muted-foreground">None</span>
            )}
            {d.canAddNote && (
              <>
                <IconButton label="Change notebook" icon={Pencil} onClick={() => setNotebookPickerOpen(true)} />
                {notebook && (
                  <IconButton label="Unset notebook" icon={X} onClick={() => void seriesNotebook.unsetNotebook(d.meetingId)} />
                )}
              </>
            )}
          </Fact>
        )}
      </div>

      {d.googleSync && <GoogleSyncRows meetingId={d.meetingId} state={d.googleSync} />}

      {d.notesStream && (d.notesStream.rows.length > 0 || d.notesStream.notebook) && (
        <MeetingNotesCard
          stream={d.notesStream}
          meetingId={d.meetingId}
          meetingTitle={d.meetingLabel}
          canChange={d.canAddNote}
          onChange={() => setNotebookPickerOpen(true)}
          keepsNotes={d.canOpenNote}
          canStart={d.canStartNote}
          earlierHref={d.notesStream.showingEarlier ? null : d.earlierSearch}
        />
      )}

      {notebookPickerOpen && (
        <NotebookPicker
          open
          heading="This meeting's notebook"
          projectId={d.projectId}
          meetingId={d.meetingId}
          onClose={() => setNotebookPickerOpen(false)}
          onPick={(picked) => {
            setNotebookPickerOpen(false);
            void seriesNotebook.changeNotebook(d.meetingId, picked, { recurring: d.recurring });
          }}
        />
      )}
      {editing && <EditMeetingModal meetingId={d.meetingId} onClose={() => setEditing(false)} />}
      {projectOpen && (
        <MeetingProjectModal
          meetingId={d.meetingId}
          projectId={d.projectId}
          meetingType={d.meetingType}
          onClose={() => setProjectOpen(false)}
        />
      )}

      {!d.cancelled && (
      <section className="flex flex-col gap-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h2 className={cn(sectionTitle, "flex items-center gap-2.5 text-2xl")}>
            <Users className="size-icon-xl text-os-accent-ink" /> Attendance
          </h2>
          <div className="flex flex-wrap items-center gap-3">
            {ipadScan?.on && <Pill dot="done">Scanning on iPads</Pill>}
            {ipadScan && (ipadScan.on || !ipadScan.ended) && (
              <button
                type="button"
                onClick={toggleIpadScan}
                disabled={ipadFetcher.state === "submitting"}
                className={cn(actionBtnClass, "disabled:opacity-50")}
              >
                <Tablet className="size-icon" />
                {ipadScan.on
                  ? "Stop attendance tracking from iPad"
                  : ipadScan.busyWith
                    ? "Switch iPads to this event"
                    : "Enable attendance tracking from iPad"}
              </button>
            )}
            {d.canDisableSelfCheckIn && (
              <button
                type="button"
                onClick={() => void turnOffSelfCheckIn()}
                disabled={selfCheckInFetcher.state !== "idle"}
                className={cn(actionBtnClass, "disabled:opacity-50")}
              >
                <QrCode className="size-icon" />
                {selfCheckInFetcher.state !== "idle" ? "Turning off…" : "Turn off self check-in"}
              </button>
            )}
            {d.canEnableSelfCheckIn && (
              <selfCheckInFetcher.Form method="post">
                <input type="hidden" name="intent" value="enable-self-check-in" />
                <button
                  type="submit"
                  disabled={selfCheckInFetcher.state !== "idle"}
                  className={cn(actionBtnClass, "disabled:opacity-50")}
                >
                  <QrCode className="size-icon" />
                  {selfCheckInFetcher.state !== "idle" ? "Turning on…" : "Turn on self check-in"}
                </button>
              </selfCheckInFetcher.Form>
            )}
          </div>
        </div>
        {ipadScan?.busyWith && (
          <p className="text-sm text-muted-foreground">
            iPads are tracking{" "}
            {ipadScan.busyHref ? (
              <Link to={ipadScan.busyHref} className="underline">
                {ipadScan.busyWith}
              </Link>
            ) : (
              ipadScan.busyWith
            )}
            . Switching moves them to this event.
          </p>
        )}
        {selfCheckInFetcher.data?.error && (
          <p className="text-sm text-destructive">{selfCheckInFetcher.data.error}</p>
        )}
        {ipadFetcher.data?.error && <p className="text-sm text-destructive">{ipadFetcher.data.error}</p>}

        {d.selfCheckIn && (d.canManage || d.viewerInvited) && (
          <CheckInPanel
            // Prefixed, not the bare occurrence: this and the checklist below are
            // siblings, and two siblings sharing a key make React re-create this
            // one on every render and leak the node it replaces — the check-in
            // card and its QR pile up down the page as attendance comes in.
            key={`check-in-${d.occurrenceStart}`}
            meetingId={d.meetingId}
            meetingLabel={d.meetingLabel}
            viewerInvited={d.viewerInvited}
            initialPresent={d.viewerPresent}
            checkInUrl={d.checkInUrl}
            checkInQrSvg={d.checkInQrSvg}
            window={{ startIso: d.panel.startIso, endIso: d.panel.endIso }}
          />
        )}

        {d.canRequestExcuse && (
          <CantMakeItButton
            key={`excuse-${d.occurrenceStart}`}
            meetingId={d.meetingId}
            occurrenceStart={d.occurrenceStart}
            meetingTitle={d.meetingLabel}
            request={d.panel.ownRequest ?? null}
          />
        )}

        {d.panel.rows.length > 0 && (
          <div
            key={`roster-${d.occurrenceStart}`}
            className={cn("grid gap-8", showScanner && "lg:grid-cols-[minmax(0,1fr)_minmax(0,480px)]")}
          >
            {showScanner && (
              <div className="flex flex-col gap-3 lg:order-2">
                {scanning && (
                  <AttendeeScanner meetingId={d.meetingId} occurrenceStart={d.occurrenceStart} onMarked={att.markScanned} />
                )}
                <button type="button" onClick={() => setScanning((v) => !v)} className={cn(actionBtnClass, "self-start")}>
                  <ScanLine className="size-icon" />
                  {scanning ? "Stop scanning" : "Scan passes"}
                </button>
              </div>
            )}
            <AttendancePanel
              data={d.panel}
              att={att}
              renderRequest={canDecideRequests ? renderRequest : undefined}
              className="max-w-2xl lg:order-1"
            />
          </div>
        )}
        {att.modal}
      </section>
      )}

      {d.canManage && d.proposals.length > 0 && (
        <ProposedTimesCard meetingId={d.meetingId} proposals={d.proposals} />
      )}
    </div>
  );
}
