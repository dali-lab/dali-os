import { prisma, Prisma } from "~/lib/db.server";
import { emit, memberActor, withEventsTx, type EventTx } from "~/lib/events/emit.server";
import { InvalidDependencyTargetError } from "./epics.server";
import type { ChecklistItem } from "./task-checklist";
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
};

type Ctx = { actorId: string; request?: Request };

export async function createStory(
  a: Ctx & { epicId: string; projectId: string; fields: StoryFields & { title: string }; position?: number },
  tx?: EventTx,
): Promise<{ id: string }> {
  let position = a.position;
  if (position === undefined) {
    const last = await prisma.userStory.findFirst({
      where: { epicId: a.epicId },
      orderBy: { position: "desc" },
      select: { position: true },
    });
    position = last ? last.position + 1 : 0;
  }
  const { statusOverride, ...rest } = a.fields;
  return withEventsTx(tx, async (db) => {
    const created = await db.userStory.create({
      data: { epicId: a.epicId, position, ...rest, ...(statusOverride ? { statusOverride } : {}) },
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
  const fieldNames: string[] = Object.keys(a.fields);
  if (a.checklist !== undefined) fieldNames.push("checklist");
  let depIds: string[] | undefined;
  if (a.dependsOn !== undefined) {
    depIds = [...new Set(a.dependsOn)].filter((x) => x && x !== a.storyId);
    if (depIds.length > 0) {
      const valid = await prisma.userStory.count({
        where: { id: { in: depIds }, epic: { projectId: a.projectId } },
      });
      if (valid !== depIds.length) throw new InvalidDependencyTargetError();
    }
    fieldNames.push("dependsOn");
  }
  if (fieldNames.length === 0) return { changed: false };

  await withEventsTx(tx, async (db) => {
    const data: Prisma.UserStoryUpdateInput = { ...a.fields };
    if (a.checklist !== undefined) {
      data.checklist = a.checklist.length > 0 ? a.checklist : Prisma.JsonNull;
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
