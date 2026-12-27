// MCP `list_drive_trash`: what the caller can put back from the trash. The same
// service, rules and bounds as GET /api/drive/trash (drive-trash.server.ts).

import { listTrash } from "~/drive/lib/drive-trash.server";
import { pageProps, type PageArgs, type PageLimits } from "../../pagination";

const PAGE_LIMITS: PageLimits = { defaultLimit: 50, maxLimit: 200 };

export const LIST_DRIVE_TRASH_TOOL = {
  name: "list_drive_trash",
  description:
    "List what the caller can restore from the trash: docs, folders, files, and forms they can edit, newest first. Items trashed together are one row: a folder shows how many items were trashed inside it (inside) and restoring it brings them all back. Pass drive to look at one drive: mine, lab, projects, education, project:<id> or education:<id>. Items are deleted for good 30 days after they are trashed. Pass page.nextCursor as cursor to read the next page until page.hasMore is false.",
  inputSchema: {
    type: "object" as const,
    properties: {
      drive: {
        type: "string",
        description: "Only this drive: mine, lab, projects, education, project:<id> or education:<id>.",
      },
      ...pageProps(PAGE_LIMITS),
    },
    required: [],
    additionalProperties: false,
  },
  requiredScope: "mcp:read" as const,
};

export class ListDriveTrashError extends Error {
  constructor(message: string, public status: number) {
    super(message);
    this.name = "ListDriveTrashError";
  }
}

export async function runListDriveTrash(callerId: string, input: PageArgs & { drive?: string } = {}) {
  const limit = Math.min(Math.max(Math.trunc(Number(input.limit ?? PAGE_LIMITS.defaultLimit)) || PAGE_LIMITS.defaultLimit, 1), PAGE_LIMITS.maxLimit);
  const listed = await listTrash({ userId: callerId, drive: input.drive ?? null, cursor: input.cursor ?? null, limit });
  return {
    page: { nextCursor: listed.nextCursor, hasMore: listed.nextCursor !== null, limit },
    items: listed.items,
  };
}
