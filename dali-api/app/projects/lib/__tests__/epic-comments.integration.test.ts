import { describe, expect, it } from "vitest";
import { prisma } from "~/lib/db.server";
import { makeProject, makeUser } from "~/lib/__tests__/integration-fixtures.docs";
import { deleteEpic } from "../epics.server";
import { createEpicComment, deleteEpicComment, updateEpicComment } from "../epic-comments.server";

async function seed() {
  const ada = await makeUser();
  const project = await makeProject();
  const epic = await prisma.epic.create({ data: { projectId: project.id, title: "E", position: 0 } });
  const other = await prisma.epic.create({ data: { projectId: project.id, title: "Other", position: 1 } });
  return { ada, project, epic, other };
}

describe("epic comments", () => {
  it("writes, edits and deletes a comment with its events", async () => {
    const { ada, project, epic } = await seed();
    const ctx = { epicId: epic.id, projectId: project.id, actorId: ada.id };
    const row = await createEpicComment({ ...ctx, body: "first" });
    await updateEpicComment({ ...ctx, commentId: row.id, body: "edited" });
    expect(await prisma.epicComment.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({
      epicId: epic.id,
      authorId: ada.id,
      body: "edited",
    });
    await deleteEpicComment({ ...ctx, commentId: row.id });
    expect(await prisma.epicComment.count()).toBe(0);
    const events = await prisma.event.findMany({ where: { entityId: epic.id }, orderBy: { occurredAt: "asc" } });
    expect(events.map((e) => e.type)).toEqual(["epic.comment.created", "epic.comment.updated", "epic.comment.deleted"]);
  });

  it("removes an epic's comments when the epic is deleted and leaves other epics' comments", async () => {
    const { ada, project, epic, other } = await seed();
    await createEpicComment({ epicId: epic.id, projectId: project.id, actorId: ada.id, body: "goes" });
    await createEpicComment({ epicId: other.id, projectId: project.id, actorId: ada.id, body: "stays" });
    await deleteEpic({ epicId: epic.id, projectId: project.id, title: "E", actorId: ada.id });
    expect(await prisma.epicComment.findMany({ select: { body: true } })).toEqual([{ body: "stays" }]);
  });
});
