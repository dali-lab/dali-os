import { isCore } from "~/lib/roles";
import { McpForbiddenError } from "../errors";

const HIDDEN_BOARD_KINDS = new Set(["CoreBoard"]);

export function isHiddenBoardKind(kind: string | null | undefined): boolean {
  return !!kind && HIDDEN_BOARD_KINDS.has(kind);
}

export async function canReadBoardTask(callerId: string, kind: string | null | undefined): Promise<boolean> {
  if (!isHiddenBoardKind(kind)) return true;
  return isCore(callerId);
}

export async function requireBoardRead(callerId: string, kind: string | null | undefined): Promise<void> {
  if (!(await canReadBoardTask(callerId, kind))) throw new McpForbiddenError("Forbidden");
}
