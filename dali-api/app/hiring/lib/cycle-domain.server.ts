import type { Prisma } from "~/generated/prisma/client";
import { prisma } from "~/lib/db.server";
import { emit, emitMany, MAX_EMIT_MANY, memberActor, SYSTEM, withEventsTx, type EventTx } from "~/lib/events/emit.server";

type By = { actorId?: string | null; request?: Request };
type CycleDomainFields = { isReady?: boolean; closeDate?: Date | null; rubricVersionId?: string | null };

const actorFor = (actorId?: string | null) => (actorId ? memberActor(actorId) : SYSTEM);
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

export async function setCycleDomain(
  args: { cycleId: string; domainId: string; data: CycleDomainFields; forced?: boolean } & By,
  tx?: EventTx,
): Promise<"added" | "updated" | "unchanged"> {
  const { cycleId, domainId, data } = args;
  const key = { domainId_applicationCycleId: { domainId, applicationCycleId: cycleId } };
  const existing = await prisma.domainApplicationCycle.findUnique({ where: key });
  const fields = Object.keys(data).filter(
    (k) => !existing || !same(existing[k as keyof typeof existing], data[k as keyof CycleDomainFields]),
  );
  if (existing && fields.length === 0) return "unchanged";
  const audit: Record<string, string | boolean | null> = {};
  if ("isReady" in data) audit.ready = data.isReady ?? false;
  if (args.forced) audit.forced = true;
  if ("rubricVersionId" in data) {
    audit.before = existing?.rubricVersionId ?? null;
    audit.after = data.rubricVersionId ?? null;
  }
  await withEventsTx(tx, async (db) => {
    if (existing) await db.domainApplicationCycle.update({ where: key, data });
    else await db.domainApplicationCycle.create({ data: { domainId, applicationCycleId: cycleId, ...data } });
    await emit(db, {
      type: "hiring.cycle.domain.updated",
      entityId: domainId,
      actor: actorFor(args.actorId),
      data: { cycleId, domainId, change: existing ? "updated" : "added", fields },
      auditMetadata: audit,
      request: args.request,
    });
  });
  return existing ? "updated" : "added";
}

export async function addCycleDomains(
  args: { cycleId: string; domainIds: string[] } & By,
  tx?: EventTx,
): Promise<void> {
  if (args.domainIds.length === 0) return;
  await withEventsTx(tx, async (db) => {
    const created = await db.domainApplicationCycle.createManyAndReturn({
      data: args.domainIds.map((domainId) => ({ applicationCycleId: args.cycleId, domainId })),
    });
    for (let i = 0; i < created.length; i += MAX_EMIT_MANY) {
      await emitMany(
        db,
        created.slice(i, i + MAX_EMIT_MANY).map((row) => ({
          type: "hiring.cycle.domain.updated" as const,
          entityId: row.domainId,
          actor: actorFor(args.actorId),
          data: { cycleId: args.cycleId, domainId: row.domainId, change: "added" as const, fields: [] },
          request: args.request,
        })),
      );
    }
  });
}

export async function removeCycleDomains(
  args: { cycleId: string; where: Prisma.DomainApplicationCycleWhereInput } & By,
  tx?: EventTx,
): Promise<string[]> {
  return withEventsTx(tx, async (db) => {
    const where = { ...args.where, applicationCycleId: args.cycleId };
    const rows = await db.domainApplicationCycle.findMany({ where, select: { domainId: true } });
    if (rows.length === 0) return [];
    await db.domainApplicationCycle.deleteMany({ where });
    for (let i = 0; i < rows.length; i += MAX_EMIT_MANY) {
      await emitMany(
        db,
        rows.slice(i, i + MAX_EMIT_MANY).map((row) => ({
          type: "hiring.cycle.domain.updated" as const,
          entityId: row.domainId,
          actor: actorFor(args.actorId),
          data: { cycleId: args.cycleId, domainId: row.domainId, change: "removed" as const, fields: [] },
          request: args.request,
        })),
      );
    }
    return rows.map((r) => r.domainId);
  });
}
