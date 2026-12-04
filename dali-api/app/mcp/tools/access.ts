export { canEditProject } from "~/lib/project-access.server";

import { canReadBoardKind } from "~/projects/lib/board-access.server";
import { McpForbiddenError } from "../errors";

export async function requireBoardRead(callerId: string, kind: string | null | undefined): Promise<void> {
  if (!(await canReadBoardKind(callerId, kind))) throw new McpForbiddenError("Forbidden");
}
