import type { Route } from "./+types/api.tasks.$id.attention-ack";
import { prisma } from "~/lib/db.server";
import { requireAuth, requireProjectEditAccess } from "~/lib/auth";
import { withCors, handlePreflight } from "~/lib/cors";
import { acknowledgeAttention, TaskAttentionError } from "../lib/task-attention.server";

export async function action({ request, params }: Route.ActionArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;

  if (request.method !== "POST") {
    return withCors(request, Response.json({ error: "Method not allowed" }, { status: 405 }));
  }
  const task = await prisma.task.findUnique({ where: { id: params.id }, select: { projectId: true } });
  if (!task) return withCors(request, Response.json({ error: "Task not found" }, { status: 404 }));
  const gate = await requireProjectEditAccess(request, task.projectId);
  if (!gate.ok) {
    const auth = await requireAuth(request);
    const assigned = auth.ok
      ? await prisma.taskAssignee.findFirst({
          where: { taskId: params.id, userId: auth.user.sub },
          select: { taskId: true },
        })
      : null;
    if (!assigned) return gate.response;
  }

  try {
    const at = await acknowledgeAttention({ taskId: params.id! });
    return withCors(request, Response.json({ ok: true, attentionAckAt: at.toISOString() }));
  } catch (err) {
    if (err instanceof TaskAttentionError) {
      return withCors(request, Response.json({ error: err.message }, { status: err.status }));
    }
    throw err;
  }
}
