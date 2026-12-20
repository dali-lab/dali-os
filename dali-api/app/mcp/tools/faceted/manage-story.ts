// MCP `manage_story` — faceted router over create/update/delete, checklist, comments and reorder.
// Thin router only: all business logic lives in the underlying run* functions.

import type { McpTool, McpCtx } from "../../registry";
import { McpInvalidError, requireForAction } from "../../errors";
import { CREATE_STORY_PROPERTIES, CREATE_STORY_REQUIRED, runCreateStory } from "../create-story";
import { UPDATE_STORY_PROPERTIES, UPDATE_STORY_REQUIRED, runUpdateStory } from "../update-story";
import { DELETE_STORY_PROPERTIES, DELETE_STORY_REQUIRED, runDeleteStory } from "../delete-story";
import { SET_STORY_CHECKLIST_PROPERTIES, runSetStoryChecklist } from "../set-story-checklist";
import { ADD_STORY_COMMENT_PROPERTIES, runAddStoryComment } from "../add-story-comment";
import { REORDER_STORIES_PROPERTIES, runReorderStories } from "../reorder-stories";

const MANAGE_STORY_DEF = {
  name: "manage_story",
  description: `Manage user stories under epics. Pass \`action\` to select the operation:
- \`create\`: create a user story. Requires: epicId, title. Optional statusOverride.
- \`update\`: edit a story's title, notes, dates, priority, PRD fields, dependencies, owner or statusOverride, move it to another epic, or archive and restore it. Requires: storyId. epicId moves the story and its tasks to another epic in the same project that is not archived. ownerId must be on the project team; archived true hides the story and false restores it. acceptanceCriteria adds each line to the checklist as an unchecked item. A story's status is computed from its tasks (returned as status, with computedStatus and statusOverride); set statusOverride to pin it, null to follow the tasks again.
- \`set_checklist\`: replace the story's checklist. Requires: storyId, items (empty array clears).
- \`comment\`: add a comment to the story. Requires: storyId, body. Read comments with list_comments (targetType story).
- \`delete\`: delete a user story; its tasks stay and lose the story link. Requires: storyId.
- \`reorder\`: set the order of an epic's stories. Requires: epicId, storyIds (every story in the epic that is not archived, in order).`,
  inputSchema: {
    type: "object" as const,
    properties: {
      action: {
        type: "string",
        enum: ["create", "update", "delete", "set_checklist", "comment", "reorder"],
        description: "Operation to perform.",
      },
      // create fields
      ...CREATE_STORY_PROPERTIES,
      epicId: {
        ...CREATE_STORY_PROPERTIES.epicId,
        description: "create, reorder: the epic. update: move the story to this epic.",
      },
      // update fields
      ...UPDATE_STORY_PROPERTIES,
      // delete fields
      ...DELETE_STORY_PROPERTIES,
      // checklist and comment fields
      items: { ...SET_STORY_CHECKLIST_PROPERTIES.items, description: "set_checklist: the whole checklist." },
      body: ADD_STORY_COMMENT_PROPERTIES.body,
      ...REORDER_STORIES_PROPERTIES,
    },
    required: ["action"],
    additionalProperties: false,
  },
  requiredScope: "mcp:write" as const,
};

const ACTION_REQUIRED: Record<string, string[]> = {
  create: CREATE_STORY_REQUIRED,
  update: UPDATE_STORY_REQUIRED,
  delete: DELETE_STORY_REQUIRED,
  set_checklist: ["storyId", "items"],
  comment: ["storyId", "body"],
  reorder: ["epicId", "storyIds"],
};

async function run(ctx: McpCtx, args: Record<string, unknown>) {
  const action = args.action as string;
  requireForAction(action, args, ACTION_REQUIRED);

  const { action: _action, ...rest } = args;

  switch (action) {
    case "create":
      return runCreateStory(ctx.user.id, rest as any);
    case "update":
      return runUpdateStory(ctx.user.id, rest as any);
    case "delete":
      return runDeleteStory(ctx.user.id, rest as any);
    case "set_checklist":
      return runSetStoryChecklist(ctx.user.id, rest as any);
    case "comment":
      return runAddStoryComment(ctx.user.id, rest as any);
    case "reorder":
      return runReorderStories(ctx.user.id, rest as any);
    default:
      throw new McpInvalidError(`Unknown action '${action}'`);
  }
}

export const MANAGE_STORY_TOOL: McpTool = { def: MANAGE_STORY_DEF, run };
