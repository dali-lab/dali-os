import { McpInvalidError } from "../errors";
import { createEpicComment, parseCommentBody } from "~/projects/lib/epic-comments.server";
import { ADD_STORY_COMMENT_PROPERTIES } from "./add-story-comment";
import { requireEditableEpic } from "./access";

export const ADD_EPIC_COMMENT_PROPERTIES = {
  epicId: { type: "string", minLength: 1 },
  body: ADD_STORY_COMMENT_PROPERTIES.body,
};

export async function runAddEpicComment(callerId: string, input: { epicId: string; body: string }) {
  const parsed = parseCommentBody({ body: input.body });
  if (!parsed.ok) throw new McpInvalidError(parsed.error);

  const epic = await requireEditableEpic(callerId, input.epicId);

  const comment = await createEpicComment({
    epicId: epic.id,
    projectId: epic.projectId,
    actorId: callerId,
    body: parsed.body,
  });
  return { id: comment.id, epicId: epic.id, createdAt: comment.createdAt.toISOString() };
}
