import { prisma } from "~/lib/db.server";
import { withEventsTx, type EventTx } from "~/lib/events/emit.server";
import { emitSessionUpdated } from "~/lib/offering-events.server";
import type { Prisma } from "~/generated/prisma/client";

/** Deletes session links to modules that aren't in `modules`. */
export async function pruneModuleLinks(
  where: Prisma.EducationSessionWhereInput,
  modules: { id: string }[],
  actorId: string,
  request?: Request,
  tx?: EventTx,
): Promise<void> {
  const linked = await (tx ?? prisma).educationSession.findMany({
    where: { ...where, journeyModuleIds: { isEmpty: false } },
    select: { id: true, offeringId: true, journeyModuleIds: true },
  });
  const current = new Set(modules.map((m) => m.id));
  const stale = linked.filter((s) => s.journeyModuleIds.some((id) => !current.has(id)));
  if (stale.length === 0) return;
  await withEventsTx(tx, async (db) => {
    for (const s of stale) {
      await db.educationSession.update({
        where: { id: s.id },
        data: { journeyModuleIds: s.journeyModuleIds.filter((id) => current.has(id)) },
      });
      await emitSessionUpdated(db, { sessionId: s.id, offeringId: s.offeringId, fields: ["journeyModuleIds"], actorId, request });
    }
  });
}

/** Drops the links sessions have to modules this journey no longer has. */
export function pruneJourneyModuleLinks(
  journeyId: string,
  modules: { id: string }[],
  actorId: string,
  request?: Request,
  tx?: EventTx,
): Promise<void> {
  return pruneModuleLinks({ offering: { journeyId } }, modules, actorId, request, tx);
}
