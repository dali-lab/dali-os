import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    page: { findMany: vi.fn(), groupBy: vi.fn() },
    scheduledMeeting: { findMany: vi.fn(), findUnique: vi.fn() },
    project: { findMany: vi.fn() },
  },
}));
vi.mock("~/lib/pageAccess.server", () => ({
  getPageAccessBulk: vi.fn(),
  PAGE_ACCESS_SELECT: { id: true },
  resolvePageGeneralAccess: vi.fn(async () => ({ linkAccess: "LabMembers", linkPermission: "Edit" })),
}));
vi.mock("~/lib/page-share-access.server", () => ({ canManageSharing: vi.fn(async () => true) }));
vi.mock("~/lib/note-path.server", () => ({
  formatFiledPath: (parts: string[]) => parts.join(" ▸ "),
  notebookLocationPartsBulk: vi.fn(
    async (notebooks: { id: string }[]) => new Map(notebooks.map((n) => [n.id, ["Lab", "Meetings"]])),
  ),
}));

import { prisma } from "~/lib/db.server";
import { getPageAccessBulk, resolvePageGeneralAccess } from "~/lib/pageAccess.server";
import { canManageSharing } from "~/lib/page-share-access.server";
import { notebookLocationPartsBulk } from "~/lib/note-path.server";
import { meetingNotebookIdentity } from "~/calendar/lib/meeting-notebook.server";
import { listNotebooks, MAX_LISTED } from "~/calendar/lib/notebook-listing.server";

const m = prisma as any;
const EDIT = { canView: true, canEdit: true, canComment: true };
const VIEW = { canView: true, canEdit: false, canComment: true };

const nb = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  title: `Notebook ${id}`,
  workspaceType: "Lab",
  workspaceId: null,
  parentPageId: "f1",
  notebookKey: null,
  ...over,
});

const meeting = (over: Record<string, unknown> = {}) => ({
  title: "Sync",
  meetingType: "Other",
  meetingTypeLabel: "Sync",
  projectId: null,
  isCoreMeeting: false,
  scopeType: "UserList",
  scopeId: null,
  organizerId: "u1",
  participantUserIds: ["u2"],
  guestEmails: [],
  notebookId: null,
  ...over,
});

function access(editable: string[], viewOnly: string[] = []) {
  const entries: [string, typeof EDIT][] = [
    ...editable.map((id): [string, typeof EDIT] => [id, EDIT]),
    ...viewOnly.map((id): [string, typeof EDIT] => [id, VIEW]),
  ];
  vi.mocked(getPageAccessBulk).mockImplementation((async () => new Map(entries)) as never);
}

beforeEach(() => {
  vi.resetAllMocks();
  m.page.findMany.mockResolvedValue([]);
  m.page.groupBy.mockResolvedValue([]);
  m.scheduledMeeting.findMany.mockResolvedValue([]);
  m.scheduledMeeting.findUnique.mockResolvedValue(null);
  m.project.findMany.mockResolvedValue([]);
});

describe("listNotebooks", () => {
  it("lists only notebooks the viewer can edit", async () => {
    m.page.findMany.mockResolvedValueOnce([nb("a"), nb("b"), nb("c")]);
    access(["a", "c"], ["b"]);

    const out = await listNotebooks({ actorId: "u1" });

    expect(out.map((r) => r.id).sort()).toEqual(["a", "c"]);
  });

  it("scans only the workspace asked for", async () => {
    await listNotebooks({ actorId: "u1", space: { workspaceType: "Project", workspaceId: "p1" } });

    expect(m.page.findMany.mock.calls[0][0].where).toMatchObject({
      kind: "Notebook",
      workspaceType: "Project",
      workspaceId: "p1",
    });
  });

  describe("the Core space", () => {
    it("scans only notebooks in the Core workspace", async () => {
      await listNotebooks({ actorId: "u1", space: { workspaceType: "Core", workspaceId: null } });

      expect(m.page.findMany.mock.calls[0][0].where).toMatchObject({
        kind: "Notebook",
        workspaceType: "Core",
        workspaceId: null,
      });
      expect(m.page.findMany.mock.calls[0][0].where).not.toHaveProperty("parentPageId");
    });

    it("lists a Core notebook the viewer can edit", async () => {
      m.page.findMany.mockResolvedValueOnce([nb("a", { workspaceType: "Core", parentPageId: "core-root" })]);
      access(["a"]);

      expect((await listNotebooks({ actorId: "u1", space: { workspaceType: "Core", workspaceId: null } })).map((r) => r.id)).toEqual(["a"]);
    });

    it("keeps the search inside Core", async () => {
      await listNotebooks({ actorId: "u1", space: { workspaceType: "Core", workspaceId: null }, q: "week" });

      expect(m.page.findMany.mock.calls[0][0].where).toMatchObject({
        workspaceType: "Core",
        title: { contains: "week", mode: "insensitive" },
      });
    });
  });

  it("scans every workspace when none is asked for", async () => {
    await listNotebooks({ actorId: "u1" });

    expect(m.page.findMany.mock.calls[0][0].where).not.toHaveProperty("workspaceType");
  });

  it("returns nothing, and runs no further queries, when none are editable", async () => {
    m.page.findMany.mockResolvedValueOnce([nb("a")]);
    access([], ["a"]);

    expect(await listNotebooks({ actorId: "u1" })).toEqual([]);
    expect(m.page.groupBy).not.toHaveBeenCalled();
  });

  it("shapes each row with its path, note count and latest note date", async () => {
    m.page.findMany.mockResolvedValueOnce([nb("a", { title: "Weekly" })]);
    access(["a"]);
    m.page.groupBy.mockResolvedValue([
      {
        parentPageId: "a",
        _count: { _all: 4 },
        _max: { meetingOccurrenceStart: new Date("2026-09-10T15:00:00Z"), createdAt: new Date("2026-09-12T15:00:00Z") },
      },
    ]);

    expect(await listNotebooks({ actorId: "u1" })).toEqual([
      {
        id: "a",
        title: "Weekly",
        path: "Lab ▸ Meetings",
        workspaceType: "Lab",
        workspaceId: null,
        parentPageId: "f1",
        tabCount: 4,
        lastNoteAt: "2026-09-12T15:00:00.000Z",
        suggested: false,
        who: "lab",
      },
    ]);
  });

  it("reports an empty notebook with no date", async () => {
    m.page.findMany.mockResolvedValueOnce([nb("a")]);
    access(["a"]);

    expect(await listNotebooks({ actorId: "u1" })).toMatchObject([{ tabCount: 0, lastNoteAt: null }]);
  });

  it("narrows by title when a query is given", async () => {
    await listNotebooks({ actorId: "u1", q: "  week " });

    expect(m.page.findMany.mock.calls[0][0].where).toMatchObject({
      kind: "Notebook",
      archivedAt: null,
      title: { contains: "week", mode: "insensitive" },
    });
  });

  it("also matches notebooks in projects whose name fits the query", async () => {
    m.project.findMany.mockResolvedValue([{ id: "p1" }, { id: "p2" }]);

    await listNotebooks({ actorId: "u1", q: " dali " });

    const contains = { contains: "dali", mode: "insensitive" };
    expect(m.project.findMany.mock.calls[0][0].where).toEqual({ name: contains });
    const where = m.page.findMany.mock.calls[0][0].where;
    expect(where).toMatchObject({ kind: "Notebook", archivedAt: null });
    expect(where.OR).toEqual([{ title: contains }, { workspaceType: "Project", workspaceId: { in: ["p1", "p2"] } }]);
  });

  it("still drops a project match the viewer can't edit", async () => {
    m.project.findMany.mockResolvedValue([{ id: "p1" }]);
    m.page.findMany.mockResolvedValueOnce([nb("a", { workspaceType: "Project", workspaceId: "p1" })]);
    access([], ["a"]);

    expect(await listNotebooks({ actorId: "u1", q: "dali" })).toEqual([]);
  });

  it("matches titles only inside a single space", async () => {
    await listNotebooks({ actorId: "u1", q: "dali", space: { workspaceType: "Project", workspaceId: "p1" } });

    expect(m.project.findMany).not.toHaveBeenCalled();
    expect(m.page.findMany.mock.calls[0][0].where).not.toHaveProperty("OR");
  });

  it("filters by nothing when the query is blank", async () => {
    await listNotebooks({ actorId: "u1", q: "   " });

    expect(m.page.findMany.mock.calls[0][0].where).not.toHaveProperty("title");
  });

  it("suggests a notebook in the given project, ahead of the more recent ones", async () => {
    m.page.findMany.mockResolvedValueOnce([nb("lab"), nb("proj", { workspaceType: "Project", workspaceId: "p1" })]);
    access(["lab", "proj"]);
    m.page.groupBy.mockResolvedValue([
      { parentPageId: "lab", _count: { _all: 1 }, _max: { meetingOccurrenceStart: new Date("2026-09-20T00:00:00Z"), createdAt: null } },
      { parentPageId: "proj", _count: { _all: 1 }, _max: { meetingOccurrenceStart: new Date("2026-01-20T00:00:00Z"), createdAt: null } },
    ]);

    const out = await listNotebooks({ actorId: "u1", projectId: "p1" });

    expect(out.map((r) => [r.id, r.suggested])).toEqual([
      ["proj", true],
      ["lab", false],
    ]);
  });

  it("suggests the series' default and the notebook holding one of its notes", async () => {
    m.page.findMany.mockResolvedValueOnce([nb("other"), nb("default"), nb("holds")]);
    access(["other", "default", "holds"]);
    m.scheduledMeeting.findUnique.mockResolvedValue(meeting({ notebookId: "default" }));
    m.page.findMany.mockResolvedValueOnce([{ parentPageId: "holds", meetingNoteId: "m1", meetingNote: meeting() }]);

    const out = await listNotebooks({ actorId: "u1", meetingId: "m1" });

    expect(out.filter((r) => r.suggested).map((r) => r.id).sort()).toEqual(["default", "holds"]);
    expect(out.find((r) => r.id === "other")?.suggested).toBe(false);
  });

  it("suggests a notebook used by a meeting with the same guest set, via the identity key", async () => {
    m.page.findMany.mockResolvedValueOnce([nb("same"), nb("different")]);
    access(["same", "different"]);
    m.scheduledMeeting.findUnique.mockResolvedValue(meeting({ guestEmails: ["g@x.org"] }));
    m.scheduledMeeting.findMany.mockResolvedValue([
      { ...meeting({ guestEmails: ["G@x.org"] }), notebookId: "same" },
      { ...meeting({ guestEmails: ["someone@else.org"] }), notebookId: "different" },
    ]);

    const out = await listNotebooks({ actorId: "u1", meetingId: "m1" });

    expect(out.map((r) => [r.id, r.suggested])).toEqual([
      ["same", true],
      ["different", false],
    ]);
  });

  it("matches a legacy notebook by its notebook key", async () => {
    const identity = meetingNotebookIdentity(
      { ...meeting(), meetingType: "Other" } as never,
      null,
    );
    m.page.findMany.mockResolvedValueOnce([nb("legacy", { notebookKey: identity.key })]);
    access(["legacy"]);
    m.scheduledMeeting.findUnique.mockResolvedValue(meeting());

    expect(await listNotebooks({ actorId: "u1", meetingId: "m1" })).toMatchObject([{ id: "legacy", suggested: true }]);
  });

  it("looks up no meeting data when no meeting is given", async () => {
    m.page.findMany.mockResolvedValueOnce([nb("a")]);
    access(["a"]);

    await listNotebooks({ actorId: "u1" });

    expect(m.scheduledMeeting.findMany).not.toHaveBeenCalled();
    expect(m.scheduledMeeting.findUnique).not.toHaveBeenCalled();
  });

  it("caps the list", async () => {
    const many = Array.from({ length: MAX_LISTED + 10 }, (_, i) => nb(`n${i}`));
    m.page.findMany.mockResolvedValueOnce(many);
    access(many.map((r) => r.id));

    expect(await listNotebooks({ actorId: "u1" })).toHaveLength(MAX_LISTED);
  });

  it("resolves every listed path in one bulk call, for the listed notebooks only", async () => {
    const many = Array.from({ length: MAX_LISTED + 10 }, (_, i) => nb(`n${i}`));
    m.page.findMany.mockResolvedValueOnce(many);
    access(many.map((r) => r.id));
    const request = new Request("http://os.test/api/notebooks");

    const out = await listNotebooks({ actorId: "u1", request });

    expect(notebookLocationPartsBulk).toHaveBeenCalledTimes(1);
    const [asked, viewer, req] = vi.mocked(notebookLocationPartsBulk).mock.calls[0];
    expect(asked.map((n) => n.id).sort()).toEqual(out.map((r) => r.id).sort());
    expect(viewer).toBe("u1");
    expect(req).toBe(request);
  });

  it("joins the resolved parts into each row's path", async () => {
    m.page.findMany.mockResolvedValueOnce([nb("a")]);
    access(["a"]);
    vi.mocked(notebookLocationPartsBulk).mockResolvedValueOnce(new Map([["a", ["Projects", "Cortex", "Notes"]]]));

    expect(await listNotebooks({ actorId: "u1" })).toMatchObject([{ path: "Projects ▸ Cortex ▸ Notes" }]);
  });
});

describe("listNotebooks scoped to a space", () => {
  it("filters the page query by the space's workspace", async () => {
    await listNotebooks({ actorId: "u1", space: { workspaceType: "Project", workspaceId: "p1" } });

    expect(m.page.findMany.mock.calls[0][0].where).toMatchObject({
      kind: "Notebook",
      archivedAt: null,
      workspaceType: "Project",
      workspaceId: "p1",
    });
  });

  it("filters Lab by a null workspace id and still honours the title search and the scan cap", async () => {
    await listNotebooks({ actorId: "u1", q: " sync ", space: { workspaceType: "Lab", workspaceId: null } });

    const args = m.page.findMany.mock.calls[0][0];
    expect(args.where).toMatchObject({ workspaceType: "Lab", workspaceId: null, title: { contains: "sync" } });
    expect(args.take).toBe(300);
  });

  it("scans every workspace when no space is given", async () => {
    await listNotebooks({ actorId: "u1" });

    const where = m.page.findMany.mock.calls[0][0].where;
    expect(where).not.toHaveProperty("workspaceType");
    expect(where).not.toHaveProperty("workspaceId");
  });

  describe("who can open each notebook", () => {
    it("says the project team for a project notebook and Core for a Core one", async () => {
      m.page.findMany.mockResolvedValueOnce([
        nb("p", { workspaceType: "Project", workspaceId: "p1" }),
        nb("c", { workspaceType: "Core" }),
      ]);
      access(["p", "c"]);

      const out = await listNotebooks({ actorId: "u1" });

      expect(Object.fromEntries(out.map((r) => [r.id, r.who]))).toEqual({ p: "project", c: "core" });
      expect(resolvePageGeneralAccess).not.toHaveBeenCalled();
    });

    it("says everyone in the lab for an open General notebook and invited for a restricted one", async () => {
      m.page.findMany.mockResolvedValueOnce([nb("open"), nb("closed")]);
      access(["open", "closed"]);
      vi.mocked(resolvePageGeneralAccess).mockImplementation((async (p: { id: string }) => ({
        linkAccess: p.id === "open" ? "LabMembers" : "Restricted",
        linkPermission: "Edit",
      })) as never);

      const out = await listNotebooks({ actorId: "u1" });

      expect(Object.fromEntries(out.map((r) => [r.id, r.who]))).toEqual({ open: "lab", closed: "invited" });
    });
  });

  describe("fileable", () => {
    it("drops notebooks the viewer can edit but not share", async () => {
      m.page.findMany.mockResolvedValueOnce([nb("a"), nb("b")]);
      access(["a", "b"]);
      vi.mocked(canManageSharing).mockImplementation((async (p: { id: string }) => p.id === "a") as never);

      const out = await listNotebooks({ actorId: "u1", fileable: true });

      expect(out.map((r) => r.id)).toEqual(["a"]);
    });

    it("keeps every editable notebook when not asked", async () => {
      m.page.findMany.mockResolvedValueOnce([nb("a"), nb("b")]);
      access(["a", "b"]);
      vi.mocked(canManageSharing).mockResolvedValue(false);

      const out = await listNotebooks({ actorId: "u1" });

      expect(out.map((r) => r.id).sort()).toEqual(["a", "b"]);
      expect(canManageSharing).not.toHaveBeenCalled();
    });
  });
});
