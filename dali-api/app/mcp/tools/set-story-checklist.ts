// MCP manage_story `set_checklist` — replace a story's checklist. Core or
// project member, like the other story writes. Same `[{text, done}]` shape and
// limits as a task checklist.

import { prisma, Prisma } from "~/lib/db.server";
import { parseChecklistInput } from "~/projects/lib/task-checklist";
import { McpForbiddenError, McpInvalidError, McpNotFoundError } from "../errors";
import { canEditProject } from "./access";
import { SET_TASK_CHECKLIST_PROPERTIES } from "./set-task-checklist";

export const SET_STORY_CHECKLIST_PROPERTIES = {
  storyId: { type: "string", minLength: 1 },
  items: SET_TASK_CHECKLIST_PROPERTIES.items,
};

export async function runSetStoryChecklist(
  callerId: string,
  input: { storyId: string; items: unknown },
) {
  const items = parseChecklistInput(input.items);
  if (!items) throw new McpInvalidError("Invalid checklist");

  const story = await prisma.userStory.findUnique({
    where: { id: input.storyId },
    select: { id: true, epic: { select: { projectId: true } } },
  });
  if (!story) throw new McpNotFoundError("Story not found");
  if (!(await canEditProject(callerId, story.epic.projectId))) throw new McpForbiddenError();

  await prisma.userStory.update({
    where: { id: input.storyId },
    data: { checklist: items.length === 0 ? Prisma.JsonNull : items },
  });
  return { ok: true, storyId: input.storyId, count: items.length };
}
