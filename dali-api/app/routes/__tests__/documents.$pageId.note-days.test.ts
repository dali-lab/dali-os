import { beforeEach, expect, it, vi } from "vitest";

const findMany = vi.hoisted(() => vi.fn());
vi.mock("~/lib/db.server", () => ({
  prisma: {
    page: { findUnique: vi.fn(async () => page), findMany },
    docTag: { findMany: vi.fn(async () => []) },
    pageLink: { findMany: vi.fn(async () => []) },
    meetingRecording: { findFirst: vi.fn(async () => null) },
  },
}));
vi.mock("~/lib/auth", () => ({
  requireAuth: async () => ({ ok: true, user: { sub: "u1", firstName: "Ada", lastName: "L", email: "ada@example.edu" } }),
  redirectPartnerToPortal: async () => null,
  isLabMemberSession: async () => true,
}));
const access = { canView: true, canEdit: true, canComment: true };
vi.mock("~/lib/pageAccess.server", () => ({
  PAGE_ACCESS_SELECT: { id: true },
  getPageAccess: async () => access,
  getPageAccessBulk: async (_u: string, rows: { id: string }[]) => new Map(rows.map((r) => [r.id, access])),
}));
vi.mock("~/calendar/lib/notebooks.server", () => ({ canManageNotebook: async () => true }));
vi.mock("~/calendar/lib/notebook-series.server", () => ({ nextNoteTargets: async () => [] }));
vi.mock("~/calendar/lib/meeting-recording.server", () => ({ ACTIVE_RECORDING_STATUSES: [], latestRecordingFor: async () => null }));
vi.mock("~/lib/user-pages.server", () => ({ isFavorited: async () => false, recordPageVisit: vi.fn() }));
vi.mock("~/lib/note-path.server", () => ({ notebookItemLocation: async () => ({}), pageItemLocation: async () => null }));
vi.mock("~/drive/lib/notebook-who.server", () => ({ whoCanOpen: async () => null }));
vi.mock("~/lib/page-share-access.server", () => ({ canManageSharing: async () => false }));
vi.mock("~/lib/collab-token.server", () => ({ getCollabToken: async () => null }));
vi.mock("~/lib/presence-user.server", () => ({ getPresenceUser: async () => null }));
vi.mock("~/lib/read-only-roles.server", () => ({ readOnlyRoles: async () => ({ isCore: false }) }));
vi.mock("~/lib/terms", async (orig) => ({
  ...(await orig<object>()),
  termWindows: async () => [{ code: "27W", startDate: new Date("2027-01-04T00:00:00Z"), endDate: new Date("2027-03-12T00:00:00Z") }],
}));

const notebook = { id: "nb1", kind: "Notebook", title: "Ada and Grace", archivedAt: null, workspaceType: "Lab", workspaceId: null, parentPageId: null, templatePage: null };
const page = {
  id: "n1", kind: "FreeForm", title: "Week of Jan 11, 2027", archivedAt: null, meetingNoteId: null, meetingOccurrenceStart: new Date("2027-01-11T00:00:00Z"),
  workspaceType: "Lab", workspaceId: null, parentPageId: "nb1", parent: notebook, templatePage: null, defaultMeetingNoteFor: [], tags: [], iconEmoji: null,
  coverImageUrl: null, isTemplate: false, typography: null, updatedAt: new Date("2027-01-11T15:00:00Z"), createdBy: null, lastEditedBy: null, seededFromPageId: null, seededTemplateHash: null,
};

import { loader } from "../documents.$pageId";

const tabFor = async (tab: { meetingNoteId: string | null; meetingOccurrenceStart: string }) => {
  findMany.mockResolvedValue([
    { id: "n1", title: "Note", meetingNote: null, meetingNoteId: tab.meetingNoteId, meetingOccurrenceStart: new Date(tab.meetingOccurrenceStart) },
  ]);
  const data = (await loader({ request: new Request("http://localhost/documents/n1"), params: { pageId: "n1" } } as never)) as { notebook: { tabs: { week: string; date: string }[] } };
  const { week, date } = data.notebook.tabs[0]!;
  return { week, date };
};
beforeEach(() => void findMany.mockReset());

it("puts a note dated by day alone under that day's week", async () => {
  expect(await tabFor({ meetingNoteId: null, meetingOccurrenceStart: "2027-01-11T00:00:00Z" })).toEqual({ week: "Week 2", date: "2027-01-11" });
});

it("reads a meeting that starts at midnight UTC as the evening it is", async () => {
  expect(await tabFor({ meetingNoteId: "m1", meetingOccurrenceStart: "2027-01-11T00:00:00Z" })).toEqual({ week: "Week 1", date: "2027-01-10" });
});

it("reads a day set by hand, stored as the start of that day here", async () => {
  expect(await tabFor({ meetingNoteId: null, meetingOccurrenceStart: "2027-01-11T05:00:00Z" })).toEqual({ week: "Week 2", date: "2027-01-11" });
});
