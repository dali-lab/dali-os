import { beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ sub: "" }));

vi.mock("~/lib/auth", () => ({
  requireProjectEditAccess: vi.fn(async () => ({ ok: true, auth: { user: { sub: session.sub } } })),
  requireLabMemberSession: vi.fn(async () => ({ ok: true, auth: { user: { sub: session.sub } } })),
}));
vi.mock("~/projects/lib/board-access.server", () => ({ canReadBoardProject: vi.fn(async () => true) }));
vi.mock("~/mcp/tools/access", () => ({ canEditProject: vi.fn(async () => true) }));

import { prisma } from "~/lib/db.server";
import { makeProject, makeUser } from "~/lib/__tests__/integration-fixtures.docs";
import { updateEpic } from "../epics.server";
import { updateStory } from "../stories.server";
import { runUpdateEpic } from "~/mcp/tools/update-epic";
import { runUpdateStory } from "~/mcp/tools/update-story";
import { action as epicAction, loader as epicLoader } from "../../routes/api.epics.$id";
import { action as storyAction, loader as storyLoader } from "../../routes/api.stories.$id";

async function seed() {
  const grace = await makeUser("Grace", "Hopper");
  const project = await makeProject();
  const epic = await prisma.epic.create({ data: { projectId: project.id, title: "E", position: 0 } });
  const story = await prisma.userStory.create({ data: { epicId: epic.id, title: "S", position: 0 } });
  session.sub = grace.id;
  return { grace, project, epic, story };
}

const epicRow = (id: string) => prisma.epic.findUniqueOrThrow({ where: { id } });
const storyRow = (id: string) => prisma.userStory.findUniqueOrThrow({ where: { id } });

function post(body: unknown) {
  return new Request("http://localhost/x", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  session.sub = "";
});

describe("updateEpic and updateStory", () => {
  it("records who archived an epic and clears it on restore", async () => {
    const { grace, project, epic } = await seed();
    await updateEpic({ epicId: epic.id, projectId: project.id, fields: { archivedAt: new Date() }, actorId: grace.id });
    expect(await epicRow(epic.id)).toMatchObject({ archivedById: grace.id, archivedAt: expect.any(Date) });

    await updateEpic({ epicId: epic.id, projectId: project.id, fields: { archivedAt: null }, actorId: grace.id });
    expect(await epicRow(epic.id)).toMatchObject({ archivedById: null, archivedAt: null });
  });

  it("leaves archivedById alone when other fields change", async () => {
    const { grace, project, epic } = await seed();
    const other = await makeUser("Ada", "Lovelace");
    await prisma.epic.update({ where: { id: epic.id }, data: { archivedAt: new Date(), archivedById: other.id } });
    await updateEpic({ epicId: epic.id, projectId: project.id, fields: { title: "Renamed" }, actorId: grace.id });
    expect((await epicRow(epic.id)).archivedById).toBe(other.id);
  });

  it("records who archived a story and clears it on restore", async () => {
    const { grace, project, story } = await seed();
    await updateStory({ storyId: story.id, projectId: project.id, fields: { archivedAt: new Date() }, actorId: grace.id });
    expect(await storyRow(story.id)).toMatchObject({ archivedById: grace.id, archivedAt: expect.any(Date) });

    await updateStory({ storyId: story.id, projectId: project.id, fields: { archivedAt: null }, actorId: grace.id });
    expect(await storyRow(story.id)).toMatchObject({ archivedById: null, archivedAt: null });
  });

  it("sets archivedById to null when the archiving user is deleted", async () => {
    const { grace, project, epic, story } = await seed();
    await updateEpic({ epicId: epic.id, projectId: project.id, fields: { archivedAt: new Date() }, actorId: grace.id });
    await updateStory({ storyId: story.id, projectId: project.id, fields: { archivedAt: new Date() }, actorId: grace.id });
    await prisma.user.delete({ where: { id: grace.id } });
    expect(await epicRow(epic.id)).toMatchObject({ archivedById: null, archivedAt: expect.any(Date) });
    expect(await storyRow(story.id)).toMatchObject({ archivedById: null, archivedAt: expect.any(Date) });
  });
});

describe("routes", () => {
  it("archives an epic through POST and returns archivedBy from GET, then null after restore", async () => {
    const { grace, epic } = await seed();
    const get = async () =>
      (await (
        (await epicLoader({ request: new Request("http://localhost/x"), params: { id: epic.id } } as never)) as Response
      ).json()) as { archivedBy: unknown; archivedAt: string | null };

    expect((await get()).archivedBy).toBeNull();
    expect(((await epicAction({ request: post({ archived: true }), params: { id: epic.id } } as never)) as Response).status).toBe(200);
    expect((await epicRow(epic.id)).archivedById).toBe(grace.id);
    expect(await get()).toMatchObject({ archivedBy: { id: grace.id, name: "Grace Hopper" }, archivedAt: expect.any(String) });

    await epicAction({ request: post({ archived: false }), params: { id: epic.id } } as never);
    expect(await get()).toMatchObject({ archivedBy: null, archivedAt: null });
  });

  it("archives a story through POST and returns archivedBy from GET, then null after restore", async () => {
    const { grace, story } = await seed();
    const get = async () =>
      (await (
        (await storyLoader({ request: new Request("http://localhost/x"), params: { id: story.id } } as never)) as Response
      ).json()) as { archivedBy: unknown; archivedAt: string | null };

    expect((await get()).archivedBy).toBeNull();
    expect(((await storyAction({ request: post({ archived: true }), params: { id: story.id } } as never)) as Response).status).toBe(200);
    expect((await storyRow(story.id)).archivedById).toBe(grace.id);
    expect(await get()).toMatchObject({ archivedBy: { id: grace.id, name: "Grace Hopper" } });

    await storyAction({ request: post({ archived: false }), params: { id: story.id } } as never);
    expect(await get()).toMatchObject({ archivedBy: null, archivedAt: null });
  });
});

describe("MCP tools", () => {
  it("update-epic records the caller as the archiver and restore clears it", async () => {
    const { grace, epic } = await seed();
    await runUpdateEpic(grace.id, { epicId: epic.id, archived: true });
    expect((await epicRow(epic.id)).archivedById).toBe(grace.id);
    await runUpdateEpic(grace.id, { epicId: epic.id, archived: false });
    expect(await epicRow(epic.id)).toMatchObject({ archivedById: null, archivedAt: null });
  });

  it("update-story records the caller as the archiver and restore clears it", async () => {
    const { grace, story } = await seed();
    await runUpdateStory(grace.id, { storyId: story.id, archived: true });
    expect((await storyRow(story.id)).archivedById).toBe(grace.id);
    await runUpdateStory(grace.id, { storyId: story.id, archived: false });
    expect(await storyRow(story.id)).toMatchObject({ archivedById: null, archivedAt: null });
  });
});
