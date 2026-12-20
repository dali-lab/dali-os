import { emit, withEventsTx, type ActorInput, type EventTx } from "~/lib/events/emit.server";
import { OffTeamAssigneeError, offTeamUserIds } from "./project-team.server";

export async function applyTaskAssignees(
  db: EventTx,
  args: {
    taskId: string;
    projectId: string;
    actor: ActorInput;
    request?: Request;
    set?: string[];
    add?: string[];
    remove?: string[];
    prior?: string[];
    offTeam?: "reject" | "skip";
  },
): Promise<{ added: string[]; removed: string[] }> {
  const prior =
    args.prior ??
    (await db.taskAssignee.findMany({ where: { taskId: args.taskId }, select: { userId: true } })).map((r) => r.userId);
  const wanted = args.set
    ? [...new Set(args.set)]
    : [...new Set([...prior.filter((id) => !args.remove?.includes(id)), ...(args.add ?? [])])];
  const offTeam = await offTeamUserIds(
    args.projectId,
    wanted.filter((id) => !prior.includes(id)),
    { request: args.request },
  );
  if (offTeam.length > 0 && args.offTeam !== "skip") throw new OffTeamAssigneeError();
  const next = wanted.filter((id) => !offTeam.includes(id));
  const added = next.filter((id) => !prior.includes(id));
  const removed = prior.filter((id) => !next.includes(id));
  if (removed.length > 0) {
    await db.taskAssignee.deleteMany({ where: { taskId: args.taskId, userId: { in: removed } } });
  }
  if (added.length > 0) {
    await db.taskAssignee.createMany({
      data: added.map((userId) => ({ taskId: args.taskId, userId })),
      skipDuplicates: true,
    });
  }
  if (added.length > 0 || removed.length > 0) {
    await emit(db, {
      type: "task.assignees.changed",
      entityId: args.taskId,
      actor: args.actor,
      data: { projectId: args.projectId, added, removed },
      request: args.request,
    });
  }
  return { added, removed };
}

export function changeTaskAssignees(
  args: Parameters<typeof applyTaskAssignees>[1],
  tx?: EventTx,
): Promise<{ added: string[]; removed: string[] }> {
  return withEventsTx(tx, (db) => applyTaskAssignees(db, args));
}
