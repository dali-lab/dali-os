import { prisma } from "~/lib/db.server";
import { acknowledgeAttention, TaskAttentionError } from "~/projects/lib/task-attention.server";
import { McpForbiddenError, McpInvalidError, McpNotFoundError } from "../errors";
import { requireAttentionSettings } from "./_attention";
import { canEditProject } from "./access";

export async function runAcknowledgeAttention(callerId: string, input: { taskId: string }) {
  await requireAttentionSettings(callerId);
  const task = await prisma.task.findUnique({
    where: { id: input.taskId },
    select: { projectId: true, assignees: { select: { userId: true } } },
  });
  if (!task) throw new McpNotFoundError("Task not found");
  const allowed = task.assignees.some((a) => a.userId === callerId) || (await canEditProject(callerId, task.projectId));
  if (!allowed) throw new McpForbiddenError("Forbidden");
  try {
    const at = await acknowledgeAttention({ taskId: input.taskId });
    return { ok: true, taskId: input.taskId, attentionAckAt: at.toISOString() };
  } catch (err) {
    if (err instanceof TaskAttentionError) throw new McpInvalidError(err.message);
    throw err;
  }
}
