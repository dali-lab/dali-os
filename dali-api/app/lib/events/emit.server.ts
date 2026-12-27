import type { Prisma } from "~/generated/prisma/client";
import { prisma } from "~/lib/db.server";
import { runAfterCommit, withDeferredDbHooks } from "~/lib/db-transaction-hooks.server";
import { getClientIp } from "~/lib/rate-limit";
import { actorUserId, resolveActor, type ActorInput } from "./actor";
import { kickEventDispatch } from "./bus.server";
import { resolveAuditActions } from "./audit-spec";
import { eventDef, isEventType, type EventData, type EventType } from "./registry";

export { SYSTEM, memberActor, serviceActor, type ActorInput, type EventActor } from "./actor";

declare const eventTxBrand: unique symbol;
export type EventTx = Prisma.TransactionClient & { readonly [eventTxBrand]: true };

export const MAX_EMIT_MANY = 200;

export type EmitArgs<T extends EventType> = {
  type: T;
  entityId: string;
  actor: ActorInput;
  data: EventData<T>;
  request?: Request;
  auditMetadata?: Prisma.InputJsonObject;
  auditTargetId?: string;
};

export type AnyEmitArgs = { [T in EventType]: EmitArgs<T> }[EventType];

type TxOptions = { maxWait?: number; timeout?: number; isolationLevel?: Prisma.TransactionIsolationLevel };

export function withEvents<T>(fn: (tx: EventTx) => Promise<T>, opts?: TxOptions): Promise<T> {
  return withDeferredDbHooks(() => prisma.$transaction((tx) => fn(tx as EventTx), opts));
}

export function withEventsTx<T>(tx: EventTx | undefined, fn: (tx: EventTx) => Promise<T>): Promise<T> {
  return tx ? fn(tx) : withEvents(fn);
}

export const afterCommit = runAfterCommit;

function assertTransaction(tx: unknown): void {
  if (!tx || typeof (tx as { $connect?: unknown }).$connect === "function") {
    throw new Error("emit needs the transaction client from withEvents, not the global client");
  }
}

function build(args: AnyEmitArgs) {
  if (!isEventType(args.type)) throw new Error(`Unknown event type "${args.type}"`);
  const def = eventDef(args.type);
  const parsed = def.data.parse(args.data) as Prisma.InputJsonValue;
  const actor = resolveActor(args.actor);
  const userId = actorUserId(actor);
  const event = {
    type: args.type,
    entityType: def.entity,
    entityId: args.entityId,
    actorId: userId,
    actorKind: actor.kind,
    data: parsed,
  };
  const audits = resolveAuditActions(def.audit, parsed).map((action) => ({
    action,
    userId,
    targetId: args.auditTargetId ?? args.entityId,
    metadata: { ...(parsed as object), ...args.auditMetadata } as Prisma.InputJsonValue,
    ip: args.request ? getClientIp(args.request) : null,
    userAgent: args.request?.headers.get("User-Agent") ?? null,
  }));
  return { event, audits };
}

export async function emit<T extends EventType>(tx: EventTx, args: EmitArgs<T>): Promise<void> {
  assertTransaction(tx);
  const { event, audits } = build(args as AnyEmitArgs);
  await tx.event.create({ data: event });
  for (const audit of audits) await tx.auditLog.create({ data: audit });
  runAfterCommit(kickEventDispatch);
}

export async function emitMany(tx: EventTx, events: AnyEmitArgs[]): Promise<void> {
  assertTransaction(tx);
  if (events.length === 0) return;
  const built = events.map(build);
  for (let i = 0; i < built.length; i += MAX_EMIT_MANY) {
    const chunk = built.slice(i, i + MAX_EMIT_MANY);
    await tx.event.createMany({ data: chunk.map((b) => b.event) });
    const audits = chunk.flatMap((b) => b.audits);
    if (audits.length > 0) await tx.auditLog.createMany({ data: audits });
  }
  runAfterCommit(kickEventDispatch);
}
