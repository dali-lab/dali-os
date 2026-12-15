import type { Prisma } from "~/generated/prisma/client";
import { emit, type ActorInput, type EventTx } from "~/lib/events/emit.server";

export async function insertProject(
  db: EventTx,
  args: { data: Prisma.ProjectCreateInput; actor: ActorInput; request?: Request },
): Promise<{ id: string; name: string }> {
  const created = await db.project.create({
    data: args.data,
    select: { id: true, name: true, kind: true, status: true },
  });
  await emit(db, {
    type: "project.created",
    entityId: created.id,
    actor: args.actor,
    data: { kind: created.kind, status: created.status },
    request: args.request,
  });
  return { id: created.id, name: created.name };
}
