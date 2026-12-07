import type { ApplicationCycleStatus } from "~/generated/prisma/enums";
import { emit, memberActor, SYSTEM, type EventTx } from "~/lib/events/emit.server";

export async function recordCycleStatus(
  tx: EventTx,
  args: {
    cycleId: string;
    newStatus: ApplicationCycleStatus;
    userId: string | null;
    force?: boolean;
    request?: Request;
  },
): Promise<void> {
  await tx.applicationCycleStatusUpdate.create({
    data: { applicationCycleId: args.cycleId, newStatus: args.newStatus, userId: args.userId },
  });
  await emit(tx, {
    type: "hiring.cycle.status_changed",
    entityId: args.cycleId,
    actor: args.userId ? memberActor(args.userId) : SYSTEM,
    data: { cycleId: args.cycleId, newStatus: args.newStatus },
    auditMetadata: args.force === undefined ? undefined : { force: args.force },
    request: args.request,
  });
}
