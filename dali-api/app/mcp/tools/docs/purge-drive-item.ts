import { purgeTrashed } from "~/drive/lib/drive-trash.server";
import type { McpCtx, McpTool } from "~/mcp/registry";

export const PURGE_DRIVE_ITEM_TOOL_DEF = {
  name: "purge_drive_item",
  description:
    "Permanently delete an item that is already in the trash, with everything that was trashed inside it. This cannot be undone. Pages need edit access, files need edit-file access, forms need edit access on the form and fail while still bound to active hiring or education workflows. Trash an item first with manage_drive_trash.",
  inputSchema: {
    type: "object" as const,
    properties: {
      type: { type: "string", enum: ["doc", "folder", "file", "form"], description: "Item type." },
      id: { type: "string", minLength: 1, description: "Id of an item in the trash." },
    },
    required: ["type", "id"],
    additionalProperties: false,
  },
  requiredScope: "mcp:write" as const,
};

export class PurgeDriveItemError extends Error {
  constructor(message: string, public status: number) {
    super(message);
    this.name = "PurgeDriveItemError";
  }
}

type PurgeDriveItemInput = { type: "doc" | "folder" | "file" | "form"; id: string };

export async function runPurgeDriveItem(callerId: string, input: PurgeDriveItemInput) {
  const out = await purgeTrashed({ userId: callerId, type: input.type, id: input.id, via: "mcp" });
  if (!out.ok) throw new PurgeDriveItemError(out.error, out.status);
  return { ok: true, items: out.items };
}

export const PURGE_DRIVE_ITEM: McpTool = {
  def: PURGE_DRIVE_ITEM_TOOL_DEF,
  run: (ctx: McpCtx, args) => runPurgeDriveItem(ctx.user.id, args as unknown as PurgeDriveItemInput),
};
