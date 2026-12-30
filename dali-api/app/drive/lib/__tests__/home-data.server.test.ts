import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    scheduledMeeting: { findMany: vi.fn() },
    page: { findMany: vi.fn() },
    userFavorite: { findMany: vi.fn() },
    projectFile: { findMany: vi.fn() },
    project: { findMany: vi.fn() },
    educationOffering: { findMany: vi.fn() },
    user: { findMany: vi.fn() },
    formSubmission: { groupBy: vi.fn() },
  },
}));
vi.mock("~/lib/pageAccess.server", () => ({ PAGE_ACCESS_SELECT: { id: true }, getPageAccessBulk: vi.fn() }));
vi.mock("~/lib/fileAccess.server", () => ({ filterViewableFiles: vi.fn() }));
vi.mock("~/drive/lib/home-places.server", () => ({ withPlaces: vi.fn() }));
vi.mock("~/calendar/lib/upcoming-meetings-list.server", () => ({ listUpcomingMeetings: vi.fn() }));
vi.mock("~/lib/doc-search.server", () => ({ searchPageContent: vi.fn() }));
vi.mock("~/drive/lib/card-preview.server", () => ({ loadCardPreview: vi.fn(), loadFilePreview: vi.fn() }));
vi.mock("~/drive/lib/drive.server", () => ({ DRIVE_PAGE_KINDS: ["Folder", "FreeForm", "Whiteboard", "Slides", "Form"] }));
vi.mock("~/drive/lib/drive-search.server", () => ({ searchDriveTitles: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { getPageAccessBulk } from "~/lib/pageAccess.server";
import { filterViewableFiles } from "~/lib/fileAccess.server";
import { listUpcomingMeetings } from "~/calendar/lib/upcoming-meetings-list.server";
import { searchPageContent } from "~/lib/doc-search.server";
import { loadCardPreview, loadFilePreview } from "~/drive/lib/card-preview.server";
import { searchDriveTitles } from "~/drive/lib/drive-search.server";
import { NO_HOME_FILTERS } from "../space-ui";
import { withPlaces } from "~/drive/lib/home-places.server";
import { loadHome, searchHome } from "../home-data.server";

const db = prisma as any;
const request = new Request("http://x.test/drive");
const NOW = new Date("2026-12-07T12:00:00Z");
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000);

const page = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  title: `Title ${id}`,
  kind: "FreeForm",
  updatedAt: hoursAgo(1),
  workspaceType: "Project",
  workspaceId: "p1",
  ...over,
});
const meeting = (id: string, sid: string, over: Record<string, unknown> = {}) => ({
  id,
  title: `Meeting ${id}`,
  startsAt: "2026-12-07T19:00:00.000Z",
  occurrenceStart: "2026-12-07T19:00:00.000Z",
  source: "dali",
  scheduledMeetingId: sid,
  ...over,
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(listUpcomingMeetings).mockResolvedValue([]);
  vi.mocked(getPageAccessBulk).mockImplementation(async (_u, pages) => new Map((pages as { id: string }[]).map((p) => [p.id, { canView: true } as never])));
  vi.mocked(filterViewableFiles).mockImplementation(async (_u, files) => files);
  db.scheduledMeeting.findMany.mockResolvedValue([]);
  db.page.findMany.mockResolvedValue([]);
  db.userFavorite.findMany.mockResolvedValue([]);
  db.projectFile.findMany.mockResolvedValue([]);
  db.project.findMany.mockResolvedValue([{ id: "p1", name: "Bike Share" }]);
  db.educationOffering.findMany.mockResolvedValue([]);
  db.user.findMany.mockResolvedValue([]);
  vi.mocked(loadCardPreview).mockResolvedValue(null);
  vi.mocked(loadFilePreview).mockResolvedValue(null);
  vi.mocked(withPlaces).mockImplementation(async (_u, items) => items);
});

describe("Home: next meetings", () => {
  const withMeetings = () => {
    vi.mocked(listUpcomingMeetings).mockResolvedValue([meeting("m1", "s1"), meeting("m2", "s2"), meeting("m3", "s3")] as never);
    db.scheduledMeeting.findMany.mockResolvedValue([
      {
        id: "s1",
        notebookId: "nb",
        project: { id: "p1", name: "Bike Share", iconEmoji: null },
        whiteboardPage: { id: "wb" },
        notePages: [
          { id: "old-note", meetingOccurrenceStart: new Date("2026-11-30T19:00:00Z") },
          { id: "note", meetingOccurrenceStart: new Date("2026-12-07T19:00:00.000Z") },
        ],
        shareGrants: [{ pageId: "agenda" }],
      },
      { id: "s2", notebookId: null, project: null, whiteboardPage: null, notePages: [], shareGrants: [] },
    ]);
    db.page.findMany.mockResolvedValue([page("note"), page("nb"), page("wb"), page("agenda")]);
  };

  it("shows the next two meetings, this occurrence's notes first, then at most two docs", async () => {
    withMeetings();
    const { meetings } = await loadHome("u1", request, NOW);
    expect(meetings.map((m) => m.id)).toEqual(["m1", "m2"]);
    expect(meetings[0].docs.map((d) => d.id)).toEqual(["note", "nb"]);
    expect(meetings[0].space).toEqual({ id: "p1", name: "Bike Share", iconEmoji: null });
    expect(meetings[1]).toMatchObject({ docs: [], space: null });
  });

  it("leaves out docs the viewer cannot open", async () => {
    withMeetings();
    vi.mocked(getPageAccessBulk).mockImplementation(
      async (_u, pages) => new Map((pages as { id: string }[]).map((p) => [p.id, { canView: p.id !== "note" } as never])),
    );
    const { meetings } = await loadHome("u1", request, NOW);
    expect(meetings[0].docs.map((d) => d.id)).toEqual(["nb", "wb"]);
  });

  it("looks only at the viewer's own upcoming meetings, and not interviews", async () => {
    vi.mocked(listUpcomingMeetings).mockResolvedValue([meeting("i1", "x", { source: "interview", scheduledMeetingId: null })] as never);
    const { meetings } = await loadHome("u1", request, NOW);
    expect(meetings).toEqual([]);
    expect(vi.mocked(listUpcomingMeetings).mock.calls[0][0]).toBe("u1");
    expect(db.scheduledMeeting.findMany).not.toHaveBeenCalled();
  });

  it("has no meetings section data when there are none", async () => {
    expect((await loadHome("u1", request, NOW)).meetings).toEqual([]);
  });
});

describe("Home: recent", () => {
  const edited = (...pages: ReturnType<typeof page>[]) =>
    db.page.findMany.mockImplementation(async ({ where }: any) => (where.lastEditedById ? pages : []));

  it("puts each page's own content on its card, and leaves the drawing where there is none", async () => {
    edited(page("doc"), page("blank"));
    const preview = { type: "text" as const, lines: [{ kind: "text" as const, text: "Ship it" }] };
    vi.mocked(loadCardPreview).mockImplementation(async (_u, p) => (p.id === "doc" ? preview : null));
    const { recents } = await loadHome("u1", request, NOW);
    expect(Object.fromEntries(recents.map((r) => [r.id, r.preview]))).toEqual({ doc: preview, blank: undefined });
  });

  it("shows a file's own content only when the viewer can open it", async () => {
    const file = (id: string) => ({ id, title: `${id}.csv`, updatedAt: hoursAgo(1), projectId: null, workspaceType: "Lab", workspaceId: null, currentVersion: { s3Key: `uploads/${id}`, fileName: `${id}.csv`, contentType: "text/csv" } });
    db.projectFile.findMany.mockResolvedValue([file("open"), file("locked")]);
    vi.mocked(filterViewableFiles).mockImplementation(async (_u, files) => files.filter((f) => (f as unknown as { id: string }).id !== "locked"));
    const preview = { type: "table" as const, rows: [["Name"]] };
    vi.mocked(loadFilePreview).mockResolvedValue(preview);
    const { recents } = await loadHome("u1", request, NOW);
    expect(recents).toMatchObject([{ id: "open", preview }]);
    expect(vi.mocked(loadFilePreview).mock.calls.map(([f]) => f.id)).toEqual(["open"]);
    expect(JSON.stringify(recents)).not.toContain("uploads/");
  });

  it("asks only about pages the viewer can open, and says which they can edit", async () => {
    edited(page("mine"), page("shared"), page("locked"));
    vi.mocked(getPageAccessBulk).mockImplementation(
      async (_u, pages) => new Map((pages as { id: string }[]).map((p) => [p.id, { canView: p.id !== "locked", canEdit: p.id === "mine" } as never])),
    );
    await loadHome("u1", request, NOW);
    const asked = vi.mocked(loadCardPreview).mock.calls.map(([, p]) => [p.id, p.canEdit]);
    expect(Object.fromEntries(asked)).toEqual({ mine: true, shared: false });
  });

  it("reads content for the eight cards shown and no more", async () => {
    edited(...["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"].map((id, i) => page(id, { updatedAt: hoursAgo(i + 1) })));
    await loadHome("u1", request, NOW);
    expect(vi.mocked(loadCardPreview).mock.calls.map(([, p]) => p.id)).toEqual(["a", "b", "c", "d", "e", "f", "g", "h"]);
  });

  it("merges pages the viewer opened and edited, newest first, once each", async () => {
    db.userFavorite.findMany.mockImplementation(async ({ where }: any) =>
      where.visitedAt
        ? [
            { visitedAt: hoursAgo(1), page: page("a", { updatedAt: hoursAgo(50) }) },
            { visitedAt: hoursAgo(10), page: page("b", { updatedAt: hoursAgo(50) }) },
            { visitedAt: hoursAgo(3), page: page("folder", { kind: "Folder", updatedAt: hoursAgo(50) }) },
          ]
        : [],
    );
    db.page.findMany.mockImplementation(async ({ where }: any) =>
      where.lastEditedById
        ? [page("a", { updatedAt: hoursAgo(20) }), page("c", { updatedAt: hoursAgo(2) }), page("d", { updatedAt: hoursAgo(30) }), page("e", { updatedAt: hoursAgo(40) })]
        : [],
    );
    const { recents } = await loadHome("u1", request, NOW);
    expect(recents.map((r) => r.id)).toEqual(["a", "c", "b", "d", "e"]);
    expect(recents[0]).toMatchObject({ spaceLabel: "Bike Share", kind: "doc", href: "/documents/a" });
    expect(db.page.findMany.mock.calls.find((c: any) => c[0].where.lastEditedById)[0].where.lastEditedById).toBe("u1");
  });

  it("says whether each page was last edited or only opened, and that files were added", async () => {
    db.userFavorite.findMany.mockImplementation(async ({ where }: any) =>
      where.visitedAt
        ? [
            { visitedAt: hoursAgo(1), page: page("opened", { updatedAt: hoursAgo(50) }) },
            { visitedAt: hoursAgo(9), page: page("edited", { updatedAt: hoursAgo(50) }) },
          ]
        : [],
    );
    db.page.findMany.mockImplementation(async ({ where }: any) => (where.lastEditedById ? [page("edited", { updatedAt: hoursAgo(2) })] : []));
    db.projectFile.findMany.mockResolvedValue([
      { id: "f1", title: "photo.png", updatedAt: hoursAgo(3), projectId: "p1", workspaceType: null, workspaceId: null, folderPageId: null, currentVersion: { fileName: "photo.png", contentType: "image/png" } },
    ]);
    const { recents } = await loadHome("u1", request, NOW);
    expect(recents.map((r) => [r.id, r.activity])).toEqual([["opened", "opened"], ["edited", "edited"], ["f1", "added"]]);
    expect(db.formSubmission.groupBy).not.toHaveBeenCalled();
  });

  it("marks meeting notebooks so the card draws their tabs", async () => {
    db.page.findMany.mockImplementation(async ({ where }: any) =>
      where.lastEditedById ? [page("nb", { kind: "Notebook", updatedAt: hoursAgo(1) }), page("doc", { updatedAt: hoursAgo(2) })] : [],
    );
    const { recents } = await loadHome("u1", request, NOW);
    expect(recents.map((r) => [r.id, r.kind, r.notebook])).toEqual([["nb", "doc", true], ["doc", "doc", undefined]]);
  });

  it("counts responses on recent forms, zero when none", async () => {
    db.page.findMany.mockImplementation(async ({ where }: any) =>
      where.lastEditedById
        ? [page("form1", { kind: "Form", updatedAt: hoursAgo(1) }), page("form2", { kind: "Form", updatedAt: hoursAgo(2) }), page("doc1", { updatedAt: hoursAgo(3) })]
        : [],
    );
    db.formSubmission.groupBy.mockResolvedValue([{ formId: "form1", _count: { _all: 12 } }]);
    const { recents } = await loadHome("u1", request, NOW);
    expect(recents.map((r) => [r.id, r.responses])).toEqual([["form1", 12], ["form2", 0], ["doc1", undefined]]);
    expect(db.formSubmission.groupBy.mock.calls[0][0].where).toEqual({ formId: { in: ["form1", "form2"] } });
  });

  it("includes files the viewer uploaded, with their type for the thumbnail", async () => {
    db.projectFile.findMany.mockResolvedValue([
      { id: "f1", title: "photo.png", updatedAt: hoursAgo(1), projectId: "p1", workspaceType: null, workspaceId: null, folderPageId: null, currentVersion: { fileName: "photo.png", contentType: "image/png" } },
    ]);
    const { recents } = await loadHome("u1", request, NOW);
    expect(recents[0]).toMatchObject({ id: "f1", kind: "file", contentType: "image/png", href: "/documents/file/f1", spaceLabel: "Bike Share" });
    expect(db.projectFile.findMany.mock.calls[0][0].where.currentVersion).toEqual({ is: { uploadedById: "u1" } });
  });

  it("drops pages the viewer can no longer open", async () => {
    db.userFavorite.findMany.mockImplementation(async ({ where }: any) => (where.visitedAt ? [{ visitedAt: hoursAgo(1), page: page("gone") }] : []));
    vi.mocked(getPageAccessBulk).mockResolvedValue(new Map([["gone", { canView: false } as never]]));
    expect((await loadHome("u1", request, NOW)).recents).toEqual([]);
  });

  it("names My Drive, Lab and Core for pages outside projects", async () => {
    db.userFavorite.findMany.mockImplementation(async ({ where }: any) =>
      where.visitedAt
        ? [
            { visitedAt: hoursAgo(1), page: page("m", { workspaceType: "Member", workspaceId: "u1" }) },
            { visitedAt: hoursAgo(2), page: page("l", { workspaceType: "Lab", workspaceId: null }) },
            { visitedAt: hoursAgo(3), page: page("c", { workspaceType: "Core", workspaceId: null }) },
          ]
        : [],
    );
    const { recents } = await loadHome("u1", request, NOW);
    expect(recents.map((r) => r.spaceLabel)).toEqual(["My Drive", "Lab", "Core"]);
  });
});

describe("Home: starred", () => {
  it("lists the viewer's own stars with their space, in their order", async () => {
    db.userFavorite.findMany.mockImplementation(async ({ where }: any) =>
      where.favoritedAt ? [{ page: page("s1") }, { page: page("s2", { kind: "Form" }) }] : [],
    );
    const { starred } = await loadHome("u1", request, NOW);
    expect(starred.map((s) => [s.id, s.href, s.spaceLabel])).toEqual([
      ["s1", "/documents/s1", "Bike Share"],
      ["s2", "/forms/edit/s2", "Bike Share"],
    ]);
    const call = db.userFavorite.findMany.mock.calls.find((c: any) => c[0].where.favoritedAt);
    expect(call[0].where.userId).toBe("u1");
  });

  it("is empty when nothing is starred", async () => {
    expect((await loadHome("u1", request, NOW)).starred).toEqual([]);
  });
});

describe("Home is personal", () => {
  it("scopes every read to the viewer and returns no counts or lab summaries", async () => {
    const out = await loadHome("u1", request, NOW);
    expect(Object.keys(out).sort()).toEqual(["meetings", "recents", "starred"]);
    for (const call of db.userFavorite.findMany.mock.calls) expect(call[0].where.userId).toBe("u1");
  });
});

describe("searchHome", () => {
  const found = () => {
    vi.mocked(searchPageContent).mockResolvedValue([{ pageId: "a", snippet: "…hello…" }] as never);
    vi.mocked(searchDriveTitles).mockResolvedValue([{ id: "b", scopeId: "lab" }, { id: "f1", scopeId: "projects" }]);
    db.page.findMany.mockResolvedValue([
      { ...page("a", { updatedAt: hoursAgo(1) }), createdById: "u1" },
      { ...page("b", { kind: "Whiteboard", workspaceType: "Lab", workspaceId: null, updatedAt: hoursAgo(24 * 20) }), createdById: "u2" },
    ]);
    db.projectFile.findMany.mockResolvedValue([
      { id: "f1", title: "photo.png", updatedAt: hoursAgo(2), projectId: "p1", workspaceType: null, workspaceId: null, folderPageId: null, currentVersion: { fileName: "photo.png", contentType: "image/png", uploadedById: "u2" } },
    ]);
    db.user.findMany.mockResolvedValue([{ id: "u1", firstName: "Ada", lastName: "L" }, { id: "u2", firstName: "Bo", lastName: "K" }]);
  };
  const run = (filters = {}) => searchHome({ userId: "u1", q: "hello", filters: { ...NO_HOME_FILTERS, ...filters }, request, now: NOW });

  it("returns body and title matches across spaces, newest first, with owner and snippet", async () => {
    found();
    const rows = await run();
    expect(rows.map((r) => r.id)).toEqual(["a", "f1", "b"]);
    expect(rows[0]).toMatchObject({ ownerName: "Ada L", snippet: "…hello…", spaceLabel: "Bike Share", spaceKey: "p1" });
    expect(rows[2]).toMatchObject({ kind: "whiteboard", spaceKey: "lab", spaceLabel: "Lab" });
  });

  it("filters by type, space, owner and modified date", async () => {
    found();
    expect((await run({ type: "file" })).map((r) => r.id)).toEqual(["f1"]);
    expect((await run({ type: "whiteboard" })).map((r) => r.id)).toEqual(["b"]);
    expect((await run({ space: "p1" })).map((r) => r.id)).toEqual(["a", "f1"]);
    expect((await run({ space: "lab" })).map((r) => r.id)).toEqual(["b"]);
    expect((await run({ owner: "me" })).map((r) => r.id)).toEqual(["a"]);
    expect((await run({ owner: "others" })).map((r) => r.id)).toEqual(["f1", "b"]);
    expect((await run({ modified: "week" })).map((r) => r.id)).toEqual(["a", "f1"]);
    expect((await run({ modified: "month" })).map((r) => r.id)).toEqual(["a", "f1", "b"]);
  });

  it("narrows to one person in the lookup itself, so the result limit does not hide their items", async () => {
    found();
    expect((await run({ owner: "u2" })).map((r) => r.id)).toEqual(["f1", "b"]);
    expect(vi.mocked(searchPageContent).mock.calls[0][2]).toBe("u2");
    expect(vi.mocked(searchDriveTitles).mock.calls[0][0].ownerId).toBe("u2");
    await run({ owner: "me" });
    expect(vi.mocked(searchPageContent).mock.calls[1][2]).toBe("u1");
    await run({ owner: "others" });
    expect(vi.mocked(searchPageContent).mock.calls[2][2]).toBeUndefined();
    expect((await run({ owner: "nobody" })).map((r) => r.id)).toEqual([]);
  });

  it("drops results the viewer cannot open", async () => {
    found();
    vi.mocked(getPageAccessBulk).mockResolvedValue(new Map([["a", { canView: false } as never], ["b", { canView: true } as never]]));
    vi.mocked(filterViewableFiles).mockResolvedValue([]);
    expect((await run()).map((r) => r.id)).toEqual(["b"]);
  });

  it("carries the emoji and says which rows are notebooks", async () => {
    found();
    db.page.findMany.mockResolvedValue([{ ...page("a", { kind: "Notebook", iconEmoji: "📓" }), createdById: "u1" }]);
    expect((await run())[0]).toMatchObject({ id: "a", iconEmoji: "📓", notebook: true });
  });

  it("returns nothing when nothing matches", async () => {
    vi.mocked(searchPageContent).mockResolvedValue([]);
    vi.mocked(searchDriveTitles).mockResolvedValue([]);
    expect(await run()).toEqual([]);
  });
});
