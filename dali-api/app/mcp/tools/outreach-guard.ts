import { prisma } from "~/lib/db.server";
import { McpInvalidError } from "../errors";

export async function refuseOutreachBoard(args: { taskId?: unknown; projectId?: unknown }): Promise<void> {
  let kind: string | null = null;
  if (typeof args.taskId === "string" && args.taskId) {
    const task = await prisma.task.findUnique({
      where: { id: args.taskId },
      select: { project: { select: { kind: true } } },
    });
    kind = task?.project.kind ?? null;
  } else if (typeof args.projectId === "string" && args.projectId) {
    const project = await prisma.project.findUnique({ where: { id: args.projectId }, select: { kind: true } });
    kind = project?.kind ?? null;
  }
  if (kind === "AlumniOutreach") {
    throw new McpInvalidError("Alumni outreach cards are not managed with the task tools");
  }
}
