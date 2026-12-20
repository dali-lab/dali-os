import { prisma } from "~/lib/db.server";
import { McpForbiddenError, McpInvalidError, McpNotFoundError } from "../errors";
import { ReorderMismatchError, reorderStories } from "~/projects/lib/stories.server";
import { canEditProject } from "./access";

export const REORDER_STORIES_PROPERTIES = {
  storyIds: {
    type: "array",
    items: { type: "string", minLength: 1 },
    description: "reorder: every story in the epic that is not archived, in the new order.",
  },
};

export async function runReorderStories(callerId: string, input: { epicId: string; storyIds: string[] }) {
  const epic = await prisma.epic.findUnique({ where: { id: input.epicId }, select: { projectId: true } });
  if (!epic) throw new McpNotFoundError("Epic not found");
  if (!(await canEditProject(callerId, epic.projectId))) throw new McpForbiddenError();

  try {
    await reorderStories({ epicId: input.epicId, projectId: epic.projectId, storyIds: input.storyIds, actorId: callerId });
  } catch (err) {
    if (err instanceof ReorderMismatchError) throw new McpInvalidError(err.message);
    throw err;
  }
  return { ok: true, epicId: input.epicId, storyIds: input.storyIds };
}
