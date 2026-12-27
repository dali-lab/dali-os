import { describe, expect, it } from "vitest";
import { prisma } from "~/lib/db.server";
import { makeProject, makeUser } from "~/lib/__tests__/integration-fixtures.docs";
import { backfillStoryAcceptance } from "../../../../scripts/lib/story-acceptance-backfill";
import { createStory, updateStory } from "../stories.server";

async function seed() {
  const user = await makeUser();
  const project = await makeProject();
  const epic = await prisma.epic.create({ data: { projectId: project.id, title: "Epic", position: 0 } });
  return { user, project, epic };
}

const checklistOf = async (id: string) =>
  (await prisma.userStory.findUniqueOrThrow({ where: { id }, select: { checklist: true } })).checklist;

describe("story acceptance criteria", () => {
  it("createStory and updateStory add criteria to the checklist, not the column", async () => {
    const { user, project, epic } = await seed();
    const { id } = await createStory({
      epicId: epic.id,
      projectId: project.id,
      fields: { title: "S", acceptanceCriteria: "- Loads\n- Saves" },
      actorId: user.id,
    });
    await updateStory({
      storyId: id,
      projectId: project.id,
      fields: { acceptanceCriteria: "saves\n3. Ships" },
      actorId: user.id,
    });
    const row = await prisma.userStory.findUniqueOrThrow({ where: { id } });
    expect(row.acceptanceCriteria).toBeNull();
    expect(row.checklist).toEqual([
      { text: "Loads", done: false },
      { text: "Saves", done: false },
      { text: "Ships", done: false },
    ]);
  });

  it("the backfill moves stored criteria into the checklist once", async () => {
    const { epic } = await seed();
    const legacy = await prisma.userStory.create({
      data: { epicId: epic.id, title: "Legacy", position: 0, acceptanceCriteria: "One\r\nTwo", checklist: [{ text: "two", done: true }] },
    });
    const plain = await prisma.userStory.create({ data: { epicId: epic.id, title: "Plain", position: 1 } });

    expect(await backfillStoryAcceptance(prisma, { commit: false })).toEqual({ scanned: 1, updated: 1, itemsAdded: 1 });
    expect(await checklistOf(legacy.id)).toEqual([{ text: "two", done: true }]);

    expect(await backfillStoryAcceptance(prisma, { commit: true })).toEqual({ scanned: 1, updated: 1, itemsAdded: 1 });
    expect(await checklistOf(legacy.id)).toEqual([
      { text: "two", done: true },
      { text: "One", done: false },
    ]);
    expect(await checklistOf(plain.id)).toBeNull();

    expect(await backfillStoryAcceptance(prisma, { commit: true })).toEqual({ scanned: 1, updated: 0, itemsAdded: 0 });
  });
});
