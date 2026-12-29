import { beforeEach, describe, expect, it } from "vitest";
import * as Y from "yjs";
import { markdownToBlocks } from "~/collab/blocknote-server";
import { loadDocument } from "~/collab/persistence";
import { ydocToBlocks } from "~/collab/read";
import { projectAboutRoomName } from "~/collab/roomName";
import { replaceCollabDocContent } from "~/collab/write";
import { blocksToPlainText } from "~/components/doc/schema/configs";
import { authorizeCollabDoc } from "~/lib/collabAuth.server";
import { prisma } from "~/lib/db.server";
import { makeProject, makeUser } from "~/lib/__tests__/integration-fixtures.docs";
import { pushDescriptionToAbout } from "../project-about.server";

let projectId: string;
let userId: string;
let room: string;

beforeEach(async () => {
  userId = (await makeUser()).id;
  projectId = (await makeProject()).id;
  room = projectAboutRoomName(projectId);
});

const describeAs = (description: string | null) => prisma.project.update({ where: { id: projectId }, data: { description } });
const description = async () => (await prisma.project.findUniqueOrThrow({ where: { id: projectId } })).description;
async function openRoom() {
  const doc = new Y.Doc();
  await loadDocument(room, doc);
  return ydocToBlocks(doc).blocks;
}

describe("the About room", () => {
  it("starts from the project's Markdown description", async () => {
    await describeAs("## Goal\n\nA **map** for rangers.");
    const blocks = await openRoom();
    expect(blocks.map((b) => b.type)).toEqual(["heading", "paragraph"]);
    expect(blocksToPlainText(blocks)).toBe("Goal\nA map for rangers.");
  });

  it("starts empty when there is no description", async () => {
    expect(await openRoom()).toEqual([]);
  });

  it("writes edits back as Markdown, and clears the description when emptied", async () => {
    const markdown = "## How we work\n\n- Stand-up on [Zoom](https://zoom.us/j/1)";
    await replaceCollabDocContent(room, await markdownToBlocks(markdown), userId);
    const saved = await description();
    expect(saved).toContain("## How we work");
    expect(saved).toContain("[Zoom](https://zoom.us/j/1)");
    await replaceCollabDocContent(room, await markdownToBlocks(""), userId);
    expect(await description()).toBeNull();
  });

  it("keeps a resized image as a Markdown image", async () => {
    const [image] = await markdownToBlocks("![Map](https://a.org/m.png)");
    await replaceCollabDocContent(room, [{ ...image!, props: { ...image!.props, previewWidth: 200 } } as never], userId);
    expect(await description()).toMatch(/^!\[[^\]]*\]\(https:\/\/a\.org\/m\.png\)$/);
  });

  it("takes a description written elsewhere once the room exists", async () => {
    await pushDescriptionToAbout(projectId, "Too early", userId);
    expect(await prisma.collabDocument.count({ where: { name: room } })).toBe(0);
    await replaceCollabDocContent(room, await markdownToBlocks("Old"), userId);
    await pushDescriptionToAbout(projectId, "New", userId);
    expect(blocksToPlainText(await openRoom())).toBe("New");
    expect(await description()).toBe("New");
  });

  it("opens only to Core and people on the project", async () => {
    expect((await authorizeCollabDoc(userId, room)).allowed).toBe(false);
  });
});
