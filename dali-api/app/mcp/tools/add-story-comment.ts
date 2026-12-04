// MCP manage_story `comment` — add a comment to a user story. Core or project
// member.

import { prisma } from "~/lib/db.server";
import { McpForbiddenError, McpInvalidError, McpNotFoundError } from "../errors";
import { createStoryComment, parseCommentBody } from "~/projects/lib/story-comments.server";
import { canEditProject } from "./access";

export const ADD_STORY_COMMENT_PROPERTIES = {
  storyId: { type: "string", minLength: 1 },
  body: { type: "string", minLength: 1, maxLength: 10_000, description: "comment: the comment text." },
};

export async function runAddStoryComment(callerId: string, input: { storyId: string; body: string }) {
  const parsed = parseCommentBody({ body: input.body });
  if (!parsed.ok) throw new McpInvalidError(parsed.error);
  const body = parsed.body;

  const story = await prisma.userStory.findUnique({
    where: { id: input.storyId },
    select: { id: true, epic: { select: { projectId: true } } },
  });
  if (!story) throw new McpNotFoundError("Story not found");
  if (!(await canEditProject(callerId, story.epic.projectId))) throw new McpForbiddenError();

  const comment = await createStoryComment({
    storyId: input.storyId,
    projectId: story.epic.projectId,
    actorId: callerId,
    body,
  });
  return { id: comment.id, storyId: input.storyId, createdAt: comment.createdAt.toISOString() };
}
