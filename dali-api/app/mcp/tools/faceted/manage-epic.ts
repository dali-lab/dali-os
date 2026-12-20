// MCP `manage_epic` — faceted router over create/update/delete.
// Thin router only: all business logic lives in the underlying run* functions.

import type { McpTool, McpCtx } from "../../registry";
import { McpInvalidError, requireForAction } from "../../errors";
import { CREATE_EPIC_PROPERTIES, CREATE_EPIC_REQUIRED, runCreateEpic } from "../create-epic";
import { UPDATE_EPIC_PROPERTIES, UPDATE_EPIC_REQUIRED, runUpdateEpic } from "../update-epic";
import { runProvisionEpicDescriptionDoc } from "../projects-extra/provision-epic-description-doc";
import { DELETE_EPIC_PROPERTIES, DELETE_EPIC_REQUIRED, runDeleteEpic } from "../delete-epic";
import { ADD_EPIC_COMMENT_PROPERTIES, runAddEpicComment } from "../add-epic-comment";

const MANAGE_EPIC_DEF = {
  name: "manage_epic",
  description: `Manage project epics. Pass \`action\` to select the operation:
- \`create\`: create an epic. Requires: projectId, title. Optional statusOverride.
- \`update\`: edit an epic's title, description, dates, owner, success metric or statusOverride, or archive and restore it. Requires: epicId. ownerId must be on the project team; archived true hides the epic and false restores it. An epic's status is computed from its stories and loose tasks (returned as status, with computedStatus and statusOverride); set statusOverride to pin it, null to follow the tasks again.
- \`delete\`: delete an epic and all of its stories; their tasks stay but lose the epic and story link. Requires: epicId.
- \`provision_description_doc\`: get (creating if needed) the collab doc ID for the epic's rich description, seeded from its plain-text description when empty. Returns { descriptionDocId }. Requires: epicId.
- \`comment\`: add a comment to the epic. Requires: epicId, body. Read comments with list_comments (targetType epic).`,
  inputSchema: {
    type: "object" as const,
    properties: {
      action: {
        type: "string",
        enum: ["create", "update", "delete", "provision_description_doc", "comment"],
        description: "Operation to perform.",
      },
      // create fields
      ...CREATE_EPIC_PROPERTIES,
      // update fields
      ...UPDATE_EPIC_PROPERTIES,
      // delete fields
      ...DELETE_EPIC_PROPERTIES,
      body: ADD_EPIC_COMMENT_PROPERTIES.body,
    },
    required: ["action"],
    additionalProperties: false,
  },
  requiredScope: "mcp:write" as const,
};

const ACTION_REQUIRED: Record<string, string[]> = {
  create: CREATE_EPIC_REQUIRED,
  update: UPDATE_EPIC_REQUIRED,
  delete: DELETE_EPIC_REQUIRED,
  provision_description_doc: ["epicId"],
  comment: ["epicId", "body"],
};

async function run(ctx: McpCtx, args: Record<string, unknown>) {
  const action = args.action as string;
  requireForAction(action, args, ACTION_REQUIRED);

  const { action: _action, ...rest } = args;

  switch (action) {
    case "create":
      return runCreateEpic(ctx.user.id, rest as any);
    case "update":
      return runUpdateEpic(ctx.user.id, rest as any);
    case "delete":
      return runDeleteEpic(ctx.user.id, rest as any);
    case "provision_description_doc":
      return runProvisionEpicDescriptionDoc(ctx.user.id, rest as any);
    case "comment":
      return runAddEpicComment(ctx.user.id, rest as any);
    default:
      throw new McpInvalidError(`Unknown action '${action}'`);
  }
}

export const MANAGE_EPIC_TOOL: McpTool = { def: MANAGE_EPIC_DEF, run };
