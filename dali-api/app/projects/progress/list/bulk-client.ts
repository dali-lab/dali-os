import type { TaskStatus } from "~/projects/lib/task-board";

export type BulkRequest =
  | { op: "status"; value: TaskStatus }
  | { op: "sprint"; value: string | null }
  | { op: "deadline"; value: { mode: "date"; dueAt: string | null } | { mode: "sprintEnd" } }
  | { op: "owner"; value: string | null }
  | { op: "story"; value: string | null }
  | { op: "backlog" };

export type BulkResponse = {
  results: { taskId: string; ok: boolean; error?: string }[];
  updated: number;
  failed: number;
};

export async function postBulk(projectId: string, taskIds: string[], req: BulkRequest): Promise<BulkResponse> {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/tasks/bulk`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ taskIds, ...req }),
  });
  const json = (await res.json().catch(() => null)) as (BulkResponse & { error?: string }) | null;
  if (!res.ok || !json) throw new Error(json?.error ?? "Could not update the tasks.");
  return json;
}
