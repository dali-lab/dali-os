import { describe, expect, it, vi } from "vitest";

const coreIds = vi.hoisted(() => ({ value: [] as string[] }));
vi.mock("~/lib/core-members.server", () => ({
  listActiveCoreMembers: vi.fn(async () => coreIds.value.map((userId) => ({ userId, name: userId, photoUrl: null }))),
}));

import { prisma } from "~/lib/db.server";
import { makeProject, makeUser } from "~/lib/__tests__/integration-fixtures.docs";
import { createTask, TaskCreateError } from "../task-create.server";
import { TaskUpdateError, updateTask } from "../task-update.server";
import { moveTask } from "../task-status.server";

const assigneesOf = async (taskId: string) =>
  (await prisma.taskAssignee.findMany({ where: { taskId }, select: { userId: true } })).map((r) => r.userId).sort();

async function standardBoard() {
  const term = await prisma.term.create({
    data: {
      code: "20F",
      year: 2020,
      season: "F",
      sortKey: 20204,
      startDate: new Date("2020-09-01T00:00:00Z"),
      endDate: new Date("2020-12-01T00:00:00Z"),
    },
  });
  const domain = await prisma.domain.create({ data: { name: "Engineering", code: "eng", displayName: "Engineering" } });
  const project = await makeProject();
  const staff = async (first: string) => {
    const u = await makeUser(first);
    const row = await prisma.projectAssignment.create({
      data: { userId: u.id, projectId: project.id, termId: term.id, domainId: domain.id, level: "P2" },
    });
    return { user: u, assignmentId: row.id };
  };
  const [lead, dev] = await Promise.all([staff("Lead"), staff("Dev")]);
  const outsider = await makeUser("Out", "Sider");
  return { project, lead, dev, outsider };
}

describe("assignees must be on the project team", () => {
  it("rejects creating a task with an off-team assignee and writes nothing", async () => {
    const { project, lead, outsider } = await standardBoard();
    const err = await createTask({
      projectId: project.id,
      actorId: lead.user.id,
      title: "Ship it",
      status: "Todo",
      assigneeUserIds: [lead.user.id, outsider.id],
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(TaskCreateError);
    expect(err).toMatchObject({ status: 400, message: "Assignees must be on the project team." });
    expect(await prisma.task.count({ where: { projectId: project.id } })).toBe(0);
    expect(await prisma.event.count({ where: { type: "task.created" } })).toBe(0);
  });

  it("rejects adding an off-team person on update, keeps someone who left the team, and always allows removal", async () => {
    const { project, lead, dev, outsider } = await standardBoard();
    const { id: taskId } = await createTask({
      projectId: project.id,
      actorId: lead.user.id,
      title: "Ship it",
      status: "Todo",
      assigneeUserIds: [dev.user.id],
    });

    const err = await updateTask({
      taskId,
      actorId: lead.user.id,
      patch: { title: "Renamed", assigneeUserIds: [dev.user.id, outsider.id] },
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(TaskUpdateError);
    expect(err).toMatchObject({ status: 400, message: "Assignees must be on the project team." });
    expect(await assigneesOf(taskId)).toEqual([dev.user.id]);
    expect((await prisma.task.findUniqueOrThrow({ where: { id: taskId } })).title).toBe("Ship it");

    await prisma.projectAssignment.delete({ where: { id: dev.assignmentId } });
    await updateTask({ taskId, actorId: lead.user.id, patch: { assigneeUserIds: [dev.user.id, lead.user.id] } });
    expect(await assigneesOf(taskId)).toEqual([dev.user.id, lead.user.id].sort());

    await updateTask({ taskId, actorId: lead.user.id, patch: { assigneeUserIds: [] } });
    expect(await assigneesOf(taskId)).toEqual([]);
  });
});

describe("auto-assign on the outreach board", () => {
  it("assigns a Core mover, and still moves the card without assigning someone off the Core team", async () => {
    const core = await makeUser("Core");
    const admin = await makeUser("Admin");
    coreIds.value = [core.id];
    const project = await prisma.project.create({ data: { name: "Alumni outreach", kind: "AlumniOutreach" } });
    const card = (title: string) =>
      prisma.task.create({ data: { projectId: project.id, title, status: "Todo", createdById: core.id } });

    const mine = await card("Ask Grace");
    const moved = await moveTask({ taskId: mine.id, actorId: core.id, status: "InProgress" });
    expect(moved.autoAssignedUserId).toBe(core.id);
    expect(await assigneesOf(mine.id)).toEqual([core.id]);

    const other = await card("Ask Alan");
    const byAdmin = await moveTask({ taskId: other.id, actorId: admin.id, status: "InProgress" });
    expect(byAdmin.autoAssignedUserId).toBeNull();
    expect((await prisma.task.findUniqueOrThrow({ where: { id: other.id } })).status).toBe("InProgress");
    expect(await assigneesOf(other.id)).toEqual([]);
  });
});

describe("who counts as the team", () => {
  it("lets an admin be assigned on the Core board", async () => {
    const core = await makeUser("Core");
    const admin = await makeUser("Admin");
    coreIds.value = [core.id];
    await prisma.adminMembership.create({ data: { userId: admin.id } });
    const project = await prisma.project.create({ data: { name: "Core", kind: "CoreBoard" } });
    const { id } = await createTask({
      projectId: project.id,
      actorId: core.id,
      title: "Plan retreat",
      status: "Todo",
      assigneeUserIds: [admin.id],
    });
    expect(await assigneesOf(id)).toEqual([admin.id]);
  });

  it("accepts anyone on a project nobody is staffed on", async () => {
    const project = await makeProject();
    const anyone = await makeUser("Any");
    const { id } = await createTask({
      projectId: project.id,
      actorId: anyone.id,
      title: "Kickoff",
      status: "Todo",
      assigneeUserIds: [anyone.id],
    });
    expect(await assigneesOf(id)).toEqual([anyone.id]);
  });

  it("drops off-team assignees for system flows that ask to skip them", async () => {
    const { project, lead, outsider } = await standardBoard();
    const { id } = await createTask({
      projectId: project.id,
      actorId: lead.user.id,
      title: "From the meeting",
      status: "Todo",
      assigneeUserIds: [lead.user.id, outsider.id],
      offTeam: "skip",
    });
    expect(await assigneesOf(id)).toEqual([lead.user.id]);
  });
});
