import type { DecisionType } from "~/generated/prisma/client";
import { afterCommit, emit, memberActor, withEvents } from "~/lib/events/emit.server";
import { createDraftDecisions } from "~/hiring/lib/decisions.server";
import { publishDelibsChange } from "~/hiring/lib/delibs-events.server";

export async function openDelibsSession(args: {
  cycleId: string;
  domainId: string;
  roundId: string;
  actorId: string;
  request?: Request;
}) {
  const session = await withEvents(async (tx) => {
    const row = await tx.delibsSession.upsert({
      where: {
        domainId_applicationCycleId_roundId: {
          domainId: args.domainId,
          applicationCycleId: args.cycleId,
          roundId: args.roundId,
        },
      },
      create: {
        domainId: args.domainId,
        applicationCycleId: args.cycleId,
        roundId: args.roundId,
        status: "Active",
        openedById: args.actorId,
      },
      update: { status: "Active" },
    });
    await emit(tx, {
      type: "hiring.delibs.opened",
      entityId: row.id,
      actor: memberActor(args.actorId),
      data: { cycleId: args.cycleId, domainId: args.domainId, roundId: args.roundId },
      request: args.request,
    });
    return row;
  });
  afterCommit(() => publishDelibsChange(args.cycleId));
  return session;
}

export async function closeDelibsSession(args: {
  sessionId: string;
  cycleId: string;
  domainId: string;
  roundId: string;
  actorId: string;
  decisions: Array<{
    domainApplicationId: string;
    type: DecisionType;
    waitlistRank: number | null;
    interviewRoundId?: string | null;
  }>;
  request?: Request;
}): Promise<void> {
  await withEvents(async (tx) => {
    await createDraftDecisions(tx, {
      cycleId: args.cycleId,
      actorId: args.actorId,
      request: args.request,
      rows: args.decisions.map((d) => ({ ...d, interviewRoundId: d.interviewRoundId ?? null })),
    });
    await tx.delibsSession.update({ where: { id: args.sessionId }, data: { status: "Closed" } });
    await emit(tx, {
      type: "hiring.delibs.closed",
      entityId: args.sessionId,
      actor: memberActor(args.actorId),
      data: {
        cycleId: args.cycleId,
        domainId: args.domainId,
        roundId: args.roundId,
        decisionsCreated: args.decisions.length,
      },
      request: args.request,
    });
  });
  afterCommit(() => publishDelibsChange(args.cycleId));
}
