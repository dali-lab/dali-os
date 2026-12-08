import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: { page: { findMany: vi.fn(), findFirst: vi.fn(), findUnique: vi.fn(), updateMany: vi.fn() } },
}));
vi.mock("~/lib/events/emit.server", () => ({
  withEvents: vi.fn(async (fn: (tx: unknown) => unknown) => fn((await import("~/lib/db.server")).prisma)),
}));
vi.mock("~/drive/lib/page-moved.server", () => ({ emitPageMoved: vi.fn() }));
vi.mock("~/drive/lib/drive-receivers.server", () => ({
  ensureLabMeetingsReceiver: vi.fn(),
  findReceiver: vi.fn(),
  singletonSlot: vi.fn(() => ({ slot: "lab-meetings" })),
}));
vi.mock("~/lib/pageAccess.server", () => ({
  PAGE_ACCESS_SELECT: { id: true },
  resolvePageGeneralAccess: vi.fn(),
}));

import { prisma } from "~/lib/db.server";
import { emitPageMoved } from "~/drive/lib/page-moved.server";
import { ensureLabMeetingsReceiver, findReceiver } from "~/drive/lib/drive-receivers.server";
import { resolvePageGeneralAccess } from "~/lib/pageAccess.server";
import { MEETING_NOTEBOOK_TIDY_JOB, runMeetingNotebookTidy } from "~/jobs/meeting-notebook-tidy.server";
import { jobByName } from "~/jobs/registry";

const db = prisma as unknown as Record<"page", Record<"findMany" | "findFirst" | "findUnique" | "updateMany", ReturnType<typeof vi.fn>>>;

const ctx = (settings: Record<string, number> = {}) =>
  ({ now: new Date("2026-12-08T12:00:00Z"), lastSuccessAt: null, settings: { dryRun: 0, batchSize: 25, ...settings } }) as never;

const notebook = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  title: `Notebook ${id}`,
  workspaceType: "Lab",
  workspaceId: null,
  parentPageId: null,
  linkAccess: "LabMembers",
  linkPermission: "Edit",
  createdById: "u1",
  ...over,
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(findReceiver).mockResolvedValue("meetings");
  db.page.findUnique.mockResolvedValue({ scopeKind: null });
  db.page.findFirst.mockResolvedValue({ position: 4 });
  db.page.updateMany.mockResolvedValue({ count: 1 });
});

describe("meeting-notebook-tidy", () => {
  it("is registered, off by default, with a dry run on and a batch size", () => {
    const job = jobByName(MEETING_NOTEBOOK_TIDY_JOB)!;
    expect(job.enabledByDefault).toBe(false);
    expect(job.settings?.map((s) => [s.key, s.default])).toEqual([
      ["dryRun", 1],
      ["batchSize", 25],
    ]);
  });

  it("selects live top-level General notebooks that a meeting files into or holds a meeting note, oldest first and bounded", async () => {
    db.page.findMany.mockResolvedValue([]);

    await runMeetingNotebookTidy(ctx({ batchSize: 7 }));

    const args = db.page.findMany.mock.calls[0]![0];
    expect(args.where).toEqual({
      kind: "Notebook",
      archivedAt: null,
      workspaceType: "Lab",
      workspaceId: null,
      parentPageId: null,
      OR: [
        { seriesUsingAsNotebook: { some: {} } },
        { children: { some: { meetingNoteId: { not: null }, archivedAt: null } } },
      ],
    });
    expect(args.take).toBe(7);
    expect(args.orderBy).toEqual([{ createdAt: "asc" }, { id: "asc" }]);
  });

  it("only lists on a dry run and writes nothing, not even the Meetings folder", async () => {
    db.page.findMany.mockResolvedValue([notebook("a"), notebook("b")]);

    const out = await runMeetingNotebookTidy(ctx({ dryRun: 1 }));

    expect(out.items).toBe(0);
    expect(out.note).toContain("Dry run: would move 2 notebooks");
    expect(out.note).toContain("Notebook a (a)");
    expect(db.page.updateMany).not.toHaveBeenCalled();
    expect(emitPageMoved).not.toHaveBeenCalled();
    expect(ensureLabMeetingsReceiver).not.toHaveBeenCalled();
  });

  it("moves each notebook under Meetings after its last item, with a move event, changing only its parent and position", async () => {
    db.page.findMany.mockResolvedValue([notebook("a"), notebook("b")]);

    const out = await runMeetingNotebookTidy(ctx());

    expect(out.items).toBe(2);
    expect(db.page.updateMany.mock.calls.map((c) => c[0])).toEqual([
      { where: { id: "a", parentPageId: null, archivedAt: null }, data: { parentPageId: "meetings", position: 5 } },
      { where: { id: "b", parentPageId: null, archivedAt: null }, data: { parentPageId: "meetings", position: 6 } },
    ]);
    expect(emitPageMoved).toHaveBeenCalledTimes(2);
    expect(vi.mocked(emitPageMoved).mock.calls[0]![1]).toMatchObject({
      pageId: "a",
      actorId: null,
      to: { parentPageId: "meetings" },
    });
  });

  it("keeps what an Inherit notebook could be opened by, by pinning the access it has now", async () => {
    db.page.findMany.mockResolvedValue([notebook("a", { linkAccess: "Inherit", linkPermission: "View" })]);
    vi.mocked(resolvePageGeneralAccess).mockResolvedValue({ linkAccess: "LabMembers", linkPermission: "View" });

    await runMeetingNotebookTidy(ctx());

    expect(db.page.updateMany.mock.calls[0]![0].data).toEqual({
      parentPageId: "meetings",
      position: 5,
      linkAccess: "LabMembers",
      linkPermission: "View",
    });
  });

  it("never writes sharing for a notebook that has its own", async () => {
    db.page.findMany.mockResolvedValue([notebook("a", { linkAccess: "Restricted", linkPermission: "View" })]);

    await runMeetingNotebookTidy(ctx());

    expect(Object.keys(db.page.updateMany.mock.calls[0]![0].data).sort()).toEqual(["parentPageId", "position"]);
    expect(resolvePageGeneralAccess).not.toHaveBeenCalled();
  });

  it("counts a notebook someone else already moved as not moved", async () => {
    db.page.findMany.mockResolvedValue([notebook("a")]);
    db.page.updateMany.mockResolvedValue({ count: 0 });

    const out = await runMeetingNotebookTidy(ctx());

    expect(out.items).toBe(0);
    expect(emitPageMoved).not.toHaveBeenCalled();
  });

  it("finds nothing to do once every notebook has moved", async () => {
    db.page.findMany.mockResolvedValue([]);

    const out = await runMeetingNotebookTidy(ctx());

    expect(out.items).toBe(0);
    expect(db.page.updateMany).not.toHaveBeenCalled();
  });

  it("makes the Meetings folder when none is marked yet, for the first notebook's creator", async () => {
    db.page.findMany.mockResolvedValue([notebook("a", { createdById: "u9" })]);
    vi.mocked(findReceiver).mockResolvedValue(null);
    vi.mocked(ensureLabMeetingsReceiver).mockResolvedValue("new-meetings");

    await runMeetingNotebookTidy(ctx());

    expect(ensureLabMeetingsReceiver).toHaveBeenCalledWith("u9");
    expect(db.page.updateMany.mock.calls[0]![0].data.parentPageId).toBe("new-meetings");
  });

  it("moves nothing into a Meetings folder that limits who can open what is inside", async () => {
    db.page.findMany.mockResolvedValue([notebook("a")]);
    db.page.findUnique.mockResolvedValue({ scopeKind: "Group" });

    const out = await runMeetingNotebookTidy(ctx());

    expect(out.items).toBe(0);
    expect(db.page.updateMany).not.toHaveBeenCalled();
  });
});
