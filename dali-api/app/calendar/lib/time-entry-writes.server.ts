import type { Prisma, TimeEntry } from "~/generated/prisma/client";
import { emit, emitMany, memberActor, withEventsTx, type ActorInput, type EventTx } from "~/lib/events/emit.server";

type EntryView = Pick<TimeEntry, "userId" | "source" | "date" | "hours" | "projectId">;

const view = (e: EntryView) => ({
  userId: e.userId,
  source: e.source,
  date: e.date.toISOString(),
  hours: e.hours,
  projectId: e.projectId,
});

const by = (e: Pick<TimeEntry, "userId">, actor?: ActorInput): ActorInput => actor ?? memberActor(e.userId);

export async function createTimeEntry(data: Prisma.TimeEntryUncheckedCreateInput, actor?: ActorInput, tx?: EventTx): Promise<TimeEntry> {
  return withEventsTx(tx, async (db) => {
    const entry = await db.timeEntry.create({ data });
    await emit(db, { type: "time_entry.created", entityId: entry.id, actor: by(entry, actor), data: view(entry) });
    return entry;
  });
}

export async function updateTimeEntryById(id: string, data: Prisma.TimeEntryUncheckedUpdateInput, actor?: ActorInput, tx?: EventTx): Promise<TimeEntry> {
  return withEventsTx(tx, async (db) => {
    const entry = await db.timeEntry.update({ where: { id }, data });
    await emit(db, { type: "time_entry.updated", entityId: entry.id, actor: by(entry, actor), data: view(entry) });
    return entry;
  });
}

export async function upsertTimeEntry(
  where: Prisma.TimeEntryWhereUniqueInput,
  create: Prisma.TimeEntryUncheckedCreateInput,
  update: Prisma.TimeEntryUncheckedUpdateInput,
  actor?: ActorInput,
  tx?: EventTx,
): Promise<TimeEntry> {
  return withEventsTx(tx, async (db) => {
    const existing = await db.timeEntry.findUnique({ where, select: { id: true } });
    const entry = await db.timeEntry.upsert({ where, create, update });
    if (existing) {
      await emit(db, { type: "time_entry.updated", entityId: entry.id, actor: by(entry, actor), data: view(entry) });
    } else {
      await emit(db, { type: "time_entry.created", entityId: entry.id, actor: by(entry, actor), data: view(entry) });
    }
    return entry;
  });
}

export async function deleteTimeEntryRow(entry: TimeEntry, actor?: ActorInput, tx?: EventTx): Promise<void> {
  await withEventsTx(tx, async (db) => {
    await db.timeEntry.delete({ where: { id: entry.id } });
    await emit(db, {
      type: "time_entry.deleted",
      entityId: entry.id,
      actor: by(entry, actor),
      data: { userId: entry.userId, source: entry.source },
    });
  });
}

export async function deleteTimeEntriesWhere(where: Prisma.TimeEntryWhereInput, actor?: ActorInput, tx?: EventTx): Promise<TimeEntry[]> {
  return withEventsTx(tx, async (db) => {
    const rows = await db.timeEntry.findMany({ where });
    if (rows.length === 0) return rows;
    await db.timeEntry.deleteMany({ where: { id: { in: rows.map((r) => r.id) } } });
    await emitMany(
      db,
      rows.map((r) => ({
        type: "time_entry.deleted" as const,
        entityId: r.id,
        actor: by(r, actor),
        data: { userId: r.userId, source: r.source },
      })),
    );
    return rows;
  });
}

export async function updateTimeEntriesWhere(
  where: Prisma.TimeEntryWhereInput,
  data: Prisma.TimeEntryUncheckedUpdateInput,
  actor?: ActorInput,
  tx?: EventTx,
): Promise<TimeEntry[]> {
  return withEventsTx(tx, async (db) => {
    const rows = await db.timeEntry.findMany({ where, select: { id: true } });
    if (rows.length === 0) return [];
    await db.timeEntry.updateMany({ where: { id: { in: rows.map((r) => r.id) } }, data });
    const updated = await db.timeEntry.findMany({ where: { id: { in: rows.map((r) => r.id) } } });
    await emitMany(
      db,
      updated.map((r) => ({
        type: "time_entry.updated" as const,
        entityId: r.id,
        actor: by(r, actor),
        data: view(r),
      })),
    );
    return updated;
  });
}

export async function createTimeEntriesSkippingDuplicates(
  data: Prisma.TimeEntryCreateManyInput[],
  actor?: ActorInput,
  tx?: EventTx,
): Promise<TimeEntry[]> {
  if (data.length === 0) return [];
  return withEventsTx(tx, async (db) => {
    const rows = await db.timeEntry.createManyAndReturn({ data, skipDuplicates: true });
    await emitMany(
      db,
      rows.map((r) => ({
        type: "time_entry.created" as const,
        entityId: r.id,
        actor: by(r, actor),
        data: view(r),
      })),
    );
    return rows;
  });
}

