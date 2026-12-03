import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { prisma } from "~/lib/db.server";
import { makeProject, makeUser } from "~/lib/__tests__/integration-fixtures.docs";
import type { TaskStatus } from "~/generated/prisma/client";

const migration = readFileSync(join(process.cwd(), "prisma/migrations/20261201120000_product_tracking/migration.sql"), "utf8");
const backfill = migration
  .slice(migration.indexOf('UPDATE "Epic" SET "statusOverride"'), migration.indexOf("CREATE FUNCTION"))
  .split(/;\s*\n/)
  .map((s) => s.replace(/^(\s*--.*\n)+/gm, "").trim())
  .filter(Boolean);

async function seed() {
  const ada = await makeUser();
  const project = await makeProject();
  const task = (status: TaskStatus, extra: Record<string, unknown> = {}) =>
    prisma.task.create({ data: { projectId: project.id, title: "t", status, createdById: ada.id, ...extra } });
  return { ada, project, task };
}

describe("Task_completed_at trigger", () => {
  it("stamps completedAt when a task is inserted as Done", async () => {
    const { task } = await seed();
    expect((await task("Done")).completedAt).toBeInstanceOf(Date);
    expect((await task("Todo")).completedAt).toBeNull();
  });

  it("keeps an explicit completedAt on insert", async () => {
    const { task } = await seed();
    const at = new Date("2026-03-04T05:06:07Z");
    expect((await task("Done", { completedAt: at })).completedAt).toEqual(at);
  });

  it("sets it entering Done and clears it leaving Done, including raw SQL writers", async () => {
    const { task } = await seed();
    const t = await task("InReview");
    await prisma.task.update({ where: { id: t.id }, data: { status: "Done" } });
    expect((await prisma.task.findUniqueOrThrow({ where: { id: t.id } })).completedAt).toBeInstanceOf(Date);

    await prisma.$executeRaw`UPDATE "Task" SET "status" = 'Todo' WHERE "id" = ${t.id}`;
    expect((await prisma.task.findUniqueOrThrow({ where: { id: t.id } })).completedAt).toBeNull();

    await prisma.$executeRaw`UPDATE "Task" SET "status" = 'Done' WHERE "id" = ${t.id}`;
    expect((await prisma.task.findUniqueOrThrow({ where: { id: t.id } })).completedAt).toBeInstanceOf(Date);
  });

  it("does not move completedAt on edits that leave status alone", async () => {
    const { task } = await seed();
    const t = await task("Done", { completedAt: new Date("2026-03-04T00:00:00Z") });
    await prisma.task.update({ where: { id: t.id }, data: { status: "Done", title: "renamed" } });
    expect((await prisma.task.findUniqueOrThrow({ where: { id: t.id } })).completedAt).toEqual(new Date("2026-03-04T00:00:00Z"));
  });

  it("keeps a completedAt set in the same update as the status change", async () => {
    const { task } = await seed();
    const t = await task("Todo");
    const at = new Date("2026-02-02T00:00:00Z");
    await prisma.task.update({ where: { id: t.id }, data: { status: "Done", completedAt: at } });
    expect((await prisma.task.findUniqueOrThrow({ where: { id: t.id } })).completedAt).toEqual(at);
  });

  it("still writes TaskStatusChange rows with the same shape", async () => {
    const { task } = await seed();
    const t = await task("Todo");
    await prisma.task.update({ where: { id: t.id }, data: { status: "Done" } });
    const rows = await prisma.taskStatusChange.findMany({ where: { taskId: t.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ fromStatus: "Todo", toStatus: "Done", projectId: t.projectId });
  });
});

describe("product tracking migration backfill", () => {
  async function run() {
    for (const sql of backfill) await prisma.$executeRawUnsafe(sql);
  }

  it("has statements to run", () => {
    expect(backfill).toHaveLength(4);
  });

  it("overrides only deliberate terminal epic and story statuses", async () => {
    const { project, task } = await seed();
    const epic = (status: "Open" | "Done" | "Cancelled") => prisma.epic.create({ data: { projectId: project.id, title: "e", status } });
    const story = (epicId: string, status: "Todo" | "Done") => prisma.userStory.create({ data: { epicId, title: "s", status } });

    const cancelled = await epic("Cancelled");
    const doneWithOpen = await epic("Done");
    const doneAllDone = await epic("Done");
    const open = await epic("Open");
    const doneWithOpenViaStory = await epic("Done");
    const openStory = await story(doneWithOpenViaStory.id, "Done");
    const doneStoryOpenTask = await story(open.id, "Done");
    const doneStoryDoneTask = await story(open.id, "Done");

    await task("Todo", { epicId: doneWithOpen.id });
    await task("Done", { epicId: doneAllDone.id });
    await task("InProgress", { storyId: openStory.id });
    await task("Todo", { storyId: doneStoryOpenTask.id });
    await task("Cancelled", { storyId: doneStoryDoneTask.id });
    await run();

    const override = async (id: string) => (await prisma.epic.findUniqueOrThrow({ where: { id } })).statusOverride;
    expect(await override(cancelled.id)).toBe("Cancelled");
    expect(await override(doneWithOpen.id)).toBe("Done");
    expect(await override(doneWithOpenViaStory.id)).toBe("Done");
    expect(await override(doneAllDone.id)).toBeNull();
    expect(await override(open.id)).toBeNull();

    const sOverride = async (id: string) => (await prisma.userStory.findUniqueOrThrow({ where: { id } })).statusOverride;
    expect(await sOverride(doneStoryOpenTask.id)).toBe("Done");
    expect(await sOverride(doneStoryDoneTask.id)).toBeNull();
  });

  it("backfills completedAt from the latest move to Done, else updatedAt", async () => {
    const { task } = await seed();
    const withHistory = await task("Done");
    const withoutHistory = await task("Done");
    const open = await task("Todo");
    await prisma.$executeRaw`UPDATE "Task" SET "completedAt" = NULL`;
    const earlier = new Date("2026-01-01T00:00:00Z");
    const later = new Date("2026-02-01T00:00:00Z");
    for (const changedAt of [earlier, later]) {
      await prisma.taskStatusChange.create({
        data: { taskId: withHistory.id, projectId: withHistory.projectId, fromStatus: "InReview", toStatus: "Done", changedAt },
      });
    }
    await run();

    const get = (id: string) => prisma.task.findUniqueOrThrow({ where: { id } });
    expect((await get(withHistory.id)).completedAt).toEqual(later);
    expect((await get(withoutHistory.id)).completedAt).toEqual((await get(withoutHistory.id)).updatedAt);
    expect((await get(open.id)).completedAt).toBeNull();
  });
});
