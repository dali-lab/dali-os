import { beforeEach, describe, expect, it, vi } from "vitest";

const flag = vi.hoisted(() => ({ on: true }));
vi.mock("~/lib/feature-flags.server", () => ({ isFeatureEnabledForEveryone: vi.fn(async () => flag.on) }));

import { prisma } from "~/lib/db.server";
import { makeProject, makeUser } from "~/lib/__tests__/integration-fixtures.docs";
import { runTermEndCleanup } from "~/jobs/term-end-cleanup.server";
import { undoAutoClose } from "~/projects/lib/task-attention.server";
import { jobFailures } from "~/lib/job-failures.server";

const DAY = 86_400_000;
const NOW = new Date("2026-12-01T12:00:00Z");
const ENDED = new Date("2026-11-20T00:00:00Z");
const run = () => runTermEndCleanup(NOW, Date.now() + 60_000, jobFailures("test"));

async function seed() {
  const term = await prisma.term.create({
    data: {
      code: "26F",
      year: 2026,
      season: "F",
      sortKey: 20264,
      startDate: new Date("2026-09-14T00:00:00Z"),
      endDate: new Date("2026-11-25T00:00:00Z"),
    },
  });
  const ada = await makeUser();
  const project = await makeProject();
  const task = (title: string, over: Record<string, unknown> = {}) =>
    prisma.task.create({
      data: { projectId: project.id, title, status: "Backlog", createdById: ada.id, ...over },
    });
  return { term, ada, project, task };
}

beforeEach(() => {
  flag.on = true;
});

describe("term-end cleanup", () => {
  it("leaves a finished epic planned to end after the term alone", async () => {
    const { project } = await seed();
    const later = await prisma.epic.create({
      data: { projectId: project.id, title: "Next term", statusOverride: "Done", endsAt: new Date("2027-01-20T00:00:00Z") },
    });
    await run();
    expect((await prisma.epic.findUniqueOrThrow({ where: { id: later.id } })).archivedAt).toBeNull();
  });


  it("closes backlog untouched through the term and leaves touched backlog and other statuses alone", async () => {
    const { term, task } = await seed();
    const stale = await task("Untouched", { activityAt: new Date(term.startDate.getTime() - 5 * DAY) });
    const touched = await task("Touched", { activityAt: new Date(term.startDate.getTime() + 5 * DAY) });
    const todo = await task("In flight", { status: "Todo", activityAt: new Date(term.startDate.getTime() - 5 * DAY) });

    const result = await run();

    expect(result.tasksClosed).toBe(1);
    const closed = await prisma.task.findUniqueOrThrow({ where: { id: stale.id } });
    expect(closed.status).toBe("Cancelled");
    expect(closed.autoClosedAt).toEqual(NOW);
    expect(closed.activityAt).toEqual(stale.activityAt);
    expect((await prisma.task.findUniqueOrThrow({ where: { id: touched.id } })).status).toBe("Backlog");
    expect((await prisma.task.findUniqueOrThrow({ where: { id: todo.id } })).status).toBe("Todo");
  });

  it("does nothing a second time", async () => {
    const { term, task, project } = await seed();
    await task("Untouched", { activityAt: new Date(term.startDate.getTime() - 5 * DAY) });
    const epic = await prisma.epic.create({ data: { projectId: project.id, title: "Done epic", statusOverride: "Done", endsAt: ENDED } });

    expect(await run()).toMatchObject({ tasksClosed: 1, epicsArchived: 1 });
    expect(await run()).toMatchObject({ tasksClosed: 0, epicsArchived: 0 });
    expect((await prisma.epic.findUniqueOrThrow({ where: { id: epic.id } })).archivedAt).toEqual(NOW);
  });

  it("archives finished epics as the system and leaves open ones", async () => {
    const { project } = await seed();
    const done = await prisma.epic.create({ data: { projectId: project.id, title: "Done", statusOverride: "Done", endsAt: ENDED } });
    const open = await prisma.epic.create({ data: { projectId: project.id, title: "Open", statusOverride: "InProgress", endsAt: ENDED } });

    await run();

    const archived = await prisma.epic.findUniqueOrThrow({ where: { id: done.id } });
    expect(archived.archivedAt).toEqual(NOW);
    expect(archived.archivedById).toBeNull();
    expect((await prisma.epic.findUniqueOrThrow({ where: { id: open.id } })).archivedAt).toBeNull();
  });

  it("changes nothing while the flag is off", async () => {
    const { term, task, project } = await seed();
    const stale = await task("Untouched", { activityAt: new Date(term.startDate.getTime() - 5 * DAY) });
    const epic = await prisma.epic.create({ data: { projectId: project.id, title: "Done", statusOverride: "Done", endsAt: ENDED } });
    flag.on = false;

    expect(await run()).toEqual({ epicsArchived: 0, tasksClosed: 0, truncated: false });
    expect((await prisma.task.findUniqueOrThrow({ where: { id: stale.id } })).status).toBe("Backlog");
    expect((await prisma.epic.findUniqueOrThrow({ where: { id: epic.id } })).archivedAt).toBeNull();
  });

  it("leaves paused projects alone", async () => {
    const { term, ada } = await seed();
    const paused = await prisma.project.create({ data: { name: "Paused", status: "Paused" } });
    const t = await prisma.task.create({
      data: {
        projectId: paused.id,
        title: "Parked",
        status: "Backlog",
        createdById: ada.id,
        activityAt: new Date(term.startDate.getTime() - 5 * DAY),
      },
    });
    await run();
    expect((await prisma.task.findUniqueOrThrow({ where: { id: t.id } })).status).toBe("Backlog");
  });

  it("round trips an undo, including after the auto-archive job got there first", async () => {
    const { term, task, ada } = await seed();
    const stale = await task("Untouched", { activityAt: new Date(term.startDate.getTime() - 5 * DAY) });
    await run();
    await prisma.task.update({ where: { id: stale.id }, data: { archivedAt: NOW } });

    await undoAutoClose({ taskId: stale.id, actorId: ada.id });

    const back = await prisma.task.findUniqueOrThrow({ where: { id: stale.id } });
    expect(back).toMatchObject({ status: "Backlog", autoClosedAt: null, archivedAt: null });
  });
});
