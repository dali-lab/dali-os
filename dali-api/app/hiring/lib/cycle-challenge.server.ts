import { emit, memberActor, withEventsTx, type EventTx } from "~/lib/events/emit.server";

type By = { actorId: string; request?: Request };

export async function linkChallengeForm(
  args: { cycleId: string; domainId: string; formId: string; created?: boolean } & By,
  tx?: EventTx,
): Promise<boolean> {
  return withEventsTx(tx, async (db) => {
    const key = { applicationCycleId: args.cycleId, domainId: args.domainId, formId: args.formId };
    if (await db.cycleDomainForm.findUnique({ where: { applicationCycleId_domainId_formId: key }, select: { id: true } })) {
      return false;
    }
    const link = await db.cycleDomainForm.create({ data: key, select: { id: true } });
    await emit(db, {
      type: "hiring.cycle.challenge_form.changed",
      entityId: link.id,
      actor: memberActor(args.actorId),
      data: { cycleId: args.cycleId, domainId: args.domainId, formId: args.formId, change: "added" },
      auditMetadata: { created: args.created ?? false },
      request: args.request,
    });
    return true;
  });
}

export async function unlinkChallengeForm(
  args: { link: { id: string; applicationCycleId: string; domainId: string; formId: string } } & By,
  tx?: EventTx,
): Promise<void> {
  await withEventsTx(tx, async (db) => {
    await db.cycleDomainForm.delete({ where: { id: args.link.id } });
    await emit(db, {
      type: "hiring.cycle.challenge_form.changed",
      entityId: args.link.id,
      actor: memberActor(args.actorId),
      data: {
        cycleId: args.link.applicationCycleId,
        domainId: args.link.domainId,
        formId: args.link.formId,
        change: "removed",
      },
      request: args.request,
    });
  });
}
