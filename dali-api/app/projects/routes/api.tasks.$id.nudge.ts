import type { Route } from "./+types/api.tasks.$id.nudge";
import { prisma } from "~/lib/db.server";
import { requireProjectEditAccess } from "~/lib/auth";
import { withCors, handlePreflight } from "~/lib/cors";
import { nudgeTask, TaskAttentionError } from "../lib/task-attention.server";

export async function action({ request, params }: Route.ActionArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;

  if (request.method !== "POST") {
    return withCors(request, Response.json({ error: "Method not allowed" }, { status: 405 }));
  }
  const task = await prisma.task.findUnique({ where: { id: params.id }, select: { projectId: true } });
  if (!task) return withCors(request, Response.json({ error: "Task not found" }, { status: 404 }));
  const gate = await requireProjectEditAccess(request, task.projectId);
  if (!gate.ok) return gate.response;

  try {
    const { notified } = await nudgeTask({ taskId: params.id!, actorId: gate.auth.user.sub });
    return withCors(request, Response.json({ ok: true, notified }));
  } catch (err) {
    if (err instanceof TaskAttentionError) {
      return withCors(request, Response.json({ error: err.message }, { status: err.status }));
    }
    throw err;
  }
}
