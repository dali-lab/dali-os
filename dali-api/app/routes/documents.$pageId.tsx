import { useEffect, useRef, useState } from "react";
import { Link, redirect, useLoaderData, useSearchParams } from "react-router";
import QRCode from "qrcode";
import { pageOpenHref } from "~/drive/lib/page-href";
import { Shapes, Trash2 } from "lucide-react";
import { Button, buttonClasses } from "~/components/ui/Button";
import { useToast } from "~/components/ui/toast";
import { useOsChrome } from "~/components/os-chrome";
import { PageBarMenuItems, usePageBarSlot } from "~/components/shell/page-bar-slot";
import type { Route } from "./+types/documents.$pageId";
import { prisma } from "~/lib/db.server";
import { ensureOccurrenceRoster, resolveMeetingOccurrence } from "~/calendar/lib/meeting-roster.server";
import { getAttendanceCaps } from "~/calendar/lib/attendance-access.server";
import { loadAttendancePanel } from "~/calendar/lib/attendance-panel.server";
import { noteMeetingInfo } from "~/calendar/lib/note-meeting-info.server";
import { ACTIVE_RECORDING_STATUSES, latestRecordingFor } from "~/calendar/lib/meeting-recording.server";
import { requireAuth, redirectPartnerToPortal, isLabMemberSession } from "~/lib/auth";
import { publicDocRedirectForPath } from "~/lib/public-doc.server";
import { getCollabToken } from "~/lib/collab-token.server";
import { getPresenceUser } from "~/lib/presence-user.server";
import { PAGE_ACCESS_SELECT, getPageAccess, getPageAccessBulk } from "~/lib/pageAccess.server";
import { canEditProject } from "~/lib/project-access.server";
import { readOnlyRoles } from "~/lib/read-only-roles.server";
import type { MeetingType } from "~/generated/prisma/client";
import { isFavorited, recordPageVisit } from "~/lib/user-pages.server";
import { canManageSharing } from "~/lib/page-share-access.server";
import { groupIdsForUser } from "~/lib/page-sharing.server";
import { notebookItemLocation, pageItemLocation } from "~/lib/note-path.server";
import { normalizePageTypography } from "~/drive/lib/page-typography";
import { driveFolderCrumbs } from "~/drive/lib/drive-crumbs.server";
import { workspaceDriveScope } from "~/drive/lib/drive-crumbs";
import type { ItemLocation } from "~/components/drive/location";
import { DocumentEditor } from "~/components/DocumentEditor";
import { CheckInPanel } from "~/components/CheckInPanel";
import { NoteAttendanceButton, NoteRecordButton } from "~/components/meeting/NoteMeetingStrip";
import { RecordingDock, dockHasContent } from "~/components/meeting-recorder/RecordingDock";
import { HereStrip } from "~/components/meeting/HereStrip";
import { CancelledMeetingBanner, type CancelledMeeting } from "~/components/meeting/CancelledMeetingBanner";
import { AttendanceDrawer } from "~/components/meeting/AttendanceDrawer";
import { AttendancePromptMount } from "~/components/meeting/attendance/AttendancePromptMount";
import { PendingRequestRow } from "~/components/meeting/attendance/PendingRequestRow";
import { useMeetingAttendance } from "~/components/meeting/attendance/useMeetingAttendance";
import { NO_PANEL, hereCount, presenceRows } from "~/components/meeting/attendance/panel-rows";
import type { AttendancePanelData } from "~/components/meeting/attendance/types";
import { RecordingPresencePill } from "~/components/RecordingPresencePill";
import { RecordPromptBanner } from "~/components/RecordPromptBanner";
import { TranscriptChipHoverLayer } from "~/components/meeting-recorder/TranscriptChipHoverLayer";
import { RecordingRail } from "~/components/meeting-recorder/RecordingRail";
import { ActionItemDraftScope } from "~/components/meeting-recorder/action-item-draft";
import { ActionItemChips } from "~/components/meeting-recorder/ActionItemChips";
import { EnhanceBar } from "~/components/meeting-recorder/EnhanceBar";
import { EnhanceBlockActions } from "~/components/meeting-recorder/EnhanceBlockActions";
import { RecordingMount } from "~/components/meeting-recorder/RecordingMount";
import { useRecordingEditor } from "~/components/meeting-recorder/use-recording-editor";
import { EnhanceReviewContext } from "~/components/doc";
import { pageDocName } from "~/collab/roomName";
import { canManageNotebook } from "~/calendar/lib/notebooks.server";
import { whoCanOpen } from "~/drive/lib/notebook-who.server";
import { nextNoteTargets } from "~/calendar/lib/notebook-series.server";
import { NotebookRail, NotebookRailToggle, NoteLocationLine, type NotebookView } from "~/components/notebooks/NotebookRail";
import { useNotebookRailState } from "~/components/notebooks/use-rail-collapsed";
import { itemTrail, noteTabLabel, openingTab, noteTrail, tabWeekLabels, withLeafEmoji } from "~/components/notebooks/note-trail";
import { termWindows } from "~/lib/terms";
import { APPLICATION_TZ, getZonedYMD, ymdDayStartUtc } from "~/lib/timezone";
import { EmptyNotebook } from "~/components/notebooks/EmptyNotebook";
import { redirectToLogin } from "~/lib/login-next";
import { walletTokensConfigured } from "~/wallet/lib/wallet-token.server";

export const meta: Route.MetaFunction = ({ data }) => {
  const t = (data as { title?: string } | undefined)?.title;
  return [{ title: t ? `${t} · DALI OS` : "Document · DALI OS" }];
};

export const handle = {
  hideBreadcrumbs: true,
  /** A note in a notebook names its place in the shell's trail: space, folders, notebook, tab. */
  breadcrumbTrail: (data: unknown) => {
    const d = data as
      | {
          notebook?: { id: string; title: string } | null;
          noteLocation?: { location: ItemLocation; tabLabel: string } | null;
          iconEmoji?: string | null;
        }
      | undefined;
    return d?.notebook && d.noteLocation
      ? withLeafEmoji(noteTrail(d.noteLocation.location, d.notebook, d.noteLocation.tabLabel), d.iconEmoji)
      : null;
  },
  shellTrail: (data: unknown) => {
    const d = data as { title?: string; docLocation?: ItemLocation | null; iconEmoji?: string | null } | undefined;
    return d?.docLocation ? withLeafEmoji(itemTrail(d.docLocation, d.title || "Untitled"), d.iconEmoji) : null;
  },
};

type NotebookPage = {
  id: string;
  title: string;
  workspaceType: string;
  workspaceId: string | null;
  parentPageId: string | null;
  templatePage?: { id: string } | null;
};

// A tab without a meeting can carry a bare date, stored as midnight UTC. A
// meeting's start can fall on midnight UTC too, and is a real time.
function noteDay(tab: { meetingNoteId: string | null; meetingOccurrenceStart: Date | null }): Date | null {
  const start = tab.meetingOccurrenceStart;
  const iso = start?.toISOString();
  if (!iso || tab.meetingNoteId !== null || !iso.endsWith("T00:00:00.000Z")) return start;
  return ymdDayStartUtc(iso.slice(0, 10), APPLICATION_TZ);
}

function notebookShell(
  nb: NotebookPage,
  gate: { canEdit: boolean; manager: boolean; nextNotes: NotebookView["nextNotes"] },
): NotebookView {
  return {
    id: nb.id,
    title: nb.title,
    canEdit: gate.canEdit,
    canManage: gate.manager,
    workspaceType: nb.workspaceType,
    workspaceId: nb.workspaceId,
    folderId: nb.parentPageId,
    templateId: nb.templatePage?.id ?? null,
    projectId: nb.workspaceType === "Project" ? nb.workspaceId : null,
    nextNotes: gate.canEdit ? gate.nextNotes : [],
    tabs: [],
  };
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  // Child loaders run alongside the shell's, and the deepest redirect wins, so
  // the public-doc fallback has to be mirrored here for the shell gate to hold.
  const publicDoc = () => publicDocRedirectForPath(new URL(request.url).pathname);
  if (!auth.ok) return (await publicDoc()) ?? redirectToLogin(request);
  if (!(await isLabMemberSession(auth, request))) return (await publicDoc()) ?? redirect("/portal");
  const partnerRedirect = await redirectPartnerToPortal(auth);
  if (partnerRedirect) return (await publicDoc()) ?? partnerRedirect;

  const page = await prisma.page.findUnique({
    where: { id: params.pageId },
    select: {
      ...PAGE_ACCESS_SELECT,
      title: true,
      kind: true,
      meetingNoteId: true,
      meetingOccurrenceStart: true,
      seededFromPageId: true,
      seededTemplateHash: true,
      templatePage: { select: { id: true, title: true } },
      parent: {
        select: {
          ...PAGE_ACCESS_SELECT,
          title: true,
          kind: true,
          templatePage: { select: { id: true, title: true } },
        },
      },
      iconEmoji: true,
      coverImageUrl: true,
      isTemplate: true,
      typography: true,
      updatedAt: true,
      defaultMeetingNoteFor: true,
      createdBy: { select: { firstName: true, lastName: true } },
      lastEditedBy: { select: { firstName: true, lastName: true } },
      tags: { select: { tag: { select: { id: true, label: true, slug: true, color: true } } } },
    },
  });
  // Mirrors the doc gate in authorizeCollabDoc: live page, any workspaceType.
  // Exception: meeting-note pages stay openable when archived — the SelfCheckIn
  // QR and the Attendance surface deep-link to /documents/:id, and archiving the
  // note from the Documents hub must not break check-in for invitees.
  if (!page) {
    throw new Response("Not found", { status: 404 });
  }
  if (page.archivedAt !== null && !page.meetingNoteId) {
    throw new Response("Not found", { status: 404 });
  }

  // Only a meeting note reaches this line archived (checked above). Its access
  // has to be resolved from the page's ordinary rules — the default deny would
  // 404 the meeting's "Open meeting note" link and the printed check-in QR the
  // moment someone trashes the note — and is then narrowed to read-only: a
  // trashed doc is readable, never writable, until it's restored.
  const trashed = page.archivedAt !== null;
  const access = await getPageAccess(auth.user.sub, page, request, { includeArchived: trashed });
  if (!access.canView) throw new Response("Not found", { status: 404 });
  const canEdit = access.canEdit && !trashed;
  const canComment = access.canComment && !trashed;
  // Restoring is the same gate the Trash panel applies (edit access), read
  // before the read-only narrowing above.
  const canRestore = trashed && access.canEdit;

  const editViaMeeting =
    canEdit &&
    !(await getPageAccess(auth.user.sub, page, request, { ignoreShares: true })).canEdit &&
    (await prisma.meetingShareGrant.findFirst({
      where: {
        pageId: { in: page.parent?.kind === "Notebook" ? [page.parent.id, page.id] : [page.id] },
        OR: [
          { principalType: "User", principalId: auth.user.sub },
          { principalType: "Group", principalId: { in: await groupIdsForUser(auth.user.sub, request) } },
        ],
      },
      select: { id: true },
    })) !== null;

  // Folder pages are Drive containers, not documents — the doc viewer would
  // render them with an editable body and a document breadcrumb. Send folders to
  // the Drive drilled into that folder, whatever the entry point (breadcrumb
  // link, bookmark, stale href). The Drive scope is the page's workspace; Lab
  // folders resolve to lab/core/hiring via the folder chain.
  if (page.kind === "Folder") {
    const scope =
      workspaceDriveScope(page.workspaceType) ??
      (await driveFolderCrumbs(page.id, auth.user.sub, request)).scope;
    return redirect(`/drive?scope=${scope}&folder=${page.id}`);
  }

  // Whiteboards are Excalidraw canvases, not text documents — send any stale
  // /documents/:id entry point (bookmark, recents, search hit) to the canvas.
  if (page.kind === "Whiteboard" || page.kind === "Slides") {
    return redirect(pageOpenHref(page.kind, page.id));
  }
  if (page.kind === "Form") {
    return redirect(`/forms/edit/${page.id}`);
  }

  if (page.kind === "Notebook") {
    const tabs = await prisma.page.findMany({
      where: { parentPageId: page.id, archivedAt: null },
      orderBy: { meetingOccurrenceStart: "desc" },
      select: { id: true, meetingOccurrenceStart: true },
    });
    const tab = openingTab(tabs);
    if (tab) return redirect(`/documents/${tab.id}${new URL(request.url).search}`);
    const [nextNotes, manager] = await Promise.all([
      nextNoteTargets(page.id),
      canManageNotebook(auth.user.sub, page, request),
    ]);
    return {
      title: page.title,
      emptyNotebook: notebookShell(page, { canEdit, manager: manager && !trashed, nextNotes }),
    };
  }

  // The other notes in this one's notebook, newest first, for the side tabs.
  let notebook: NotebookView | null = null;
  let noteLocation: { location: ItemLocation; tabLabel: string } | null = null;
  if (page.parent?.kind === "Notebook") {
    const [tabRows, notebookAccess, nextNotes, notebookManager, notebookPlace, terms, notebookWho] = await Promise.all([
      prisma.page.findMany({
        where: { parentPageId: page.parent.id, OR: [{ archivedAt: null }, { id: page.id }] },
        orderBy: { meetingOccurrenceStart: "desc" },
        select: {
          ...PAGE_ACCESS_SELECT,
          title: true,
          meetingNoteId: true,
          meetingOccurrenceStart: true,
          meetingNote: { select: { title: true } },
        },
      }),
      getPageAccess(auth.user.sub, page.parent, request),
      nextNoteTargets(page.parent.id),
      canManageNotebook(auth.user.sub, page.parent, request),
      notebookItemLocation(page.parent, auth.user.sub, request),
      termWindows(),
      whoCanOpen(page.parent),
    ]);
    noteLocation = {
      location: notebookPlace,
      tabLabel: noteTabLabel(page),
    };
    const tabAccess = await getPageAccessBulk(auth.user.sub, tabRows, request, {
      includeArchived: trashed,
    });
    const visible = tabRows.filter((t) => tabAccess.get(t.id)?.canView);
    // Naming the meeting only helps when the notebook holds more than one.
    const mixed = new Set(visible.map((t) => t.meetingNote?.title)).size > 1;
    const canEditNotebook = notebookAccess.canEdit && !trashed;
    const weeks = tabWeekLabels(
      visible.map(noteDay),
      terms,
      APPLICATION_TZ,
    );
    const meetingInfo = page.meetingNoteId
      ? await noteMeetingInfo({
          notebook: page.parent,
          meetingId: page.meetingNoteId,
          viewerId: auth.user.sub,
          request,
        })
      : null;
    notebook = {
      ...notebookShell(page.parent, { canEdit: canEditNotebook, manager: notebookManager && !trashed, nextNotes }),
      who: notebookWho,
      ...(meetingInfo ? { meetingInfo } : {}),
      tabs: visible.map((t, i) => {
        let date: string | null = null;
        const day = noteDay(t);
        if (day) {
          const ymd = getZonedYMD(day, APPLICATION_TZ);
          date = `${ymd.year}-${String(ymd.month).padStart(2, "0")}-${String(ymd.day).padStart(2, "0")}`;
        }
        return {
          id: t.id,
          label: noteTabLabel(t),
          meeting: mixed ? (t.meetingNote?.title ?? null) : null,
          isNote: t.meetingNoteId !== null,
          week: weeks[i] ?? null,
          date,
        };
      }),
    };
  }

  // After the gate, so a 404 never lands in someone's recents. Detached — a
  // failed bookkeeping write must not cost the reader their document.
  recordPageVisit(auth.user.sub, page.id, request);
  const fallbackName =
    [auth.user.firstName, auth.user.lastName].filter(Boolean).join(" ") || auth.user.email;

  // Everything below the gate is independent of everything else here, so it
  // goes to the database in one wave rather than seven.
  const [favorited, canManageAccess, allTags, meeting, collabToken, presenceUser, backlinkRows, latestRecordingRow, roles] =
    await Promise.all([
      isFavorited(auth.user.sub, page.id),
      // Every workspace type now carries a shareable audience (named shares +
      // General access), so the Share button shows wherever the viewer may manage
      // it — the creator/Core on a lab doc, project staff, the note owner, an
      // instructor, or anyone granted Full access.
      canManageSharing(
        {
          id: page.id,
          workspaceType: page.workspaceType,
          workspaceId: page.workspaceId,
          createdById: page.createdById,
        },
        auth.user.sub,
      ),
      prisma.docTag.findMany({
        where: { archivedAt: null },
        orderBy: { label: "asc" },
        select: { id: true, label: true, slug: true, color: true },
      }),
      page.meetingNoteId
        ? prisma.scheduledMeeting.findUnique({
            where: { id: page.meetingNoteId },
            select: {
              id: true,
              organizerId: true,
              participantUserIds: true,
              optionalUserIds: true,
              projectId: true,
              externalEventId: true,
              selectedAt: true,
              createdAt: true,
              recurrenceRule: true,
              title: true,
              location: true,
              rooms: { select: { name: true }, orderBy: { name: "asc" } },
              meetingType: true,
              meetingTypeLabel: true,
              attendanceMode: true,
              durationMinutes: true,
              status: true,
              exceptions: {
                where: {
                  cancelled: true,
                  ...(page.meetingOccurrenceStart ? { originalStart: page.meetingOccurrenceStart } : {}),
                },
                select: { id: true },
                take: 1,
              },
              recordPrompt: true,
              whiteboardPage: { select: { id: true } },
              project: { select: { recordingPolicy: true } },
            },
          })
        : Promise.resolve(null),
      getCollabToken(request),
      getPresenceUser(auth.user.sub, fallbackName),
      // Backlinks: pages that mention this page via a @pageMention inline node.
      prisma.pageLink.findMany({
        where: { toPageId: page.id, fromPage: { archivedAt: null } },
        select: {
          fromPage: { select: { id: true, title: true, iconEmoji: true } },
        },
      }),
      // The note's newest recording, whoever started it and whatever its
      // status: the recorder shows a live one in place of Record so nobody
      // starts a second one, and picks up a Done one for a viewer who never
      // watched it live (specs/meeting-transcription.md; fix for a finished
      // recording being invisible to anyone without the local backup).
      latestRecordingFor(pageDocName(page.id)),
      readOnlyRoles(auth.user.sub, request),
    ]);

  // The Direction I shell's page bar shows a plain document's place in the
  // Drive; notes already carry theirs in noteLocation.
  const docLocation = !noteLocation ? await pageItemLocation(page, auth.user.sub, request) : null;

  let attendance:
    | {
        meetingId: string;
        meetingTitle: string;
        startIso: string;
        location: string | null;
        roomNames: string[];
        /** The occurrence this note is for — its roster is that occurrence's. */
        occurrenceStart: string;
        meetingLabel: string;
        /** The meeting's linked whiteboard, when it has one (whiteboard flag). */
        whiteboardPageId: string | null;
        canMark: boolean;
        panel: AttendancePanelData;
        selfCheckIn: boolean;
        viewerInvited: boolean;
        viewerPresent: boolean;
        checkInUrl: string | null;
        checkInQrSvg: string | null;
        walletConfigured: boolean;
        // Meeting recording (specs/meeting-transcription.md).
        recordingPolicy: "Allowed" | "Disabled";
        recordPromptEnabled: boolean;
        canDontSuggestRecording: boolean;
        windowEndIso: string;
      }
    | null = null;
  let cancelledMeeting: CancelledMeeting | null = null;
  if (meeting && (meeting.status === "Cancelled" || meeting.exceptions.length > 0)) {
    const cancelEvent =
      meeting.status === "Cancelled"
        ? await prisma.event.findFirst({
            where: { type: "meeting.cancelled", entityId: meeting.id },
            orderBy: { occurredAt: "desc" },
            select: { occurredAt: true },
          })
        : null;
    cancelledMeeting = {
      meetingId: meeting.id,
      meetingTitle: meeting.title,
      occurrenceIso: (page.meetingOccurrenceStart ?? meeting.selectedAt ?? meeting.createdAt).toISOString(),
      cancelledOnIso: cancelEvent?.occurredAt.toISOString() ?? null,
    };
  }
  if (meeting && !cancelledMeeting) {
    const occurrenceStart = page.meetingOccurrenceStart ?? meeting.selectedAt ?? meeting.createdAt;
    await ensureOccurrenceRoster(meeting, occurrenceStart);
    const [occurrence, caps] = await Promise.all([
      resolveMeetingOccurrence(meeting, occurrenceStart),
      getAttendanceCaps(auth, meeting, { request }),
    ]);
    const panel = await loadAttendancePanel({ meeting, occurrence, viewerId: auth.user.sub, caps });
    const label =
      meeting.meetingType === "Other"
        ? meeting.meetingTypeLabel || "Other"
        : (meeting.meetingType ?? "Meeting");
    const canMark = caps.canMark;
    const viewerRow = panel.rows.find((a) => a.userId === auth.user.sub);
    const selfCheckIn = meeting.attendanceMode === "SelfCheckIn";

    // Only the organizer/Core need the QR/link to display at the event —
    // everyone else just sees the check-in button below if they scanned it.
    // A recurring meeting's code points at its check-in page instead of this
    // week's note, since the same printed code is used every week.
    let checkInUrl: string | null = null;
    let checkInQrSvg: string | null = null;
    if (selfCheckIn && canMark) {
      const origin = new URL(request.url).origin;
      checkInUrl = meeting.recurrenceRule
        ? `${origin}/calendar/check-in/${meeting.id}`
        : `${origin}/documents/${page.id}`;
      checkInQrSvg = await QRCode.toString(checkInUrl, { type: "svg", margin: 1, width: 180 });
    }

    attendance = {
      meetingId: meeting.id,
      meetingTitle: meeting.title,
      startIso: occurrenceStart.toISOString(),
      location: meeting.location,
      roomNames: meeting.rooms.map((r) => r.name),
      occurrenceStart: occurrenceStart.toISOString(),
      meetingLabel: label,
      whiteboardPageId: meeting.whiteboardPage?.id ?? null,
      canMark,
      panel,
      selfCheckIn,
      viewerInvited: viewerRow !== undefined,
      viewerPresent: viewerRow?.status === "Here",
      checkInUrl,
      checkInQrSvg,
      walletConfigured: walletTokensConfigured(),
      recordingPolicy: meeting.project?.recordingPolicy ?? "Allowed",
      recordPromptEnabled: meeting.recordPrompt,
      canDontSuggestRecording: auth.user.sub === meeting.organizerId || roles.isCore,
      windowEndIso: occurrence.end.toISOString(),
    };
  }

  const backlinks = backlinkRows.map((r) => ({
    id: r.fromPage.id,
    title: r.fromPage.title,
    iconEmoji: r.fromPage.iconEmoji,
  }));

  // Meeting-note-template binding action (specs/meeting-notes-model.md §1),
  // offered on the template page itself: the project's owner (Core or a
  // staffed member) for a project template, Core for a Lab template.
  let meetingNoteTemplateAction:
    | { scope: "project"; projectName: string; active: boolean }
    | { scope: "lab"; current: MeetingType | null }
    | null = null;
  if (page.kind === "FreeForm" && page.isTemplate && page.workspaceType === "Project" && page.workspaceId) {
    if (await canEditProject(auth.user.sub, page.workspaceId, request)) {
      const owningProject = await prisma.project.findUnique({
        where: { id: page.workspaceId },
        select: { name: true, meetingNoteTemplateId: true },
      });
      if (owningProject) {
        meetingNoteTemplateAction = {
          scope: "project",
          projectName: owningProject.name,
          active: owningProject.meetingNoteTemplateId === page.id,
        };
      }
    }
  } else if (page.kind === "FreeForm" && page.isTemplate && page.workspaceType === "Lab" && roles.isCore) {
    meetingNoteTemplateAction = { scope: "lab", current: page.defaultMeetingNoteFor };
  }

  const projectId = page.workspaceType === "Project" ? page.workspaceId : null;

  return {
    pageId: page.id,
    title: page.title,
    workspaceType: page.workspaceType,
    workspaceId: page.workspaceId,
    iconEmoji: page.iconEmoji,
    coverImageUrl: page.coverImageUrl,
    isTemplate: page.isTemplate,
    typography: normalizePageTypography(page.typography),
    updatedAt: page.updatedAt.toISOString(),
    tags: page.tags.map((t) => t.tag).sort((a, b) => a.label.localeCompare(b.label)),
    allTags,
    canEdit,
    canComment,
    canManageAccess,
    favorited,
    collabToken,
    userName: presenceUser?.name ?? fallbackName,
    currentUserId: auth.user.sub,
    photoUrl: presenceUser?.photoUrl ?? null,
    subtitle: presenceUser?.subtitle ?? null,
    attendance,
    cancelledMeeting,
    notebook,
    noteLocation,
    docLocation,
    editViaMeeting,
    notebookConversion:
      canEdit &&
      page.kind === "FreeForm" &&
      page.parent?.kind !== "Notebook" &&
      page.meetingNoteId === null &&
      (page.workspaceType === "Lab" || page.workspaceType === "Project")
        ? { parentPageId: page.parentPageId }
        : null,
    backlinks,
    trashed,
    canRestore,
    isCore: roles.isCore,
    meetingNoteTemplateAction,
    seededFromPageId: page.seededFromPageId,
    seededTemplateHash: page.seededTemplateHash,
    projectId,
    latestRecording: latestRecordingRow
      ? {
          id: latestRecordingRow.id,
          ownerName: latestRecordingRow.ownerName,
          ownerIsYou: latestRecordingRow.userId === auth.user.sub,
          status: latestRecordingRow.status,
          since: latestRecordingRow.createdAt.toISOString(),
        }
      : null,
    // RecordPromptBanner only cares whether a LIVE recording already exists
    // for this occurrence (a Done/Failed one shouldn't suppress "Record it?").
    hasActiveRecording:
      latestRecordingRow !== null &&
      (ACTIVE_RECORDING_STATUSES as readonly string[]).includes(latestRecordingRow.status),
  };
}

// A trashed meeting note still opens (read-only) so check-in and the meeting's
// attendance roster keep working, which leaves the body looking like an ordinary
// doc with no explanation. Say where it is, and offer the way back.
function TrashedNoteBanner({ pageId, canRestore }: { pageId: string; canRestore: boolean }) {
  const toast = useToast();
  const [restoring, setRestoring] = useState(false);

  async function restore() {
    setRestoring(true);
    try {
      const fd = new FormData();
      fd.set("intent", "restore");
      fd.set("type", "doc");
      fd.set("id", pageId);
      const res = await fetch("/api/drive/trash", {
        method: "POST",
        body: fd,
        credentials: "include",
      });
      if (!res.ok) {
        toast.error("Couldn't restore this note");
        setRestoring(false);
        return;
      }
      // A reload, not a revalidation: the collab socket has already connected
      // read-only, and only a fresh connection drops that.
      window.location.reload();
    } catch {
      toast.error("Couldn't restore this note");
      setRestoring(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-os-card border border-border bg-muted px-4 py-3">
      <p className="flex items-center gap-2 text-sm text-foreground">
        <Trash2 className="size-icon shrink-0 text-muted-foreground" aria-hidden />
        This note is in the trash, so it's read-only.
      </p>
      {canRestore && (
        <Button onClick={() => void restore()} pending={restoring}>
          Restore
        </Button>
      )}
    </div>
  );
}

function WhiteboardLink({ pageId }: { pageId: string }) {
  const { actionIcon } = useOsChrome();
  const to = `/whiteboard/${pageId}`;
  if (usePageBarSlot()) {
    return (
      <PageBarMenuItems items={[{ group: "overflow", key: "whiteboard", label: "Whiteboard", icon: Shapes, to }]} />
    );
  }
  return (
    <Link to={to} aria-label="Whiteboard" className={buttonClasses("primary", "md")}>
      <Shapes className={actionIcon} />
      <span className="hidden sm:inline">Whiteboard</span>
    </Link>
  );
}

/** The recording panel and the attendance panel share the rail, so when one
 *  opens the other closes. */
function CloseWhen({ when, close }: { when: boolean; close: () => void }) {
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    if (when) closeRef.current();
  }, [when]);
  return null;
}

export default function DocumentRoute() {
  const { emptyNotebook } = useLoaderData() as { emptyNotebook?: NotebookView };
  if (emptyNotebook) return <EmptyNotebook notebook={emptyNotebook} />;
  return <DocumentPage />;
}

function DocumentPage() {
  const {
    pageId,
    title,
    workspaceType,
    workspaceId,
    tags,
    allTags,
    canEdit,
    canComment,
    canManageAccess,
    favorited,
    collabToken,
    userName,
    currentUserId,
    photoUrl,
    subtitle,
    iconEmoji,
    coverImageUrl,
    isTemplate,
    typography,
    updatedAt,
    attendance,
    cancelledMeeting,
    notebook,
    noteLocation,
    editViaMeeting,
    notebookConversion,
    backlinks,
    trashed,
    canRestore,
    isCore,
    meetingNoteTemplateAction,
    seededFromPageId,
    seededTemplateHash,
    latestRecording,
    hasActiveRecording,
    projectId: meetingProjectId,
  } = useLoaderData() as Extract<Awaited<ReturnType<typeof loader>>, { pageId: string }>;

  // Arriving from a comment-mention notification (?comment=<id>): open the
  // comments panel and scroll to that comment once threads load.
  // Arriving from an @-mention notification (?mention=<userId>): scroll to and
  // flash the first mention chip for that user once the collab doc syncs.
  const [searchParams] = useSearchParams();
  const focusCommentId = searchParams.get("comment") ?? undefined;
  const focusMentionUserId = searchParams.get("mention") ?? undefined;
  const recordingAllowed = attendance?.recordingPolicy !== "Disabled";
  const hasTranscriptParam = Boolean(searchParams.get("transcript"));
  const [recordAutoOpen, setRecordAutoOpen] = useState(searchParams.get("record") === "1");
  const recordingMountEnabled = recordingAllowed && !cancelledMeeting && (canEdit || hasTranscriptParam);
  // DocumentEditor is the only component that measures the ≥ 1150px check;
  // the top-bar Record button needs it too, to answer a live recording with
  // a Popover instead of toggling the rail on a narrow canvas
  // (specs/archive/meeting-recording-rail.md "Wiring").
  const [containerWide, setContainerWide] = useState(false);
  const toast = useToast();

  // One live roster for every attendance surface on the page: the strip's
  // count, the here strip, and the side panel all mark through it.
  const att = useMeetingAttendance(attendance?.panel ?? NO_PANEL);
  const [rosterOpen, setRosterOpen] = useState(false);

  async function dontSuggestRecording() {
    if (!attendance) return;
    const fd = new FormData();
    fd.set("intent", "recordPrompt");
    const res = await fetch(`/calendar/meeting/${attendance.meetingId}`, {
      method: "POST",
      credentials: "include",
      body: fd,
    }).catch(() => null);
    if (!res?.ok) toast.error("Couldn't turn off the record prompt for this meeting.");
  }

  // The rail and the button above the title that opens it share one state.
  const notebookRail = useNotebookRailState();
  // The recording toolbar floats at the foot of the note until it is put away.
  const [dockHidden, setDockHidden] = useState(false);

  const { editorRef, onEditorReady, hookProps: recordingEditorProps } = useRecordingEditor({
    notePath: `/documents/${pageId}`,
  });

  return (
    <RecordingMount
      enabled={recordingMountEnabled}
      documentName={pageDocName(pageId)}
      scheduledMeetingId={attendance?.meetingId}
      occurrenceStart={attendance?.occurrenceStart}
      roster={attendance?.panel.rows.map((r) => ({ userId: r.userId, name: r.name, photoUrl: r.photoUrl }))}
      canEdit={canEdit}
      isCore={isCore}
      latestRecording={latestRecording}
      autoOpen={recordAutoOpen}
      collabToken={collabToken}
      seededFromPageId={seededFromPageId}
      seededTemplateHash={seededTemplateHash}
      projectId={meetingProjectId}
      {...recordingEditorProps}
    >
      {(rec) => {
        const recordingLive = rec ? rec.phase === "recording" || rec.phase === "starting" || rec.phase === "stopping" : false;

        // One side panel at a time, in the document's rail: attendance or the
        // recording. Opening one closes the other.
        const openRoster = () => {
          rec?.setOpen(false);
          setRosterOpen(true);
        };
        const toggleRoster = () => (rosterOpen ? setRosterOpen(false) : openRoster());
        const attendanceRail =
          attendance && rosterOpen
            ? {
                node: (
                  <AttendanceDrawer
                    data={attendance.panel}
                    att={att}
                    canScan={attendance.walletConfigured && attendance.canMark}
                    checkInQrSvg={attendance.checkInQrSvg}
                    renderRequest={
                      (attendance.panel.isOrganizer || attendance.panel.isCoreOrAdmin) && attendance.panel.canChangeNow
                        ? (q) => (
                            <PendingRequestRow
                              meetingId={attendance.meetingId}
                              request={q}
                              started={Date.now() >= new Date(attendance.panel.startIso).getTime()}
                            />
                          )
                        : undefined
                    }
                    onClose={() => setRosterOpen(false)}
                  />
                ),
                open: true,
                onClose: () => setRosterOpen(false),
                label: "Attendance",
              }
            : null;

        function onChipClick(recordingId: string, at: number): boolean {
          if (!rec || rec.recordingId !== recordingId) return false;
          rec.jumpToTranscript(at);
          return true;
        }

        const editor = (
          <DocumentEditor
            key={pageId}
            pageId={pageId}
            initialTitle={title}
            collabToken={collabToken}
            userName={userName}
            currentUserId={currentUserId}
            photoUrl={photoUrl}
            subtitle={subtitle}
            canEdit={canEdit}
            canComment={canComment}
            isCore={isCore}
            canManageAccess={canManageAccess}
            workspaceType={workspaceType}
            workspaceId={workspaceId}
            tags={tags}
            allTags={allTags}
            iconEmoji={iconEmoji}
            coverImageUrl={coverImageUrl}
            isTemplate={isTemplate}
            typography={typography}
            updatedAt={updatedAt}
            focusCommentId={focusCommentId}
            backlinks={backlinks}
            focusMentionUserId={focusMentionUserId}
            meetingNoteTemplateAction={meetingNoteTemplateAction}
            notebookConversion={notebookConversion}
            aiEnabled
            chrome="pageBar"
            onEditorReady={onEditorReady}
            onContainerWideChange={setContainerWide}
            belowTabs={rec ? <EnhanceBar rec={rec} /> : undefined}
            dock={
              attendance && !dockHidden && dockHasContent(rec) ? (
                <RecordingDock rec={rec} onDismiss={() => setDockHidden(true)} />
              ) : undefined
            }
            leadingTitle={
              notebook && notebook.tabs.length > 1 && notebookRail.collapsed ? (
                <NotebookRailToggle count={notebook.tabs.length} rail={notebookRail} />
              ) : undefined
            }
            belowTitle={
              cancelledMeeting ? (
                <CancelledMeetingBanner meeting={cancelledMeeting} />
              ) : attendance && att.rows.length > 0 ? (
                <HereStrip
                  rows={presenceRows(att.rows)}
                  count={hereCount(att.rows, attendance.panel.optionalUserIds)}
                  canMark={attendance.panel.canChangeNow}
                  pendingIds={att.pendingIds}
                  onToggle={att.setHere}
                  onOpenRoster={openRoster}
                />
              ) : undefined
            }
            rail={
              attendanceRail ??
              (rec
                ? {
                    node: <RecordingRail rec={rec} />,
                    open: rec.open && rec.phase !== "idle",
                    onClose: () => rec.setOpen(false),
                    live: recordingLive,
                  }
                : undefined)
            }
            topBarActions={
              <>
                {/* A meeting note's recording lives in its dock; the pill is for documents without one. */}
                {!attendance && <RecordingPresencePill documentName={pageDocName(pageId)} collabToken={collabToken} />}
                {attendance?.whiteboardPageId && (
                  <WhiteboardLink pageId={attendance.whiteboardPageId} />
                )}
                {attendance && (
                  <NoteAttendanceButton
                    count={hereCount(att.rows, attendance.panel.optionalUserIds)}
                    rosterOpen={rosterOpen}
                    onToggleRoster={toggleRoster}
                  />
                )}
                {attendance && <NoteRecordButton rec={rec} dockHidden={dockHidden} onShowDock={() => setDockHidden(false)} />}
              </>
            }
            flat={Boolean(attendance)}
          />
        );

        // Lets DocSideMenu offer Keep change/Revert change on a marked block
        // without the generic side menu knowing anything about Enhance
        // (specs/archive/meeting-recording-rail.md Step 2). Null when the recording
        // hook isn't mounted — the side menu then renders nothing extra.
        const enhanceReview = rec
          ? { keepBlock: rec.keepBlock, revertBlock: rec.revertBlock, priorBlocks: rec.enhanceNotes?.priorBlocks }
          : null;

        return (
          <ActionItemDraftScope rec={rec}>
          <EnhanceReviewContext.Provider value={enhanceReview}>
            <div className="flex flex-col gap-4">
              {rec && <EnhanceBlockActions rec={rec} getRoot={() => editorRef.current?.domElement ?? null} />}
              {rec && <ActionItemChips rec={rec} getRoot={() => editorRef.current?.domElement ?? null} />}
              {trashed && <TrashedNoteBanner pageId={pageId} canRestore={canRestore} />}
              {attendance && recordingAllowed && (
                <RecordPromptBanner
                  meetingId={attendance.meetingId}
                  occurrenceStart={attendance.occurrenceStart}
                  windowEndIso={attendance.windowEndIso}
                  canEdit={canEdit}
                  recordPromptEnabled={attendance.recordPromptEnabled}
                  hasActiveRecording={hasActiveRecording}
                  canDontSuggest={attendance.canDontSuggestRecording}
                  onRecord={() => setRecordAutoOpen(true)}
                  onDontSuggest={() => void dontSuggestRecording()}
                />
              )}
              {attendance?.selfCheckIn && (
                <CheckInPanel
                  key={`${attendance.meetingId}:${attendance.panel.startIso}`}
                  meetingId={attendance.meetingId}
                  meetingLabel={attendance.meetingLabel}
                  viewerInvited={attendance.viewerInvited}
                  initialPresent={attendance.viewerPresent}
                  checkInUrl={attendance.checkInUrl}
                  checkInQrSvg={attendance.checkInQrSvg}
                  window={{ startIso: attendance.panel.startIso, endIso: attendance.panel.endIso }}
                />
              )}
              <CloseWhen when={Boolean(rec?.open && rosterOpen)} close={() => setRosterOpen(false)} />
              {att.modal}
              {attendance && (
                <AttendancePromptMount
                  meetingId={attendance.meetingId}
                  occurrenceStart={attendance.occurrenceStart}
                  canMark={attendance.canMark}
                  selfCheckIn={attendance.selfCheckIn}
                />
              )}
              {notebook && (
                <NoteLocationLine
                  notebook={notebook}
                  editViaMeeting={editViaMeeting}
                  showControls={notebook.tabs.length <= 1}
                />
              )}
              {notebook && notebook.tabs.length > 1 ? (
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
                  <NotebookRail notebook={notebook} currentId={pageId} rail={notebookRail} />
                  <div className="min-w-0 flex-1">
                    <TranscriptChipHoverLayer onChipClick={onChipClick} railOpen={Boolean(rec?.open)}>
                      {editor}
                    </TranscriptChipHoverLayer>
                  </div>
                </div>
              ) : (
                <TranscriptChipHoverLayer onChipClick={onChipClick} railOpen={Boolean(rec?.open)}>
                  {editor}
                </TranscriptChipHoverLayer>
              )}
            </div>
          </EnhanceReviewContext.Provider>
          </ActionItemDraftScope>
        );
      }}
    </RecordingMount>
  );
}
