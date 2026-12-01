// MCP manage_story `comment` — add a comment to a user story. Core or project
// member.

import { prisma } from "~/lib/db.server";
import { McpForbiddenError, McpInvalidError, McpNotFoundError } from "../errors";
import { canEditProject } from "./access";

export const ADD_STORY_COMMENT_PROPERTIES = {
  storyId: { type: "string", minLength: 1 },
  body: { type: "string", minLength: 1, maxLength: 10_000, description: "comment: the comment text." },
};

export async function runAddStoryComment(callerId: string, input: { storyId: string; body: string }) {
  const body = input.body.trim();
  if (!body) throw new McpInvalidError("Body is required");

  const story = await prisma.userStory.findUnique({
    where: { id: input.storyId },
    select: { id: true, epic: { select: { projectId: true } } },
  });
  if (!story) throw new McpNotFoundError("Story not found");
  if (!(await canEditProject(callerId, story.epic.projectId))) throw new McpForbiddenError();

  const comment = await prisma.storyComment.create({
    data: { storyId: input.storyId, authorId: callerId, body },
    select: { id: true, createdAt: true },
  });
  return { id: comment.id, storyId: input.storyId, createdAt: comment.createdAt.toISOString() };
}
