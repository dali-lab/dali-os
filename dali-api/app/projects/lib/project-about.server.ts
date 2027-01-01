import { blocksToFragment, markdownToBlocks, BLOCKNOTE_FRAGMENT } from "~/collab/blocknote-server";
import { projectAboutRoomName } from "~/collab/roomName";
import { getCollabServer } from "~/collab/server";
import { transactCollabDoc } from "~/collab/write";
import { prisma } from "~/lib/db.server";

/** Puts a description written outside the editor into the About room, if one was ever opened. */
export async function pushDescriptionToAbout(projectId: string, description: string | null, actorId: string): Promise<void> {
  const name = projectAboutRoomName(projectId);
  const open = getCollabServer()?.hocuspocus.documents.has(name) ?? false;
  if (!open && !(await prisma.collabDocument.findUnique({ where: { name }, select: { id: true } }))) return;
  const blocks = await markdownToBlocks(description ?? "");
  await transactCollabDoc(name, actorId, (doc) => blocksToFragment(blocks, doc.getXmlFragment(BLOCKNOTE_FRAGMENT)));
}
