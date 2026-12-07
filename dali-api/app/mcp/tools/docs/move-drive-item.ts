import { moveItem, failureParts } from "~/drive/lib/drive-items.server";
import { McpError } from "../../errors";

export const MOVE_DRIVE_ITEM_TOOL = {
  name: "move_drive_item",
  description:
    "Move a file or form to a different folder in the Drive. The item takes the drive of the destination folder (a file moved into another project's folder moves to that project; a file moved into a lab folder becomes a lab file). Omit destFolderPageId to put it at the top level of the drive it is already in. A name already used in the destination gets a number added, and the result reports it. The caller needs edit access to the item and to the destination folder. Agreements and rubrics are auto-filed and cannot be moved here.",
  inputSchema: {
    type: "object" as const,
    properties: {
      itemType: {
        type: "string",
        enum: ["file", "form"],
        description: "Type of drive item to move.",
      },
      itemId: { type: "string", minLength: 1, description: "ID of the item to move." },
      destFolderPageId: {
        type: "string",
        description: "Target folder Page id. Omit to put the item at the top level of the drive it is in.",
      },
    },
    required: ["itemType", "itemId"],
    additionalProperties: false,
  },
  requiredScope: "mcp:write" as const,
};

type Input = {
  itemType: "file" | "form";
  itemId: string;
  destFolderPageId?: string;
};

export async function runMoveDriveItem(callerId: string, input: Input) {
  const result = await moveItem({
    item: { type: input.itemType, id: input.itemId },
    userId: callerId,
    via: "mcp",
    target: { folderId: input.destFolderPageId ?? null },
  });
  if (!result.ok) {
    const { error, status } = await failureParts(result);
    throw new McpError(error, status);
  }
  return {
    ok: true,
    workspaceChanged: result.workspaceChanged,
    ...(result.renamedTo ? { renamedTo: result.renamedTo } : {}),
  };
}
