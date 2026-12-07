import { emit, memberActor, withEventsTx, type EventTx } from "~/lib/events/emit.server";

export async function markMemberOnboarded(userId: string, at = new Date(), tx?: EventTx): Promise<void> {
  await withEventsTx(tx, async (db) => {
    const { count } = await db.dALIMember.updateMany({
      where: { userId, onboardedAt: null },
      data: { onboardedAt: at },
    });
    if (count === 0) return;
    await emit(db, { type: "member.onboarded", entityId: userId, actor: memberActor(userId), data: {} });
  });
}

export async function setFigmaInvited(
  args: { userId: string; invited: boolean; actorId: string; request?: Request },
  tx?: EventTx,
): Promise<void> {
  await withEventsTx(tx, async (db) => {
    await db.user.update({
      where: { id: args.userId },
      data: { figmaInvitedAt: args.invited ? new Date() : null },
    });
    await emit(db, {
      type: "member.figma_invite.set",
      entityId: args.userId,
      actor: memberActor(args.actorId),
      data: { invited: args.invited },
      request: args.request,
    });
  });
}
