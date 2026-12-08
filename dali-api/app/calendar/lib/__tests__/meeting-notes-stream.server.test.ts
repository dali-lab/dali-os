import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    page: { count: vi.fn(), findFirst: vi.fn() },
    scheduledMeeting: { findUnique: vi.fn() },
    collabDocumentVersion: { findMany: vi.fn() },
    pageShare: { findMany: vi.fn() },
    meetingShareGrant: { findMany: vi.fn() },
    project: { findUnique: vi.fn() },
    user: { findMany: vi.fn() },
  },
}));
vi.mock("~/lib/pageAccess.server", () => ({
  PAGE_ACCESS_SELECT: { id: true },
  getPageAccessBulk: vi.fn(),
}));
vi.mock("~/lib/note-path.server", () => ({
  formatFiledPath: (parts: string[]) => parts.join(" ▸ "),
  notebookLocationPartsBulk: vi.fn(),
}));
vi.mock("~/lib/groups.server", () => ({ resolveGroupMembers: vi.fn(async () => []) }));
vi.mock("~/lib/photo", () => ({ resolvePhotoUrl: vi.fn(async () => null) }));
vi.mock("~/calendar/lib/notebook-listing.server", () => ({ whoCanOpen: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { getPageAccessBulk } from "~/lib/pageAccess.server";
import { notebookLocationPartsBulk } from "~/lib/note-path.server";
import { whoCanOpen } from "~/calendar/lib/notebook-listing.server";
import { loadNotesStream, meetingNotesPlace } from "~/calendar/lib/meeting-notes-stream.server";

const db = prisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;

const notebook = { id: "nb1", title: "Onboarding check-in", kind: "Notebook", archivedAt: null, workspaceType: "Lab", workspaceId: null };
const NOW = new Date("2026-01-14T12:00:00Z");

function meeting(over: Record<string, unknown> = {}) {
  return {
    status: "Confirmed",
    selectedAt: new Date("2025-12-24T15:00:00Z"),
    createdAt: new Date("2025-12-01T00:00:00Z"),
    durationMinutes: 30,
    recurrenceRule: "FREQ=WEEKLY",
    organizerId: "u1",
    participantUserIds: ["u2", "u3"],
    scopeType: "UserList",
    scopeId: null,
    notebook,
    exceptions: [],
    notePages: [
      { id: "note1", meetingOccurrenceStart: new Date("2025-12-31T15:00:00Z"), parent: notebook },
    ],
    ...over,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  db.scheduledMeeting!.findUnique!.mockResolvedValue(meeting());
  vi.mocked(getPageAccessBulk).mockResolvedValue(new Map([["note1", { canView: true, canEdit: true, canComment: true }]]));
  vi.mocked(notebookLocationPartsBulk).mockResolvedValue(new Map([["nb1", ["General", "Meetings"]]]));
  vi.mocked(whoCanOpen).mockResolvedValue("invited");
  db.collabDocumentVersion!.findMany!.mockResolvedValue([{ name: "doc:note1:body", plainText: "\nOnboarding plan\nmore" }]);
  db.pageShare!.findMany!.mockResolvedValue([]);
  db.meetingShareGrant!.findMany!.mockResolvedValue([]);
  db.project!.findUnique!.mockResolvedValue({ name: "Atlas" });
  db.user!.findMany!.mockResolvedValue([
    { id: "u1", firstName: "Ada", lastName: "Lovelace", daliEmail: null, photoUrl: null },
    { id: "u2", firstName: "Grace", lastName: "Hopper", daliEmail: null, photoUrl: null },
  ]);
});

describe("loadNotesStream", () => {
  it("is null for a meeting that does not exist", async () => {
    db.scheduledMeeting!.findUnique!.mockResolvedValue(null);
    expect(await loadNotesStream({ meetingId: "m1", viewerId: "u1", now: NOW })).toBeNull();
  });

  it("previews a viewable note with its first line and leaves other rows bare", async () => {
    const stream = await loadNotesStream({ meetingId: "m1", viewerId: "u1", now: NOW });
    const withNote = stream!.rows.find((r) => r.noteId === "note1");
    expect(withNote?.preview).toBe("Onboarding plan");
    expect(stream!.rows.filter((r) => r.noteId === null).every((r) => r.preview === null)).toBe(true);
  });

  it("reads no preview for a note the viewer cannot open", async () => {
    vi.mocked(getPageAccessBulk).mockResolvedValue(new Map([["note1", { canView: false, canEdit: false, canComment: false }]]));
    const stream = await loadNotesStream({ meetingId: "m1", viewerId: "u9", now: NOW });
    expect(db.collabDocumentVersion!.findMany).not.toHaveBeenCalled();
    expect(stream!.rows.find((r) => r.noteId === "note1")?.preview).toBeNull();
  });

  it("checks access and previews only for the rows it shows", async () => {
    await loadNotesStream({ meetingId: "m1", viewerId: "u1", now: NOW });
    expect(vi.mocked(getPageAccessBulk).mock.calls[0]![1].map((p) => p.id)).toEqual(["note1"]);
  });

  it("describes a restricted notebook by the people who are invited, with faces", async () => {
    const stream = await loadNotesStream({ meetingId: "m1", viewerId: "u1", now: NOW });
    expect(stream!.audience).toMatchObject({
      sentence: "Only these 3 people can open them.",
      showFaces: true,
      total: 3,
    });
    expect(stream!.audience!.people.map((p) => p.name)).toEqual(["Ada Lovelace", "Grace Hopper"]);
    expect(stream!.notebook).toEqual({
      id: "nb1",
      title: "Onboarding check-in",
      path: "General › Meetings › Onboarding check-in",
    });
  });

  it("counts people named on the notebook's own shares", async () => {
    db.pageShare!.findMany!.mockResolvedValue([{ principalId: "u9" }, { principalId: "u2" }]);
    const stream = await loadNotesStream({ meetingId: "m1", viewerId: "u1", now: NOW });
    expect(stream!.audience!.sentence).toBe("Only these 4 people can open them.");
  });

  it("says the lab can open lab-wide notes and shows no faces", async () => {
    vi.mocked(whoCanOpen).mockResolvedValue("lab");
    const stream = await loadNotesStream({ meetingId: "m1", viewerId: "u1", now: NOW });
    expect(stream!.audience).toMatchObject({ sentence: "Everyone in the lab can open them.", showFaces: false, people: [] });
  });

  it("names the project team and counts guests let in by this meeting", async () => {
    vi.mocked(whoCanOpen).mockResolvedValue("project");
    const projectBook = { ...notebook, workspaceType: "Project", workspaceId: "p1" };
    db.scheduledMeeting!.findUnique!.mockResolvedValue(meeting({ notebook: projectBook }));
    db.meetingShareGrant!.findMany!.mockResolvedValue([{ principalId: "u2" }, { principalId: "u3" }]);
    const stream = await loadNotesStream({ meetingId: "m1", viewerId: "u1", now: NOW });
    expect(stream!.audience!.sentence).toBe("The Atlas team and 2 guests can open them.");
    expect(db.project!.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "p1" } }));
  });

  it("falls back to the notebook that holds the notes when the series has none", async () => {
    db.scheduledMeeting!.findUnique!.mockResolvedValue(meeting({ notebook: null }));
    const stream = await loadNotesStream({ meetingId: "m1", viewerId: "u1", now: NOW });
    expect(stream!.notebook?.id).toBe("nb1");
  });

  it("shows rows without an audience when no notebook can be found", async () => {
    db.scheduledMeeting!.findUnique!.mockResolvedValue(meeting({ notebook: null, notePages: [] }));
    const stream = await loadNotesStream({ meetingId: "m1", viewerId: "u1", now: NOW });
    expect(stream).toMatchObject({ notebook: null, audience: null });
    expect(stream!.rows.length).toBeGreaterThan(0);
  });

  it("shows more past weeks when asked", async () => {
    db.scheduledMeeting!.findUnique!.mockResolvedValue(
      meeting({ selectedAt: new Date("2024-01-03T15:00:00Z"), notePages: [] }),
    );
    const short = await loadNotesStream({ meetingId: "m1", viewerId: "u1", now: NOW });
    const long = await loadNotesStream({ meetingId: "m1", viewerId: "u1", now: NOW, earlier: true });
    expect(short!.rows).toHaveLength(9);
    expect(short!.earlierCount).toBeGreaterThan(0);
    expect(long!.rows.length).toBeGreaterThan(short!.rows.length);
    expect(long!.showingEarlier).toBe(true);
  });
});

describe("meetingNotesPlace", () => {
  beforeEach(() => {
    db.page!.count!.mockResolvedValue(6);
    db.page!.findFirst!.mockResolvedValue({ parent: notebook });
  });

  it("is null while the meeting has no live notes", async () => {
    db.page!.count!.mockResolvedValue(0);
    expect(await meetingNotesPlace("m1", "u1")).toBeNull();
  });

  it("counts live pages and gives the folder path and the notebook path", async () => {
    expect(await meetingNotesPlace("m1", "u1")).toEqual({
      count: 6,
      notebookId: "nb1",
      notebookTitle: "Onboarding check-in",
      folderPath: "General › Meetings",
      path: "General › Meetings › Onboarding check-in",
    });
    expect(db.page!.count).toHaveBeenCalledWith({ where: { meetingNoteId: "m1", archivedAt: null } });
  });

  it("uses the notebook holding the latest note when the series notebook is in Trash", async () => {
    db.scheduledMeeting!.findUnique!.mockResolvedValue({
      notebook: { ...notebook, id: "trashed", archivedAt: new Date() },
    });
    expect((await meetingNotesPlace("m1", "u1"))?.notebookId).toBe("nb1");
  });
});
