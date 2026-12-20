import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    page: { findUnique: vi.fn(), findMany: vi.fn() },
    docTag: { findMany: vi.fn() },
    pageLink: { findMany: vi.fn() },
    meetingShareGrant: { findFirst: vi.fn() },
    term: { findMany: vi.fn() },
    scheduledMeeting: { findUnique: vi.fn() },
    meetingAttendance: { findMany: vi.fn() },
    event: { findFirst: vi.fn() },
  },
}));
vi.mock("~/calendar/lib/note-meeting-info.server", () => ({ noteMeetingInfo: vi.fn(async () => null) }));
vi.mock("~/wallet/lib/wallet-token.server", () => ({ walletTokensConfigured: () => false }));
vi.mock("~/lib/auth", () => ({
  requireAuth: vi.fn(),
  redirectPartnerToPortal: vi.fn(),
  isLabMemberSession: vi.fn(async () => true),
}));
vi.mock("~/lib/public-doc.server", () => ({ publicDocRedirectForPath: vi.fn() }));
vi.mock("~/lib/pageAccess.server", () => ({
  PAGE_ACCESS_SELECT: { id: true },
  getPageAccess: vi.fn(),
  getPageAccessBulk: vi.fn(),
}));
vi.mock("~/lib/page-sharing.server", () => ({ groupIdsForUser: vi.fn() }));
vi.mock("~/lib/note-path.server", () => ({ notebookItemLocation: vi.fn(), pageItemLocation: vi.fn() }));
vi.mock("~/calendar/lib/notebooks.server", () => ({ canManageNotebook: vi.fn() }));
vi.mock("~/calendar/lib/notebook-series.server", () => ({ nextNoteTargets: vi.fn() }));
vi.mock("~/lib/user-pages.server", () => ({ isFavorited: vi.fn(), recordPageVisit: vi.fn() }));
vi.mock("~/lib/page-share-access.server", () => ({ canManageSharing: vi.fn() }));
vi.mock("~/lib/collab-token.server", () => ({ getCollabToken: vi.fn() }));
vi.mock("~/lib/presence-user.server", () => ({ getPresenceUser: vi.fn() }));
vi.mock("~/calendar/lib/meeting-recording.server", () => ({
  ACTIVE_RECORDING_STATUSES: [],
  latestRecordingFor: vi.fn(),
}));
vi.mock("~/lib/roles", () => ({ getUserRoles: vi.fn(), isProjectMember: vi.fn() }));
vi.mock("~/calendar/lib/meeting-roster.server", () => ({ ensureOccurrenceRoster: vi.fn(), resolveMeetingOccurrence: vi.fn() }));
vi.mock("~/calendar/lib/attendance-access.server", () => ({ getAttendanceCaps: vi.fn() }));
vi.mock("~/calendar/lib/attendance-panel.server", () => ({ loadAttendancePanel: vi.fn() }));
vi.mock("~/drive/lib/drive-crumbs.server", () => ({ driveFolderCrumbs: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { requireAuth, redirectPartnerToPortal, isLabMemberSession } from "~/lib/auth";
import { getPageAccess, getPageAccessBulk } from "~/lib/pageAccess.server";
import { groupIdsForUser } from "~/lib/page-sharing.server";
import { notebookItemLocation, pageItemLocation } from "~/lib/note-path.server";
import { canManageNotebook } from "~/calendar/lib/notebooks.server";
import { nextNoteTargets } from "~/calendar/lib/notebook-series.server";
import { getUserRoles } from "~/lib/roles";
import { ensureOccurrenceRoster, resolveMeetingOccurrence } from "~/calendar/lib/meeting-roster.server";
import { getAttendanceCaps } from "~/calendar/lib/attendance-access.server";
import { loadAttendancePanel } from "~/calendar/lib/attendance-panel.server";
import { latestRecordingFor } from "~/calendar/lib/meeting-recording.server";
import { loader } from "../documents.$pageId";

const db = prisma as any;
const LOCATION = {
  scopeId: "projects",
  scopeLabel: "Projects",
  folderId: "f1",
  folders: [
    { id: "p1", title: "Project Alpha" },
    { id: "f1", title: "Meetings" },
  ],
  path: "Projects ▸ Project Alpha ▸ Meetings",
};
const NEXT = [{ meetingId: "m1", meetingTitle: "Weekly sync", occurrenceStart: "2026-10-21T15:00:00.000Z" }];

const page = (over: Record<string, unknown> = {}) => ({
  id: "t1",
  kind: "FreeForm",
  archivedAt: null,
  title: "Agenda",
  workspaceType: "Project",
  workspaceId: "p1",
  parentPageId: "nb1",
  createdById: "someone",
  meetingNoteId: null,
  meetingOccurrenceStart: new Date("2026-10-14T15:00:00Z"),
  typography: null,
  updatedAt: new Date("2026-10-14T16:00:00Z"),
  tags: [],
  parent: {
    id: "nb1",
    kind: "Notebook",
    title: "Weekly sync",
    workspaceType: "Project",
    workspaceId: "p1",
    parentPageId: "f1",
    templatePage: null,
  },
  ...over,
});

const call = () =>
  loader({ request: new Request("http://localhost/documents/t1"), params: { pageId: "t1" } } as any) as Promise<any>;

const access = (canEdit: boolean) => ({ canView: true, canEdit, canComment: canEdit });

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1", firstName: "A", lastName: "B", email: "a@b.c" } } as any);
  vi.mocked(isLabMemberSession).mockResolvedValue(true);
  vi.mocked(redirectPartnerToPortal).mockResolvedValue(null as any);
  db.page.findUnique.mockResolvedValue(page());
  db.page.findMany.mockResolvedValue([]);
  db.docTag.findMany.mockResolvedValue([]);
  db.pageLink.findMany.mockResolvedValue([]);
  db.meetingShareGrant.findFirst.mockResolvedValue(null);
  db.term.findMany.mockResolvedValue([]);
  vi.mocked(getPageAccessBulk).mockResolvedValue(new Map());
  vi.mocked(groupIdsForUser).mockResolvedValue(["g1"]);
  vi.mocked(notebookItemLocation).mockResolvedValue(LOCATION as any);
  vi.mocked(canManageNotebook).mockResolvedValue(false);
  vi.mocked(nextNoteTargets).mockResolvedValue(NEXT);
  vi.mocked(getUserRoles).mockResolvedValue({ isCore: false } as any);
  vi.mocked(latestRecordingFor).mockResolvedValue(null as any);
});


const meeting = (over: Record<string, unknown> = {}) => ({
  id: "m1",
  organizerId: "u1",
  participantUserIds: [],
  selectedAt: new Date("2026-10-14T15:00:00Z"),
  createdAt: new Date("2026-10-01T15:00:00Z"),
  recurrenceRule: "FREQ=WEEKLY",
  title: "Weekly sync",
  location: null,
  rooms: [],
  meetingType: "Team",
  meetingTypeLabel: null,
  attendanceMode: "Roster",
  durationMinutes: 30,
  status: "Confirmed",
  exceptions: [],
  recordPrompt: true,
  whiteboardPage: null,
  project: null,
  ...over,
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireAuth).mockResolvedValue({ ok: true, user: { sub: "u1", firstName: "A", lastName: "B", email: "a@b.c" } } as any);
  vi.mocked(isLabMemberSession).mockResolvedValue(true);
  vi.mocked(redirectPartnerToPortal).mockResolvedValue(null as any);
  db.page.findUnique.mockResolvedValue(page({ meetingNoteId: "m1" }));
  db.page.findMany.mockResolvedValue([]);
  db.docTag.findMany.mockResolvedValue([]);
  db.pageLink.findMany.mockResolvedValue([]);
  db.meetingShareGrant.findFirst.mockResolvedValue(null);
  db.term.findMany.mockResolvedValue([]);
  db.meetingAttendance.findMany.mockResolvedValue([]);
  db.event.findFirst.mockResolvedValue(null);
  db.scheduledMeeting.findUnique.mockResolvedValue(meeting());
  vi.mocked(getPageAccessBulk).mockResolvedValue(new Map());
  vi.mocked(groupIdsForUser).mockResolvedValue(["g1"]);
  vi.mocked(notebookItemLocation).mockResolvedValue(LOCATION as any);
  vi.mocked(canManageNotebook).mockResolvedValue(false);
  vi.mocked(nextNoteTargets).mockResolvedValue(NEXT);
  vi.mocked(getUserRoles).mockResolvedValue({ isCore: false } as any);
  vi.mocked(latestRecordingFor).mockResolvedValue(null as any);
  vi.mocked(getPageAccess).mockResolvedValue({ canView: true, canEdit: true, canComment: true } as any);
  vi.mocked(resolveMeetingOccurrence).mockResolvedValue(OCCURRENCE);
  vi.mocked(getAttendanceCaps).mockResolvedValue({ canMark: false, canSeeTimes: false, isCoreOrAdmin: false, isOrganizer: false });
  vi.mocked(loadAttendancePanel).mockResolvedValue({ rows: [{ userId: "u1", status: "Here" }] } as any);
});

const OCCURRENCE = {
  originalStart: new Date("2026-10-14T15:00:00Z"),
  start: new Date("2026-10-14T15:00:00Z"),
  end: new Date("2026-10-14T16:00:00Z"),
};

describe("documents.$pageId loader for a cancelled meeting", () => {
  it("offers attendance and recording for a live meeting", async () => {
    const data = await call();
    expect(data.cancelledMeeting).toBeNull();
    expect(data.attendance).toMatchObject({ meetingId: "m1" });
    expect(ensureOccurrenceRoster).toHaveBeenCalled();
  });

  it("feeds the panel for this note's sitting and takes the marking gate from the attendance caps", async () => {
    const caps = { canMark: true, canSeeTimes: false, isCoreOrAdmin: false, isOrganizer: false };
    vi.mocked(getAttendanceCaps).mockResolvedValue(caps);
    const data = await call();
    expect(resolveMeetingOccurrence).toHaveBeenCalledWith(expect.objectContaining({ id: "m1" }), new Date("2026-10-14T15:00:00Z"));
    expect(loadAttendancePanel).toHaveBeenCalledWith({
      meeting: expect.objectContaining({ id: "m1" }),
      occurrence: OCCURRENCE,
      viewerId: "u1",
      caps,
    });
    expect(data.attendance).toMatchObject({
      canMark: true,
      panel: { rows: [{ userId: "u1", status: "Here" }] },
      viewerInvited: true,
      viewerPresent: true,
      windowEndIso: "2026-10-14T16:00:00.000Z",
    });
  });

  it("does not let a document editor mark when the attendance caps say no", async () => {
    const data = await call();
    expect(data.attendance).toMatchObject({ canMark: false });
  });

  it("replaces attendance with the cancelled banner when the whole meeting is cancelled", async () => {
    db.scheduledMeeting.findUnique.mockResolvedValue(meeting({ status: "Cancelled" }));
    db.event.findFirst.mockResolvedValue({ occurredAt: new Date("2026-10-12T09:00:00Z") });

    const data = await call();

    expect(data.attendance).toBeNull();
    expect(data.cancelledMeeting).toEqual({
      meetingId: "m1",
      meetingTitle: "Weekly sync",
      occurrenceIso: "2026-10-14T15:00:00.000Z",
      cancelledOnIso: "2026-10-12T09:00:00.000Z",
    });
    expect(ensureOccurrenceRoster).not.toHaveBeenCalled();
    expect(db.event.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { type: "meeting.cancelled", entityId: "m1" } }),
    );
  });

  it("does the same when only this note's occurrence is cancelled, without a cancel date", async () => {
    db.scheduledMeeting.findUnique.mockResolvedValue(meeting({ exceptions: [{ id: "ex1" }] }));

    const data = await call();

    expect(data.attendance).toBeNull();
    expect(data.cancelledMeeting).toMatchObject({ meetingId: "m1", cancelledOnIso: null });
    expect(db.event.findFirst).not.toHaveBeenCalled();
    expect(db.scheduledMeeting.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        select: expect.objectContaining({
          exceptions: expect.objectContaining({
            where: { cancelled: true, originalStart: new Date("2026-10-14T15:00:00Z") },
          }),
        }),
      }),
    );
  });
});
