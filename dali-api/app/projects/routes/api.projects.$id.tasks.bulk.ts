import type { Route } from "./+types/api.projects.$id.tasks.bulk";
import { requireProjectEditAccess } from "~/lib/auth";
import { withCors, handlePreflight } from "~/lib/cors";
import { BulkRequestError, bulkEditTasks, parseBulkOp, parseTaskIds } from "../lib/task-bulk.server";

// POST /api/projects/:id/tasks/bulk { taskIds, op, value }
//
// op: status | sprint | deadline | owner | story | backlog. Requests are
// validated up front (nothing is written when any task is missing, belongs to
// another project, or the value is invalid); then each task is applied through
// moveTask/updateTask on its own, so one task's failure does not undo the
// rest. The response lists a result per task.

export async function action({ request, params }: Route.ActionArgs) {
  const preflight = handlePreflight(request);
  if (preflight) return preflight;

  if (request.method !== "POST") {
    return withCors(request, Response.json({ error: "Method not allowed" }, { status: 405 }));
  }
  const gate = await requireProjectEditAccess(request, params.id!);
  if (!gate.ok) return gate.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return withCors(request, Response.json({ error: "Invalid JSON" }, { status: 400 }));
  }
  if (!body || typeof body !== "object") {
    return withCors(request, Response.json({ error: "Invalid body" }, { status: 400 }));
  }
  const b = body as { taskIds?: unknown; op?: unknown; value?: unknown };

  try {
    const taskIds = parseTaskIds(b.taskIds);
    const op = parseBulkOp(b.op, b.value === undefined ? null : b.value);
    const result = await bulkEditTasks({
      projectId: params.id!,
      taskIds,
      op,
      actorId: gate.auth.user.sub,
      request,
    });
    return withCors(request, Response.json(result));
  } catch (err) {
    if (err instanceof BulkRequestError) {
      return withCors(request, Response.json({ error: err.message }, { status: err.status }));
    }
    throw err;
  }
}
