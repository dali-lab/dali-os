import { describe, expect, it, vi } from "vitest";

vi.mock("~/lib/auth", () => ({
  requireProjectEditAccess: vi.fn(async () => ({ ok: true, auth: { user: { sub: "actor" } } })),
}));

import { prisma } from "~/lib/db.server";
import { makeProject, makeUser } from "~/lib/__tests__/integration-fixtures.docs";
import {
  createStory,
  EpicArchivedError,
  reorderStories,
  ReorderMismatchError,
  StoryMoveError,
  updateStory,
} from "../stories.server";
import { InvalidDependencyTargetError } from "../epics.server";
import { createTask, TaskCreateError } from "../task-create.server";
import { action as reorderEpicsAction } from "../../routes/api.projects.$id.epics.reorder";

async function seed() {
  const ada = await makeUser();
  const project = await makeProject();
  const epic = (title: string, position: number, extra: Record<string, unknown> = {}) =>
    prisma.epic.create({ data: { projectId: project.id, title, position, ...extra } });
  const story = (epicId: string, title: string, position: number, extra: Record<string, unknown> = {}) =>
    prisma.userStory.create({ data: { epicId, title, position, ...extra } });
  return { ada, project, epic, story };
}

describe("owners on user delete", () => {
  it("nulls the epic and story owner when the user is deleted", async () => {
    const { epic, story } = await seed();
    const owner = await makeUser("Grace", "Hopper");
    const e = await epic("E", 0, { ownerId: owner.id });
    const s = await story(e.id, "S", 0, { ownerId: owner.id });
    await prisma.user.delete({ where: { id: owner.id } });
    expect((await prisma.epic.findUniqueOrThrow({ where: { id: e.id } })).ownerId).toBeNull();
    expect((await prisma.userStory.findUniqueOrThrow({ where: { id: s.id } })).ownerId).toBeNull();
  });
});

describe("moving a story to another epic", () => {
  it("puts it last, moves its tasks and drops dependencies that now cross epics", async () => {
    const { ada, project, epic, story } = await seed();
    const from = await epic("From", 0);
    const to = await epic("To", 1);
    const moving = await story(from.id, "Moving", 0);
    const stayBehind = await story(from.id, "Behind", 1);
    const waiter = await story(from.id, "Waiter", 2);
    const alreadyThere = await story(to.id, "There", 3);
    await prisma.userStoryDependency.createMany({
      data: [
        { storyId: moving.id, dependsOnStoryId: stayBehind.id },
        { storyId: moving.id, dependsOnStoryId: alreadyThere.id },
        { storyId: waiter.id, dependsOnStoryId: moving.id },
        { storyId: waiter.id, dependsOnStoryId: stayBehind.id },
      ],
    });
    const tasks = await Promise.all(
      ["a", "b"].map((title) =>
        prisma.task.create({
          data: { projectId: project.id, title, epicId: from.id, storyId: moving.id, createdById: ada.id },
        }),
      ),
    );

    expect(
      await updateStory({ storyId: moving.id, projectId: project.id, fields: { epicId: to.id }, actorId: ada.id }),
    ).toEqual({ changed: true });

    const moved = await prisma.userStory.findUniqueOrThrow({ where: { id: moving.id } });
    expect(moved).toMatchObject({ epicId: to.id, position: 4 });
    const taskRows = await prisma.task.findMany({ where: { id: { in: tasks.map((t) => t.id) } } });
    expect(taskRows.map((t) => [t.epicId, t.storyId])).toEqual([
      [to.id, moving.id],
      [to.id, moving.id],
    ]);
    const deps = await prisma.userStoryDependency.findMany({ select: { storyId: true, dependsOnStoryId: true } });
    expect(deps).toHaveLength(2);
    expect(deps).toEqual(
      expect.arrayContaining([
        { storyId: moving.id, dependsOnStoryId: alreadyThere.id },
        { storyId: waiter.id, dependsOnStoryId: stayBehind.id },
      ]),
    );
    const event = await prisma.event.findFirst({ where: { type: "story.updated", entityId: moving.id } });
    expect(event?.data).toMatchObject({ fields: ["epicId"] });
  });

  it.each(["archived", "cross-project"] as const)("rejects a %s target and changes nothing", async (kind) => {
    const { ada, project, epic, story } = await seed();
    const from = await epic("From", 0);
    const target =
      kind === "archived"
        ? await epic("Old", 1, { archivedAt: new Date() })
        : await prisma.epic.create({ data: { projectId: (await makeProject("Other")).id, title: "Elsewhere" } });
    const s = await story(from.id, "S", 0);
    const t = await prisma.task.create({
      data: { projectId: project.id, title: "t", epicId: from.id, storyId: s.id, createdById: ada.id },
    });
    await expect(
      updateStory({ storyId: s.id, projectId: project.id, fields: { epicId: target.id }, actorId: ada.id }),
    ).rejects.toBeInstanceOf(StoryMoveError);
    expect((await prisma.userStory.findUniqueOrThrow({ where: { id: s.id } })).epicId).toBe(from.id);
    expect((await prisma.task.findUniqueOrThrow({ where: { id: t.id } })).epicId).toBe(from.id);
  });
});

describe("reorder with archived rows present", () => {
  it("reorders an epic's live stories and leaves the archived one alone", async () => {
    const { ada, project, epic, story } = await seed();
    const e = await epic("E", 0);
    const a = await story(e.id, "A", 0);
    const archived = await story(e.id, "Old", 1, { archivedAt: new Date() });
    const b = await story(e.id, "B", 2);

    await expect(
      reorderStories({ epicId: e.id, projectId: project.id, storyIds: [b.id, a.id, archived.id], actorId: ada.id }),
    ).rejects.toBeInstanceOf(ReorderMismatchError);

    await reorderStories({ epicId: e.id, projectId: project.id, storyIds: [b.id, a.id], actorId: ada.id });
    const rows = await prisma.userStory.findMany({ where: { epicId: e.id }, select: { id: true, position: true } });
    expect(Object.fromEntries(rows.map((r) => [r.id, r.position]))).toEqual({ [b.id]: 0, [a.id]: 1, [archived.id]: 1 });
    const event = await prisma.event.findFirst({ where: { type: "story.reordered", entityId: e.id } });
    expect(event?.data).toEqual({ projectId: project.id, storyIds: [b.id, a.id] });
  });

  it("reorders a project's live epics through the route while one is archived", async () => {
    const { project, epic } = await seed();
    const a = await epic("A", 0);
    const archived = await epic("Old", 1, { archivedAt: new Date() });
    const b = await epic("B", 2);
    const post = (epicIds: string[]) =>
      reorderEpicsAction({
        request: new Request("http://x", { method: "POST", body: JSON.stringify({ epicIds }) }),
        params: { id: project.id },
      } as never) as Promise<Response>;

    expect((await post([b.id, a.id, archived.id])).status).toBe(400);
    expect((await post([b.id, a.id])).status).toBe(200);
    const rows = await prisma.epic.findMany({ where: { projectId: project.id }, select: { id: true, position: true } });
    expect(Object.fromEntries(rows.map((r) => [r.id, r.position]))).toEqual({ [b.id]: 0, [a.id]: 1, [archived.id]: 1 });
  });
});

describe("archived parents on task create", () => {
  it("rejects an archived epic or story as the parent of a new task", async () => {
    const { ada, project, epic, story } = await seed();
    const live = await epic("Live", 0);
    const old = await epic("Old", 1, { archivedAt: new Date() });
    const oldStory = await story(live.id, "Old story", 0, { archivedAt: new Date() });
    const storyUnderOld = await story(old.id, "Under old", 0);
    const base = { projectId: project.id, actorId: ada.id, title: "T", status: "Backlog" };

    for (const parent of [{ epicId: old.id }, { storyId: oldStory.id }, { storyId: storyUnderOld.id }]) {
      const err = await createTask({ ...base, ...parent }).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(TaskCreateError);
      expect(err).toMatchObject({ status: 400 });
    }
    expect(await prisma.task.count({ where: { projectId: project.id } })).toBe(0);

    const created = await createTask({ ...base, epicId: live.id });
    expect((await prisma.task.findUniqueOrThrow({ where: { id: created.id } })).epicId).toBe(live.id);
  });
});

describe("story dependencies stay inside one epic", () => {
  it("rejects a dependency on a story in another epic and keeps the existing ones", async () => {
    const { ada, project, epic, story } = await seed();
    const a = await epic("A", 0);
    const b = await epic("B", 1);
    const s1 = await story(a.id, "One", 0);
    const s2 = await story(a.id, "Two", 1);
    const other = await story(b.id, "Other", 0);
    await updateStory({ storyId: s1.id, projectId: project.id, fields: {}, dependsOn: [s2.id], actorId: ada.id });
    await expect(
      updateStory({ storyId: s1.id, projectId: project.id, fields: {}, dependsOn: [s2.id, other.id], actorId: ada.id }),
    ).rejects.toBeInstanceOf(InvalidDependencyTargetError);
    const deps = await prisma.userStoryDependency.findMany({ where: { storyId: s1.id } });
    expect(deps.map((d) => d.dependsOnStoryId)).toEqual([s2.id]);
  });

  it("accepts dependencies in the destination epic when the story moves in the same call", async () => {
    const { ada, project, epic, story } = await seed();
    const a = await epic("A", 0);
    const b = await epic("B", 1);
    const moving = await story(a.id, "Moving", 0);
    const there = await story(b.id, "There", 0);
    await updateStory({
      storyId: moving.id,
      projectId: project.id,
      fields: { epicId: b.id },
      dependsOn: [there.id],
      actorId: ada.id,
    });
    const deps = await prisma.userStoryDependency.findMany({ where: { storyId: moving.id } });
    expect(deps.map((d) => d.dependsOnStoryId)).toEqual([there.id]);
  });
});

describe("stories under an archived epic", () => {
  it("refuses a new story and writes no row or event", async () => {
    const { ada, project, epic } = await seed();
    const old = await epic("Old", 0, { archivedAt: new Date() });
    await expect(
      createStory({ epicId: old.id, projectId: project.id, fields: { title: "New" }, actorId: ada.id }),
    ).rejects.toBeInstanceOf(EpicArchivedError);
    expect(await prisma.userStory.count({ where: { epicId: old.id } })).toBe(0);
    expect(await prisma.event.count({ where: { type: "story.created" } })).toBe(0);
  });
});

describe("owners who left the team", () => {
  it("keeps a stored owner who is no longer staffed when the same owner is sent again", async () => {
    const { ada, project, epic, story } = await seed();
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
    await prisma.projectAssignment.create({
      data: { userId: ada.id, projectId: project.id, termId: term.id, domainId: domain.id, level: "P2" },
    });
    const gone = await makeUser("Gone");
    const e = await epic("E", 0, { ownerId: gone.id });
    const s = await story(e.id, "S", 0, { ownerId: gone.id });
    await updateStory({ storyId: s.id, projectId: project.id, fields: { ownerId: gone.id, title: "Renamed" }, actorId: ada.id });
    expect((await prisma.userStory.findUniqueOrThrow({ where: { id: s.id } })).title).toBe("Renamed");
    await expect(
      updateStory({ storyId: s.id, projectId: project.id, fields: { ownerId: (await makeUser("New")).id }, actorId: ada.id }),
    ).rejects.toMatchObject({ message: "Owner must be on the project team." });
  });
});
