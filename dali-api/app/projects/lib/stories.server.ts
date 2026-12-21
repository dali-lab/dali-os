import { prisma, Prisma } from "~/lib/db.server";
import { emit, memberActor, withEventsTx, type EventTx } from "~/lib/events/emit.server";
import { archivedByData, InvalidDependencyTargetError } from "./epics.server";
import { assertOwnerOnTeam } from "./project-team.server";
import type { ChecklistItem } from "./task-checklist";
import { appendAcceptanceCriteria, readStoryChecklist } from "./story-acceptance";
import type { TaskStatus } from "./task-board";

export const STORY_PRIORITIES = ["Must", "Should", "Could", "Wont"] as const;
export type StoryPriority = (typeof STORY_PRIORITIES)[number];

export function isStoryPriority(x: unknown): x is StoryPriority {
  return typeof x === "string" && (STORY_PRIORITIES as readonly string[]).includes(x);
}

export function normStoryText(v: string | null | undefined): string | null {
  const t = (v ?? "").trim();
  return t === "" ? null : t;
}

export function parseStoryDay(v: string): Date | null {
  const d = new Date(`${v.slice(0, 10)}T00:00:00.000Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export type StoryFields = {
  title?: string;
  notes?: string | null;
  startsAt?: Date | null;
  endsAt?: Date | null;
  successMetric?: string | null;
  acceptanceCriteria?: string | null;
  category?: string | null;
  priority?: StoryPriority | null;
  statusOverride?: TaskStatus | null;
  ownerId?: string | null;
  archivedAt?: Date | null;
  epicId?: string;
};

type Ctx = { actorId: string; request?: Request };

export class StoryMoveError extends Error {
  constructor() {
    super("Choose an epic in this project that is not archived.");
    this.name = "StoryMoveError";
  }
}

export class EpicArchivedError extends Error {
  constructor() {
    super("Epic is archived");
    this.name = "EpicArchivedError";
  }
}

export class ReorderMismatchError extends Error {
  constructor() {
    super("ids must match the epic's current stories");
    this.name = "ReorderMismatchError";
  }
}

async function lastStoryPosition(epicId: string): Promise<number> {
  const last = await prisma.userStory.findFirst({
    where: { epicId },
    orderBy: { position: "desc" },
    select: { position: true },
  });
  return last ? last.position + 1 : 0;
}

async function planStoryMove(a: { currentEpicId: string | undefined; projectId: string; epicId: string }) {
  if (a.currentEpicId === a.epicId) return null;
  const target = await prisma.epic.findUnique({ where: { id: a.epicId }, select: { projectId: true, archivedAt: true } });
  if (!target || target.projectId !== a.projectId || target.archivedAt) throw new StoryMoveError();
  return { epicId: a.epicId, position: await lastStoryPosition(a.epicId) };
}

export async function createStory(
  a: Ctx & {
    epicId: string;
    projectId: string;
    fields: StoryFields & { title: string };
    checklist?: unknown;
    position?: number;
  },
  tx?: EventTx,
): Promise<{ id: string }> {
  const position = a.position ?? (await lastStoryPosition(a.epicId));
  const { statusOverride, acceptanceCriteria, epicId: _epicId, ...rest } = a.fields;
  const checklist = appendAcceptanceCriteria(a.checklist, acceptanceCriteria);
  return withEventsTx(tx, async (db) => {
    const epic = await db.epic.findUnique({ where: { id: a.epicId }, select: { archivedAt: true } });
    if (epic?.archivedAt) throw new EpicArchivedError();
    const created = await db.userStory.create({
      data: {
        epicId: a.epicId,
        position,
        ...rest,
        ...(statusOverride ? { statusOverride } : {}),
        ...(checklist.length > 0 ? { checklist } : {}),
      },
      select: { id: true },
    });
    await emit(db, {
      type: "story.created",
      entityId: created.id,
      actor: memberActor(a.actorId),
      data: { projectId: a.projectId, epicId: a.epicId },
      request: a.request,
    });
    return created;
  });
}

export async function updateStory(
  a: Ctx & {
    storyId: string;
    projectId: string;
    fields: StoryFields;
    checklist?: ChecklistItem[];
    dependsOn?: string[];
  },
  tx?: EventTx,
): Promise<{ changed: boolean }> {
  const { acceptanceCriteria, epicId: moveTo, ...fields } = a.fields;
  const current = await prisma.userStory.findUnique({
    where: { id: a.storyId },
    select: { epicId: true, ownerId: true, checklist: true },
  });
  await assertOwnerOnTeam(a.projectId, fields.ownerId, { request: a.request, currentOwnerId: current?.ownerId });
  const move =
    moveTo === undefined
      ? null
      : await planStoryMove({ currentEpicId: current?.epicId, projectId: a.projectId, epicId: moveTo });
  let checklist: ChecklistItem[] | undefined = a.checklist;
  if (acceptanceCriteria) {
    const base = a.checklist ?? current?.checklist;
    const merged = appendAcceptanceCriteria(base, acceptanceCriteria);
    if (merged.length > readStoryChecklist(base).length) checklist = merged;
  }
  const fieldNames: string[] = Object.keys(fields);
  if (move) fieldNames.push("epicId");
  if (checklist !== undefined) fieldNames.push("checklist");
  let depIds: string[] | undefined;
  if (a.dependsOn !== undefined) {
    depIds = [...new Set(a.dependsOn)].filter((x) => x && x !== a.storyId);
    if (depIds.length > 0) {
      const valid = await prisma.userStory.count({
        where: { id: { in: depIds }, epicId: move?.epicId ?? current?.epicId ?? "" },
      });
      if (valid !== depIds.length) throw new InvalidDependencyTargetError();
    }
    fieldNames.push("dependsOn");
  }
  if (fieldNames.length === 0) return { changed: false };

  await withEventsTx(tx, async (db) => {
    const data: Prisma.UserStoryUncheckedUpdateInput = {
      ...fields,
      ...archivedByData(fields, a.actorId),
      ...(move ?? {}),
    };
    if (checklist !== undefined) {
      data.checklist = checklist.length > 0 ? checklist : Prisma.JsonNull;
    }
    if (Object.keys(data).length > 0) {
      await db.userStory.update({ where: { id: a.storyId }, data });
    }
    if (depIds !== undefined) {
      await db.userStoryDependency.deleteMany({ where: { storyId: a.storyId } });
      if (depIds.length > 0) {
        await db.userStoryDependency.createMany({
          data: depIds.map((dependsOnStoryId) => ({ storyId: a.storyId, dependsOnStoryId })),
        });
      }
    }
    if (move) {
      await db.task.updateMany({ where: { storyId: a.storyId }, data: { epicId: move.epicId } });
      await db.userStoryDependency.deleteMany({
        where: {
          OR: [
            { storyId: a.storyId, dependsOnStory: { epicId: { not: move.epicId } } },
            { dependsOnStoryId: a.storyId, story: { epicId: { not: move.epicId } } },
          ],
        },
      });
    }
    await emit(db, {
      type: "story.updated",
      entityId: a.storyId,
      actor: memberActor(a.actorId),
      data: { projectId: a.projectId, fields: fieldNames },
      request: a.request,
    });
  });
  return { changed: true };
}

export async function reorderStories(
  a: Ctx & { epicId: string; projectId: string; storyIds: string[] },
  tx?: EventTx,
): Promise<void> {
  const existing = await prisma.userStory.findMany({
    where: { epicId: a.epicId, archivedAt: null },
    select: { id: true },
  });
  const submitted = new Set(a.storyIds);
  if (
    submitted.size !== a.storyIds.length ||
    submitted.size !== existing.length ||
    existing.some((s) => !submitted.has(s.id))
  ) {
    throw new ReorderMismatchError();
  }
  await withEventsTx(tx, async (db) => {
    for (const [index, id] of a.storyIds.entries()) {
      await db.userStory.update({ where: { id }, data: { position: index } });
    }
    await emit(db, {
      type: "story.reordered",
      entityId: a.epicId,
      actor: memberActor(a.actorId),
      data: { projectId: a.projectId, storyIds: a.storyIds },
      request: a.request,
    });
  });
}

export async function deleteStory(
  a: Ctx & { storyId: string; projectId: string },
  tx?: EventTx,
): Promise<void> {
  await withEventsTx(tx, async (db) => {
    await db.task.updateMany({ where: { storyId: a.storyId }, data: { storyId: null } });
    await db.userStory.delete({ where: { id: a.storyId } });
    await emit(db, {
      type: "story.deleted",
      entityId: a.storyId,
      actor: memberActor(a.actorId),
      data: { projectId: a.projectId },
      request: a.request,
    });
  });
}
