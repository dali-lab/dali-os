import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  prisma: {
    timeEntry: {
      create: vi.fn(),
      update: vi.fn(),
      upsert: vi.fn(),
      delete: vi.fn(),
      deleteMany: vi.fn(),
      updateMany: vi.fn(),
      findMany: vi.fn(),
      findUnique: vi.fn(),
      createManyAndReturn: vi.fn(),
    },
    $transaction: vi.fn(),
  },
}));
vi.mock("~/lib/db.server", () => ({ prisma: m.prisma }));
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
  emitMany: vi.fn().mockResolvedValue(undefined),
}));

import { emit, emitMany, type EventTx } from "~/lib/events/emit.server";
import {
  createTimeEntriesSkippingDuplicates,
  createTimeEntry,
  deleteTimeEntriesWhere,
  deleteTimeEntryRow,
  updateTimeEntriesWhere,
  updateTimeEntryById,
  upsertTimeEntry,
} from "../time-entry-writes.server";

const DATE = new Date("2026-11-10T15:00:00.000Z");
const entry = (over: Record<string, unknown> = {}) =>
  ({ id: "t1", userId: "u1", source: "Manual", date: DATE, hours: 1.5, projectId: "p1", ...over }) as never;
const view = { userId: "u1", source: "Manual", date: DATE.toISOString(), hours: 1.5, projectId: "p1" };
const owner = { kind: "member", userId: "u1" };

beforeEach(() => {
  vi.resetAllMocks();
  m.prisma.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(m.prisma));
});

describe("createTimeEntry", () => {
  it("emits created for the entry's owner", async () => {
    m.prisma.timeEntry.create.mockResolvedValue(entry());
    await createTimeEntry({ userId: "u1", source: "Manual", date: DATE, hours: 1.5 });
    expect(emit).toHaveBeenCalledExactlyOnceWith(m.prisma, { type: "time_entry.created", entityId: "t1", actor: owner, data: view });
  });

  it("emits as the given actor when someone else wrote it", async () => {
    m.prisma.timeEntry.create.mockResolvedValue(entry());
    await createTimeEntry({ userId: "u1", source: "Meeting", date: DATE, hours: 1 }, { kind: "member", userId: "org" });
    expect(emit).toHaveBeenCalledWith(m.prisma, expect.objectContaining({ actor: { kind: "member", userId: "org" } }));
  });

  it("emits nothing when the write throws", async () => {
    m.prisma.timeEntry.create.mockRejectedValue(new Error("db"));
    await expect(createTimeEntry({ userId: "u1", source: "Manual", date: DATE, hours: 1 })).rejects.toThrow("db");
    expect(emit).not.toHaveBeenCalled();
  });

  it("uses a passed transaction instead of opening one", async () => {
    const tx = { timeEntry: { create: vi.fn().mockResolvedValue(entry()) } } as unknown as EventTx;
    await createTimeEntry({ userId: "u1", source: "Manual", date: DATE, hours: 1 }, undefined, tx);
    expect(m.prisma.$transaction).not.toHaveBeenCalled();
    expect(emit).toHaveBeenCalledWith(tx, expect.objectContaining({ type: "time_entry.created" }));
  });
});

describe("updateTimeEntryById", () => {
  it("emits updated with the saved values", async () => {
    m.prisma.timeEntry.update.mockResolvedValue(entry({ hours: 2 }));
    await updateTimeEntryById("t1", { hours: 2 });
    expect(emit).toHaveBeenCalledExactlyOnceWith(m.prisma, {
      type: "time_entry.updated",
      entityId: "t1",
      actor: owner,
      data: { ...view, hours: 2 },
    });
  });

  it("emits nothing when the write throws", async () => {
    m.prisma.timeEntry.update.mockRejectedValue(new Error("db"));
    await expect(updateTimeEntryById("t1", { hours: 2 })).rejects.toThrow("db");
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("upsertTimeEntry", () => {
  const where = { sourceEventId_userId: { sourceEventId: "e1", userId: "u1" } };

  it("emits created when no row held the key", async () => {
    m.prisma.timeEntry.findUnique.mockResolvedValue(null);
    m.prisma.timeEntry.upsert.mockResolvedValue(entry());
    await upsertTimeEntry(where, { userId: "u1", source: "Manual", date: DATE, hours: 1.5 }, { hours: 1.5 });
    expect(emit).toHaveBeenCalledExactlyOnceWith(m.prisma, { type: "time_entry.created", entityId: "t1", actor: owner, data: view });
  });

  it("emits updated when a row already held the key", async () => {
    m.prisma.timeEntry.findUnique.mockResolvedValue({ id: "t1" });
    m.prisma.timeEntry.upsert.mockResolvedValue(entry());
    await upsertTimeEntry(where, { userId: "u1", source: "Manual", date: DATE, hours: 1.5 }, { hours: 1.5 });
    expect(emit).toHaveBeenCalledExactlyOnceWith(m.prisma, { type: "time_entry.updated", entityId: "t1", actor: owner, data: view });
  });

  it("emits nothing when the upsert throws", async () => {
    m.prisma.timeEntry.findUnique.mockResolvedValue(null);
    m.prisma.timeEntry.upsert.mockRejectedValue(new Error("db"));
    await expect(upsertTimeEntry(where, { userId: "u1", source: "Manual", date: DATE, hours: 1 }, {})).rejects.toThrow("db");
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("deleteTimeEntryRow", () => {
  it("deletes and emits deleted without the hours", async () => {
    m.prisma.timeEntry.delete.mockResolvedValue(entry());
    await deleteTimeEntryRow(entry());
    expect(m.prisma.timeEntry.delete).toHaveBeenCalledWith({ where: { id: "t1" } });
    expect(emit).toHaveBeenCalledExactlyOnceWith(m.prisma, {
      type: "time_entry.deleted",
      entityId: "t1",
      actor: owner,
      data: { userId: "u1", source: "Manual" },
    });
  });

  it("emits nothing when the delete throws", async () => {
    m.prisma.timeEntry.delete.mockRejectedValue(new Error("gone"));
    await expect(deleteTimeEntryRow(entry())).rejects.toThrow("gone");
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("deleteTimeEntriesWhere", () => {
  it("deletes the matching rows by id and emits one deleted per row", async () => {
    m.prisma.timeEntry.findMany.mockResolvedValue([entry(), entry({ id: "t2" })]);
    const rows = await deleteTimeEntriesWhere({ userId: "u1", sourceEventId: "e1" });
    expect(rows).toHaveLength(2);
    expect(m.prisma.timeEntry.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ["t1", "t2"] } } });
    expect(emitMany).toHaveBeenCalledExactlyOnceWith(m.prisma, [
      { type: "time_entry.deleted", entityId: "t1", actor: owner, data: { userId: "u1", source: "Manual" } },
      { type: "time_entry.deleted", entityId: "t2", actor: owner, data: { userId: "u1", source: "Manual" } },
    ]);
  });

  it("writes and emits nothing when no row matches", async () => {
    m.prisma.timeEntry.findMany.mockResolvedValue([]);
    expect(await deleteTimeEntriesWhere({ userId: "u1" })).toEqual([]);
    expect(m.prisma.timeEntry.deleteMany).not.toHaveBeenCalled();
    expect(emitMany).not.toHaveBeenCalled();
  });

  it("emits nothing when the delete throws", async () => {
    m.prisma.timeEntry.findMany.mockResolvedValue([entry()]);
    m.prisma.timeEntry.deleteMany.mockRejectedValue(new Error("db"));
    await expect(deleteTimeEntriesWhere({ userId: "u1" })).rejects.toThrow("db");
    expect(emitMany).not.toHaveBeenCalled();
  });

  it("attributes the events to the actor it is given", async () => {
    m.prisma.timeEntry.findMany.mockResolvedValue([entry()]);
    await deleteTimeEntriesWhere({ userId: "u1" }, { kind: "member", userId: "org" });
    expect(emitMany).toHaveBeenCalledWith(m.prisma, [expect.objectContaining({ actor: { kind: "member", userId: "org" } })]);
  });
});

describe("updateTimeEntriesWhere", () => {
  it("updates the matching rows and emits updated with the new values", async () => {
    m.prisma.timeEntry.findMany
      .mockResolvedValueOnce([{ id: "t1" }])
      .mockResolvedValueOnce([entry({ hours: 3 })]);
    await updateTimeEntriesWhere({ userId: "u1", sourceEventId: "e1" }, { hours: 3 });
    expect(m.prisma.timeEntry.updateMany).toHaveBeenCalledWith({ where: { id: { in: ["t1"] } }, data: { hours: 3 } });
    expect(emitMany).toHaveBeenCalledExactlyOnceWith(m.prisma, [
      { type: "time_entry.updated", entityId: "t1", actor: owner, data: { ...view, hours: 3 } },
    ]);
  });

  it("writes and emits nothing when no row matches", async () => {
    m.prisma.timeEntry.findMany.mockResolvedValue([]);
    expect(await updateTimeEntriesWhere({ userId: "u1" }, { hours: 3 })).toEqual([]);
    expect(m.prisma.timeEntry.updateMany).not.toHaveBeenCalled();
    expect(emitMany).not.toHaveBeenCalled();
  });
});

describe("createTimeEntriesSkippingDuplicates", () => {
  const rows = [{ userId: "u1", source: "Meeting", date: DATE, hours: 1 }] as never;

  it("emits created only for the rows that were inserted", async () => {
    m.prisma.timeEntry.createManyAndReturn.mockResolvedValue([entry({ source: "Meeting", hours: 1 })]);
    await createTimeEntriesSkippingDuplicates(rows);
    expect(m.prisma.timeEntry.createManyAndReturn).toHaveBeenCalledWith({ data: rows, skipDuplicates: true });
    expect(emitMany).toHaveBeenCalledExactlyOnceWith(m.prisma, [
      { type: "time_entry.created", entityId: "t1", actor: owner, data: { ...view, source: "Meeting", hours: 1 } },
    ]);
  });

  it("does nothing for an empty batch", async () => {
    expect(await createTimeEntriesSkippingDuplicates([])).toEqual([]);
    expect(m.prisma.$transaction).not.toHaveBeenCalled();
  });

  it("emits nothing when the insert throws", async () => {
    m.prisma.timeEntry.createManyAndReturn.mockRejectedValue(new Error("db"));
    await expect(createTimeEntriesSkippingDuplicates(rows)).rejects.toThrow("db");
    expect(emitMany).not.toHaveBeenCalled();
  });
});
