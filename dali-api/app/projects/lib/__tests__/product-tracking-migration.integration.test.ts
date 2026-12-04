import { describe, expect, it } from "vitest";
import { prisma } from "~/lib/db.server";
import { makeProject, makeUser } from "~/lib/__tests__/integration-fixtures.docs";
import type { TaskStatus } from "~/generated/prisma/client";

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
