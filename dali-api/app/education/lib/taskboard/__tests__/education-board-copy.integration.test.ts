import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { prisma } from "~/lib/db.server";
import { makeUser } from "../../../../../integration/factories-misc";

const SQL = readFileSync(
  join(process.cwd(), "prisma/migrations/20261202100100_education_board_copy/migration.sql"),
  "utf8",
);
const STATEMENTS = SQL.split("\n")
  .filter((l) => !l.startsWith("--"))
  .join("\n")
  .split(/;\s*\n/)
  .map((s) => s.trim())
  .filter(Boolean);

async function runMigration() {
  for (const statement of STATEMENTS) await prisma.$executeRawUnsafe(statement);
}

async function seed() {
  const author = await makeUser();
  const assignee = await makeUser();
  const period = await prisma.educationPeriod.create({
    data: { name: "Fall 2026", shortName: "26F", kind: "Term", startDate: new Date("2026-09-13T00:00:00Z"), weekCount: 10 },
  });
  const base = { periodId: period.id, createdById: author.id };
  const make = (id: string, over: Record<string, unknown>) =>
    prisma.educationTask.create({ data: { id, title: id, week: 1, weekday: 0, ...base, ...over } });
  await make("t-backlog", { status: "Backlog", position: 2 });
  await make("t-todo", { status: "Todo", week: 3, weekday: 2, position: 1.5, assigneeIds: [assignee.id, "ghost-user"] });
  await make("t-doing", { status: "Doing", position: 0.5 });
  await make("t-todo-first", { status: "Todo", position: 0.25 });
  await make("t-done", { status: "Done", completedAt: new Date("2026-10-01T15:00:00Z"), description: "Wrap up" });
  await make("t-done-null", { status: "Done" });
  await prisma.educationMilestone.create({
    data: { periodId: period.id, name: "Kickoff", startWeek: 1, endWeek: 2 },
  });
  return { author, assignee };
}

describe("education board copy migration", () => {
  it("creates one hidden board with no sprints and copies every task keeping ids", async () => {
    const { author, assignee } = await seed();
    await runMigration();

    const boards = await prisma.project.findMany({ where: { kind: "EducationBoard" } });
    expect(boards).toHaveLength(1);
    expect(boards[0]).toMatchObject({ name: "Education", sprintAnchor: "None" });

    const tasks = await prisma.task.findMany({
      where: { projectId: boards[0]!.id },
      include: { assignees: true },
      orderBy: { id: "asc" },
    });
    const byId = new Map(tasks.map((t) => [t.id, t]));
    expect([...byId.keys()].sort()).toEqual(
      ["t-backlog", "t-done", "t-done-null", "t-doing", "t-todo", "t-todo-first"].sort(),
    );
    expect(byId.get("t-doing")!.status).toBe("InProgress");
    expect(byId.get("t-todo")!.status).toBe("Todo");
    expect(byId.get("t-backlog")!.status).toBe("Backlog");
    expect(byId.get("t-done")).toMatchObject({ status: "Done", description: "Wrap up", createdById: author.id });
    for (const t of tasks) {
      expect(t.sprintStartsOn).toBeNull();
      expect(t.offeringId).toBeNull();
      expect(t.dueAtDefault).toBe(false);
    }
  });

  it("turns week and weekday into a date at UTC midnight", async () => {
    await seed();
    await runMigration();
    const byId = new Map((await prisma.task.findMany({ where: { project: { kind: "EducationBoard" } } })).map((t) => [t.id, t]));
    expect(byId.get("t-backlog")!.dueAt?.toISOString()).toBe("2026-09-13T00:00:00.000Z");
    expect(byId.get("t-todo")!.dueAt?.toISOString()).toBe("2026-09-29T00:00:00.000Z");
  });

  it("orders each column by the old position", async () => {
    await seed();
    await runMigration();
    const todo = await prisma.task.findMany({
      where: { project: { kind: "EducationBoard" }, status: "Todo" },
      orderBy: { position: "asc" },
    });
    expect(todo.map((t) => [t.id, t.position])).toEqual([
      ["t-todo-first", 0],
      ["t-todo", 1],
    ]);
  });

  it("keeps explicit completion times and stamps a missing one from the last edit", async () => {
    await seed();
    await runMigration();
    const done = await prisma.task.findUnique({ where: { id: "t-done" } });
    expect(done!.completedAt?.toISOString()).toBe("2026-10-01T15:00:00.000Z");
    const noTime = await prisma.task.findUnique({ where: { id: "t-done-null" } });
    const old = await prisma.educationTask.findUnique({ where: { id: "t-done-null" } });
    expect(noTime!.completedAt?.getTime()).toBe(old!.updatedAt.getTime());
    const open = await prisma.task.findUnique({ where: { id: "t-doing" } });
    expect(open!.completedAt).toBeNull();
  });

  it("joins assignees against users and drops dangling ids", async () => {
    const { assignee } = await seed();
    await runMigration();
    const rows = await prisma.taskAssignee.findMany({ where: { taskId: "t-todo" } });
    expect(rows.map((r) => r.userId)).toEqual([assignee.id]);
  });

  it("does not convert milestones and leaves the old tables alone", async () => {
    await seed();
    await runMigration();
    expect(await prisma.educationMilestone.count()).toBe(1);
    expect(await prisma.educationTask.count()).toBe(6);
    expect(await prisma.epic.count()).toBe(0);
  });

  it("is a no-op when run again, even after edits to the copy", async () => {
    await seed();
    await runMigration();
    await prisma.task.update({ where: { id: "t-todo" }, data: { title: "Edited" } });
    await prisma.taskAssignee.deleteMany({ where: { taskId: "t-todo" } });
    await runMigration();
    expect(await prisma.project.count({ where: { kind: "EducationBoard" } })).toBe(1);
    expect(await prisma.task.count({ where: { project: { kind: "EducationBoard" } } })).toBe(6);
    expect((await prisma.task.findUnique({ where: { id: "t-todo" } }))!.title).toBe("Edited");
    expect(await prisma.taskAssignee.count({ where: { taskId: "t-todo" } })).toBe(0);
  });

  it("allows only one education board", async () => {
    await runMigration();
    await expect(
      prisma.project.create({ data: { name: "Second", kind: "EducationBoard" } }),
    ).rejects.toThrow();
  });
});
