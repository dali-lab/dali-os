import { describe, expect, it } from "vitest";

import { prisma } from "~/lib/db.server";
import { makeProject, makeUser } from "~/lib/__tests__/integration-fixtures.docs";
import { InvalidDependencyTargetError, updateEpic } from "../epics.server";
import { TaskUpdateError, updateTask } from "../task-update.server";

async function seed() {
  const ada = await makeUser();
  const project = await makeProject("Trail map");
  const other = await makeProject("Other");
  const task = (projectId: string, title: string) =>
    prisma.task.create({ data: { projectId, title, createdById: ada.id, status: "Todo", position: 0 } });
  const epic = (projectId: string, title: string, position = 0) =>
    prisma.epic.create({ data: { projectId, title, position } });
  return { ada, project, other, task, epic };
}

const taskDeps = async (taskId: string) =>
  (await prisma.taskDependency.findMany({ where: { taskId }, orderBy: { dependsOnTaskId: "asc" } })).map((d) => d.dependsOnTaskId).sort();
const epicDeps = async (epicId: string) => (await prisma.epicDependency.findMany({ where: { epicId } })).map((d) => d.dependsOnEpicId).sort();

describe("task dependency writes", () => {
  it("replaces the set, drops a self link and keeps the old set when a target is rejected", async () => {
    const { ada, project, other, task } = await seed();
    const [t, a, b, c] = await Promise.all([task(project.id, "T"), task(project.id, "A"), task(project.id, "B"), task(project.id, "C")]);
    const foreign = await task(other.id, "Foreign");

    await updateTask({ taskId: t.id, actorId: ada.id, patch: { dependsOnTaskIds: [a.id, b.id, t.id] } });
    expect(await taskDeps(t.id)).toEqual([a.id, b.id].sort());

    await updateTask({ taskId: t.id, actorId: ada.id, patch: { dependsOnTaskIds: [c.id] } });
    expect(await taskDeps(t.id)).toEqual([c.id]);

    await expect(updateTask({ taskId: t.id, actorId: ada.id, patch: { dependsOnTaskIds: [a.id, foreign.id] } })).rejects.toBeInstanceOf(TaskUpdateError);
    expect(await taskDeps(t.id)).toEqual([c.id]);

    await updateTask({ taskId: t.id, actorId: ada.id, patch: { dependsOnTaskIds: [] } });
    expect(await taskDeps(t.id)).toEqual([]);
  });

  it("removes the edges when either task is deleted", async () => {
    const { ada, project, task } = await seed();
    const [t, a] = await Promise.all([task(project.id, "T"), task(project.id, "A")]);
    await updateTask({ taskId: t.id, actorId: ada.id, patch: { dependsOnTaskIds: [a.id] } });
    await prisma.task.delete({ where: { id: a.id } });
    expect(await taskDeps(t.id)).toEqual([]);
    expect(await prisma.task.findUnique({ where: { id: t.id } })).not.toBeNull();
  });
});

describe("epic dependency writes", () => {
  it("replaces the set, drops a self link and rejects another project's epic without changing the set", async () => {
    const { ada, project, other, epic } = await seed();
    const [e, a, b] = await Promise.all([epic(project.id, "E", 0), epic(project.id, "A", 1), epic(project.id, "B", 2)]);
    const foreign = await epic(other.id, "Foreign");

    await updateEpic({ epicId: e.id, projectId: project.id, fields: {}, dependsOn: [a.id, e.id], actorId: ada.id });
    expect(await epicDeps(e.id)).toEqual([a.id]);

    await updateEpic({ epicId: e.id, projectId: project.id, fields: {}, dependsOn: [b.id], actorId: ada.id });
    expect(await epicDeps(e.id)).toEqual([b.id]);

    await expect(updateEpic({ epicId: e.id, projectId: project.id, fields: {}, dependsOn: [a.id, foreign.id], actorId: ada.id })).rejects.toBeInstanceOf(
      InvalidDependencyTargetError,
    );
    expect(await epicDeps(e.id)).toEqual([b.id]);
  });

  it("removes the edges when the blocking epic is deleted", async () => {
    const { ada, project, epic } = await seed();
    const [e, a] = await Promise.all([epic(project.id, "E", 0), epic(project.id, "A", 1)]);
    await updateEpic({ epicId: e.id, projectId: project.id, fields: {}, dependsOn: [a.id], actorId: ada.id });
    await prisma.epic.delete({ where: { id: a.id } });
    expect(await epicDeps(e.id)).toEqual([]);
  });
});
