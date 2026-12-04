import type { CycleApplicants, Prisma } from "~/generated/prisma/client";
import { emit, memberActor, withEvents } from "~/lib/events/emit.server";

export async function createCycle(args: {
  name: string;
  applicants: CycleApplicants;
  termId: string | null;
  data: Omit<Prisma.ApplicationCycleUncheckedCreateInput, "name" | "applicants" | "termId" | "statusUpdates">;
  actorId: string;
  request?: Request;
}) {
  return withEvents(async (tx) => {
    const cycle = await tx.applicationCycle.create({
      data: {
        ...args.data,
        name: args.name,
        applicants: args.applicants,
        termId: args.termId,
        statusUpdates: { create: { newStatus: "Draft", userId: args.actorId } },
      },
    });
    await emit(tx, {
      type: "hiring.cycle.created",
      entityId: cycle.id,
      actor: memberActor(args.actorId),
      data: { cycleId: cycle.id, applicants: args.applicants, termId: args.termId },
      auditMetadata: { name: args.name },
      request: args.request,
    });
    return cycle;
  });
}
