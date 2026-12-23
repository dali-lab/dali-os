import { prisma } from "~/lib/db.server";
import { emit, memberActor, withEvents } from "~/lib/events/emit.server";
import { cleanNote, isMemberScope } from "./closed";
import { notifyRescinded } from "./notify.server";

export type RescindResult = { ok: true; notified: number } | { error: string };

export async function rescindBinding(opts: {
  documentId: string;
  bindingId: string;
  note?: string | null;
  userId: string;
  request?: Request;
}): Promise<RescindResult> {
  const binding = await prisma.signingBinding.findUnique({
    where: { id: opts.bindingId },
    select: { documentId: true, versionId: true, scopeKey: true },
  });
  if (!binding || binding.documentId !== opts.documentId) return { error: "Agreement not found." };
  if (binding.scopeKey.startsWith("cycle:")) {
    return { error: "Change a hiring cycle's agreement from the cycle's setup." };
  }
  if (!isMemberScope(binding.scopeKey)) {
    return { error: "Withdraw a partner contract from the partner application." };
  }

  const rescinded = await withEvents(async (db) => {
    const { count } = await db.signingBinding.updateMany({
      where: { id: opts.bindingId, rescindedAt: null },
      data: {
        rescindedAt: new Date(),
        rescindNote: cleanNote(opts.note),
        rescindCount: { increment: 1 },
      },
    });
    if (count === 0) return false;
    await emit(db, {
      type: "signing.binding.rescinded",
      entityId: opts.bindingId,
      actor: memberActor(opts.userId),
      data: {
        documentId: binding.documentId,
        versionId: binding.versionId,
        scopeKey: binding.scopeKey,
      },
      request: opts.request,
    });
    return true;
  });
  if (!rescinded) return { error: "This agreement was already rescinded." };
  return { ok: true, notified: await notifyRescinded(opts.bindingId) };
}
