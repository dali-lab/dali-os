import { emit, memberActor, withEventsTx, type EventTx } from "~/lib/events/emit.server";
import { ensureDomainGroup } from "~/lib/groups.server";
import { DOMAIN_USAGE_COUNT_SELECT, describeDomainUsage } from "./domain-usage";

type Ctx = { actorId: string; request?: Request };

export async function createDomain(args: Ctx & { name: string }, tx?: EventTx) {
  const code = args.name.replace(/[^A-Za-z0-9]/g, "") || "Domain";
  const domain = await withEventsTx(tx, async (db) => {
    const created = await db.domain.create({ data: { name: args.name, code, displayName: args.name } });
    await emit(db, {
      type: "domain.created",
      entityId: created.id,
      actor: memberActor(args.actorId),
      data: { code: created.code },
      auditMetadata: { name: created.name, code: created.code },
      request: args.request,
    });
    return created;
  });
  await ensureDomainGroup(domain.id, domain.displayName);
  return domain;
}

export type DeleteDomainResult =
  | { kind: "not-found" }
  | { kind: "in-use"; blocking: string[] }
  | { kind: "ok"; name: string; code: string };

export async function deleteDomain(args: Ctx & { domainId: string }, tx?: EventTx): Promise<DeleteDomainResult> {
  return withEventsTx(tx, async (db) => {
    const domain = await db.domain.findUnique({
      where: { id: args.domainId },
      include: { _count: { select: DOMAIN_USAGE_COUNT_SELECT } },
    });
    if (!domain) return { kind: "not-found" as const };
    const blocking = describeDomainUsage(domain._count);
    if (blocking.length > 0) return { kind: "in-use" as const, blocking };
    await db.domain.delete({ where: { id: args.domainId } });
    await emit(db, {
      type: "domain.deleted",
      entityId: args.domainId,
      actor: memberActor(args.actorId),
      data: {},
      auditMetadata: { name: domain.name, code: domain.code },
      request: args.request,
    });
    return { kind: "ok" as const, name: domain.name, code: domain.code };
  });
}
