import { requireForAction } from "../../errors";
import type { McpCtx, McpTool } from "~/mcp/registry";
import { failureParts, trashItem, type DriveItemRef } from "~/drive/lib/drive-items.server";
import { restoreTrashed } from "~/drive/lib/drive-trash.server";

export const MANAGE_DRIVE_TRASH_TOOL_DEF = {
  name: "manage_drive_trash",
  description:
    "Move a drive item to the trash, or restore it from the trash. Works on pages in any workspace (lab, project, notebook, personal note), project and drive files, and forms. Trashing a folder trashes everything inside it, and restoring it brings back what was trashed with it. Restoring an item whose folder is in the trash brings the folder back too, or, when you can't restore the folder, puts the item at the top of its drive and says so (rehomed). Pages need edit access (lab pages: the creator or Core; personal notes: the owner; notebooks: someone who can manage them; a note inside a notebook: edit access on the note and the notebook, and a personal note's owner — trashing a notebook's last note trashes the notebook too, unless a meeting series files into it); files need edit-file access; forms need edit access on the form. See list_drive_trash for what is in the trash and purge_drive_item to delete for good.",
  inputSchema: {
    type: "object" as const,
    properties: {
      action: {
        type: "string",
        enum: ["trash", "restore"],
        description: "'trash' moves the item to the trash; 'restore' brings it back.",
      },
      type: {
        type: "string",
        enum: ["doc", "folder", "file", "form"],
        description: "Item type. Use doc for documents, notes, slide decks and notebooks.",
      },
      id: { type: "string", minLength: 1, description: "Item id." },
    },
    required: ["action", "type", "id"],
    additionalProperties: false,
  },
  requiredScope: "mcp:write" as const,
};

export class ManageDriveTrashError extends Error {
  constructor(message: string, public status: number) {
    super(message);
    this.name = "ManageDriveTrashError";
  }
}

const ACTION_REQUIRED: Record<string, string[]> = {
  trash: ["type", "id"],
  restore: ["type", "id"],
};

type ManageDriveTrashInput = {
  action: "trash" | "restore";
  type: "doc" | "folder" | "file" | "form";
  id: string;
};

function refOf(type: ManageDriveTrashInput["type"], id: string): DriveItemRef {
  return { type: type === "file" ? "file" : type === "form" ? "form" : "page", id };
}

export async function runManageDriveTrash(callerId: string, input: ManageDriveTrashInput) {
  requireForAction(input.action, input as Record<string, unknown>, ACTION_REQUIRED);
  const item = refOf(input.type, input.id);

  if (input.action === "trash") {
    const out = await trashItem({ item, userId: callerId, via: "mcp" });
    if (!out.ok) {
      const { error, status } = await failureParts(out);
      throw new ManageDriveTrashError(error, status);
    }
    return {
      ok: true as const,
      alreadyInTrash: out.alreadyInTrash,
      ...(item.type === "page" ? { archivedDescendants: out.archivedDescendants } : {}),
    };
  }

  const out = await restoreTrashed({ type: input.type, id: input.id, userId: callerId, via: "mcp" });
  if (!out.ok) {
    const { error, status } = await failureParts(out);
    throw new ManageDriveTrashError(error, status);
  }
  return {
    ok: true as const,
    ...(out.restoredFolders > 0 ? { restoredFolders: out.restoredFolders } : {}),
    ...(out.rehomedTo ? { rehomed: true, rehomedTo: out.rehomedTo } : {}),
  };
}

export const MANAGE_DRIVE_TRASH: McpTool = {
  def: MANAGE_DRIVE_TRASH_TOOL_DEF,
  run: (ctx: McpCtx, args) =>
    runManageDriveTrash(ctx.user.id, args as unknown as ManageDriveTrashInput),
};
