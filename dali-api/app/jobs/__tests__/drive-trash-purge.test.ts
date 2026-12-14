import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("~/lib/db.server", () => ({
  prisma: {
    page: { findMany: vi.fn() },
    projectFile: { findMany: vi.fn() },
    projectFileVersion: { findMany: vi.fn() },
    scheduledJob: { findUnique: vi.fn(), updateMany: vi.fn() },
  },
}));
vi.mock("~/lib/s3.server", () => ({ deleteObjects: vi.fn() }));
vi.mock("~/drive/lib/drive.server", () => ({
  DRIVE_PAGE_KINDS: ["Folder", "FreeForm", "Structured", "Whiteboard", "Notebook", "Form", "Slides"],
}));
vi.mock("~/drive/lib/page-trash.server", () => ({ purgePage: vi.fn() }));
vi.mock("~/drive/lib/file-lifecycle.server", () => ({ purgeFile: vi.fn() }));

import { prisma } from "~/lib/db.server";
import { purgePage } from "~/drive/lib/page-trash.server";
import { purgeFile } from "~/drive/lib/file-lifecycle.server";
import { deleteObjects } from "~/lib/s3.server";
import { FAILURE_RETRY_DAYS, MAX_TRACKED_FAILURES, runDriveTrashPurge, trashRetentionDays } from "~/jobs/drive-trash-purge.server";
import { jobByName } from "~/jobs/registry";

const db = prisma as unknown as {
  page: { findMany: ReturnType<typeof vi.fn> };
  projectFile: { findMany: ReturnType<typeof vi.fn> };
  projectFileVersion: { findMany: ReturnType<typeof vi.fn> };
};

const NOW = new Date("2026-12-07T12:00:00Z");
const ctx = (settings: Record<string, number> = {}) =>
  ({ now: NOW, lastSuccessAt: null, settings: { days: 30, batchSize: 200, ...settings } }) as never;

beforeEach(() => {
  vi.resetAllMocks();
  db.page.findMany.mockResolvedValue([]);
  db.projectFile.findMany.mockResolvedValue([]);
  db.projectFileVersion.findMany.mockResolvedValue([]);
  vi.mocked(purgeFile).mockResolvedValue({ storageDeleted: Promise.resolve(true), objectKeys: [] });
});

describe("drive-trash-purge", () => {
  it("is registered, off by default, daily, with a 30 day retention and a batch size", () => {
    const job = jobByName("drive-trash-purge")!;
    expect(job.intervalMinutes).toBe(1440);
    expect(job.enabledByDefault).toBe(false);
    expect(job.settings?.map((s) => [s.key, s.default])).toEqual([
      ["days", 30],
      ["batchSize", 200],
    ]);
  });

  it("only looks at items trashed before the cutoff", async () => {
    await runDriveTrashPurge(ctx({ days: 10 }));
    const cutoff = new Date(NOW.getTime() - 10 * 24 * 60 * 60 * 1000);
    expect(db.projectFile.findMany.mock.calls[0][0].where).toEqual({ archivedAt: { lt: cutoff } });
    expect(db.page.findMany.mock.calls[0][0].where.archivedAt).toEqual({ lt: cutoff });
  });

  it("deletes expired files and pages through the existing purge functions, as the system", async () => {
    db.projectFile.findMany.mockResolvedValueOnce([{ id: "f1" }, { id: "f2" }]);
    db.page.findMany.mockResolvedValueOnce([{ id: "p1", folderType: null }]).mockResolvedValueOnce([]).mockResolvedValue([]);
    const out = await runDriveTrashPurge(ctx());
    expect(out.items).toBe(3);
    expect(vi.mocked(purgeFile).mock.calls.map(([a]) => [a.fileId, a.actorId])).toEqual([["f1", null], ["f2", null]]);
    expect(vi.mocked(purgePage).mock.calls.map(([a]) => [a.pageId, a.actorId])).toEqual([["p1", null]]);
  });

  it("never selects forms, and leaves a Drive root", async () => {
    db.page.findMany.mockResolvedValueOnce([{ id: "root", folderType: "Root" }, { id: "doc", folderType: null }]);
    await runDriveTrashPurge(ctx());
    expect(db.page.findMany.mock.calls[0][0].where.kind.in).not.toContain("Form");
    expect(db.page.findMany.mock.calls[0][0].where.kind.in).toContain("FreeForm");
    expect(vi.mocked(purgePage).mock.calls.map(([a]) => a.pageId)).toEqual(["doc"]);
  });

  it("only takes pages with nothing under them, so a folder goes after its contents", async () => {
    await runDriveTrashPurge(ctx());
    expect(db.page.findMany.mock.calls[0][0].where.children).toEqual({ none: {} });
  });

  it("peels a folder tree in passes, leaves first", async () => {
    db.page.findMany
      .mockResolvedValueOnce([{ id: "leaf", folderType: null }])
      .mockResolvedValueOnce([{ id: "folder", folderType: null }])
      .mockResolvedValue([]);
    await runDriveTrashPurge(ctx());
    expect(vi.mocked(purgePage).mock.calls.map(([a]) => a.pageId)).toEqual(["leaf", "folder"]);
  });

  it("leaves a folder that still holds a file", async () => {
    db.page.findMany.mockResolvedValue([{ id: "folder", folderType: null }]);
    db.projectFile.findMany.mockImplementation(async (args: { where: { folderPageId?: unknown } }) =>
      args.where.folderPageId ? [{ folderPageId: "folder" }] : [],
    );
    const out = await runDriveTrashPurge(ctx());
    expect(purgePage).not.toHaveBeenCalled();
    expect(out.items).toBe(0);
  });

  it("stops at the batch size across files and pages", async () => {
    db.projectFile.findMany.mockResolvedValueOnce(Array.from({ length: 10 }, (_, i) => ({ id: `f${i}` })));
    db.page.findMany.mockImplementation(async (args: { take: number }) =>
      Array.from({ length: args.take }, (_, i) => ({ id: `p${i}-${Math.random()}`, folderType: null })),
    );
    const out = await runDriveTrashPurge(ctx({ batchSize: 25 }));
    expect(db.projectFile.findMany.mock.calls[0][0].take).toBe(25);
    expect(out.items).toBe(25);
    expect(vi.mocked(purgePage)).toHaveBeenCalledTimes(15);
  });

  it("does nothing the second time when nothing is left", async () => {
    db.projectFile.findMany.mockResolvedValueOnce([{ id: "f1" }]);
    expect((await runDriveTrashPurge(ctx())).items).toBe(1);
    expect(await runDriveTrashPurge(ctx())).toEqual({ items: 0, failed: 0, errors: [] });
    expect(purgeFile).toHaveBeenCalledTimes(1);
  });

  it("carries on past an item that cannot be deleted and says so", async () => {
    db.projectFile.findMany.mockResolvedValueOnce([{ id: "bad" }, { id: "good" }]);
    vi.mocked(purgeFile).mockRejectedValueOnce(new Error("constraint"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await runDriveTrashPurge(ctx())).toEqual({
      items: 1,
      failed: 1,
      errors: ["file bad: constraint"],
      note: "1 could not be deleted",
    });
  });

  it("counts a page that cannot be deleted as failed", async () => {
    db.page.findMany.mockResolvedValueOnce([{ id: "p1", folderType: null }]);
    vi.mocked(purgePage).mockRejectedValueOnce(new Error("locked"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const out = await runDriveTrashPurge(ctx());
    expect(out).toMatchObject({ items: 0, failed: 1, errors: ["page p1: locked"] });
  });

  it("counts a file whose stored objects could not be deleted as failed and keeps its keys for a retry", async () => {
    db.projectFile.findMany.mockResolvedValueOnce([{ id: "f1" }, { id: "f2" }]);
    vi.mocked(purgeFile).mockResolvedValueOnce({ storageDeleted: Promise.resolve(false), objectKeys: ["k1", "k2"] });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const out = await runDriveTrashPurge(ctx());
    expect(out).toMatchObject({
      items: 1,
      failed: 1,
      errors: ["file f1 stored objects: could not delete from storage, retrying next run"],
      note: "1 could not be deleted",
    });
    const state = vi.mocked(prisma.scheduledJob.updateMany).mock.calls[0][0].data.state as { failed: Record<string, string> };
    expect(state.failed).toEqual({ "object:k1": NOW.toISOString(), "object:k2": NOW.toISOString() });
    expect(db.projectFile.findMany.mock.calls[0][0].where).not.toHaveProperty("id");
  });
});

describe("drive-trash-purge failure tracking", () => {
  const setState = (failed: Record<string, string> | null) =>
    vi.mocked(prisma.scheduledJob.findUnique).mockResolvedValue((failed ? { state: { failed } } : { state: null }) as never);
  const written = () => vi.mocked(prisma.scheduledJob.updateMany).mock.calls.at(-1)?.[0].data.state as { failed: Record<string, string> };
  const daysAgo = (d: number) => new Date(NOW.getTime() - d * 24 * 60 * 60 * 1000).toISOString();

  it("records an item that fails and leaves a clean run's state alone", async () => {
    db.projectFile.findMany.mockResolvedValueOnce([{ id: "bad" }]);
    vi.mocked(purgeFile).mockRejectedValueOnce(new Error("x"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    await runDriveTrashPurge(ctx());
    expect(written()).toEqual({ failed: { bad: NOW.toISOString() } });

    vi.mocked(prisma.scheduledJob.updateMany).mockClear();
    db.projectFile.findMany.mockResolvedValueOnce([{ id: "ok" }]);
    await runDriveTrashPurge(ctx());
    expect(prisma.scheduledJob.updateMany).not.toHaveBeenCalled();
  });

  it("excludes recently failed ids from the file and page queries so the queue moves on", async () => {
    setState({ stuck: daysAgo(1) });
    await runDriveTrashPurge(ctx());
    expect(db.projectFile.findMany.mock.calls[0][0].where.id).toEqual({ notIn: ["stuck"] });
    expect(db.page.findMany.mock.calls[0][0].where.id).toEqual({ notIn: ["stuck"] });
  });

  it("retries an id once its failure is older than the retry window", async () => {
    setState({ old: daysAgo(FAILURE_RETRY_DAYS + 1), fresh: daysAgo(1) });
    db.projectFile.findMany.mockResolvedValueOnce([{ id: "old" }]);
    await runDriveTrashPurge(ctx());
    expect(db.projectFile.findMany.mock.calls[0][0].where.id).toEqual({ notIn: ["fresh"] });
    expect(vi.mocked(purgeFile).mock.calls[0][0].fileId).toBe("old");
  });

  it("keeps the tracked failures bounded to the most recent", async () => {
    const many = Object.fromEntries(Array.from({ length: MAX_TRACKED_FAILURES }, (_, i) => [`id${i}`, daysAgo(2)]));
    setState(many);
    db.projectFile.findMany.mockResolvedValueOnce([{ id: "new" }]);
    vi.mocked(purgeFile).mockRejectedValueOnce(new Error("x"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    await runDriveTrashPurge(ctx());
    const failed = written().failed;
    expect(Object.keys(failed)).toHaveLength(MAX_TRACKED_FAILURES);
    expect(failed.new).toBe(NOW.toISOString());
  });

  it("deletes stored objects left by an earlier run and forgets them", async () => {
    setState({ "object:k1": daysAgo(1), "object:k2": daysAgo(1), stuck: daysAgo(1) });
    const out = await runDriveTrashPurge(ctx());
    expect(deleteObjects).toHaveBeenCalledExactlyOnceWith(["k1", "k2"]);
    expect(db.projectFile.findMany.mock.calls[0][0].where.id).toEqual({ notIn: ["stuck"] });
    expect(written()).toEqual({ failed: { stuck: daysAgo(1) } });
    expect(out).toMatchObject({ failed: 0 });
  });

  it("leaves a key that a file version uses again in storage", async () => {
    setState({ "object:k1": daysAgo(1), "object:k2": daysAgo(1) });
    db.projectFileVersion.findMany.mockResolvedValueOnce([{ s3Key: "k1" }]);
    await runDriveTrashPurge(ctx());
    expect(deleteObjects).toHaveBeenCalledExactlyOnceWith(["k2"]);
    expect(written()).toEqual({ failed: {} });
  });

  it("keeps leftover keys and reports a failure when storage is still down", async () => {
    setState({ "object:k1": daysAgo(3) });
    vi.mocked(deleteObjects).mockRejectedValueOnce(new Error("s3 down"));
    const out = await runDriveTrashPurge(ctx());
    expect(written()).toEqual({ failed: { "object:k1": NOW.toISOString() } });
    expect(out).toMatchObject({ failed: 1, errors: ["1 stored objects left from earlier purges: s3 down"] });
  });

  it("ignores malformed stored state", async () => {
    vi.mocked(prisma.scheduledJob.findUnique).mockResolvedValue({ state: { failed: "nope" } } as never);
    await runDriveTrashPurge(ctx());
    expect(db.projectFile.findMany.mock.calls[0][0].where).not.toHaveProperty("id");
  });
});

describe("trashRetentionDays", () => {
  const findJob = () => vi.mocked(prisma.scheduledJob.findUnique);

  it("is null while the job is off or not created yet", async () => {
    findJob().mockResolvedValue(null);
    expect(await trashRetentionDays()).toBeNull();
    findJob().mockResolvedValue({ enabled: false, settings: { days: 30 } } as never);
    expect(await trashRetentionDays()).toBeNull();
  });

  it("uses the job's days setting, falling back to 30 when it is missing or out of range", async () => {
    findJob().mockResolvedValue({ enabled: true, settings: { days: 45 } } as never);
    expect(await trashRetentionDays()).toBe(45);
    findJob().mockResolvedValue({ enabled: true, settings: {} } as never);
    expect(await trashRetentionDays()).toBe(30);
    findJob().mockResolvedValue({ enabled: true, settings: { days: 0 } } as never);
    expect(await trashRetentionDays()).toBe(30);
  });
});
