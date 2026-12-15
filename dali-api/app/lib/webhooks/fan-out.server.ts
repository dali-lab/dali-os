import { prisma } from "~/lib/db.server";
import { runAfterCommit } from "~/lib/db-transaction-hooks.server";
import { kickWebhookDelivery } from "~/lib/events/bus.server";
import type { DispatchTx, FanOut } from "~/lib/events/dispatch.server";
import { eventDef, isEventType } from "~/lib/events/registry";
import type { EventRow } from "~/lib/events/types";
import { VISIBILITY } from "~/lib/events/visibility.server";
import { runWithoutElevatedRoles } from "~/lib/elevated-roles.server";
import { isLabMember } from "~/lib/roles";
import { keyAllowsTool } from "~/mcp/tool-policy";

export type Pair = { subscriptionId: string; eventId: string };
export type MatchError = (eventId: string, label: string, error: unknown) => void;

const TEST_EVENT = "webhook.test";

export async function matchDeliveries(
  events: EventRow[],
  request: Request = new Request("http://internal/events-dispatch"),
  onError?: MatchError,
): Promise<Pair[]> {
  const types = [...new Set(events.map((e) => e.type))];
  const testIds = events.filter((e) => e.type === TEST_EVENT).map((e) => e.entityId);
  const subscriptions = await prisma.webhookSubscription.findMany({
    where: {
      disabledAt: null,
      OR: [{ eventTypes: { hasSome: types } }, ...(testIds.length ? [{ id: { in: testIds } }] : [])],
    },
    select: {
      id: true,
      eventTypes: true,
      userId: true,
      serviceAccount: { select: { userId: true, policy: true, disabledAt: true } },
    },
  });

  const ownerOk = new Map<string, Promise<boolean>>();
  const ownerAllowed = (sub: (typeof subscriptions)[number]): Promise<boolean> => {
    const key = sub.id;
    let hit = ownerOk.get(key);
    if (!hit) {
      hit = sub.serviceAccount
        ? Promise.resolve(sub.serviceAccount.disabledAt === null && keyAllowsTool("list_events", sub.serviceAccount.policy))
        : isLabMember(sub.userId!, request);
      ownerOk.set(key, hit);
    }
    return hit;
  };

  const visibleMemo = new Map<string, Promise<boolean>>();
  const visible = (event: EventRow, viewerId: string): Promise<boolean> => {
    if (!isEventType(event.type)) return Promise.resolve(false);
    const rule = eventDef(event.type).visibility;
    const check = VISIBILITY[rule];
    if (!check) return Promise.resolve(false);
    const key = `${rule}|${event.entityType}|${event.entityId}|${event.actorId ?? ""}|${viewerId}`;
    let hit = visibleMemo.get(key);
    if (!hit) {
      hit = runWithoutElevatedRoles(() => check(event, { userId: viewerId }, request));
      visibleMemo.set(key, hit);
    }
    return hit;
  };

  const pairs: Pair[] = [];
  for (const event of events) {
    for (const sub of subscriptions) {
      const subscribed = event.type === TEST_EVENT ? event.entityId === sub.id : sub.eventTypes.includes(event.type);
      if (!subscribed) continue;
      try {
        if (!(await ownerAllowed(sub))) continue;
        const viewerId = sub.serviceAccount?.userId ?? sub.userId!;
        if (await visible(event, viewerId)) pairs.push({ subscriptionId: sub.id, eventId: event.id });
      } catch (err) {
        if (!onError) throw err;
        onError(event.id, `subscription ${sub.id}`, err);
      }
    }
  }
  return pairs;
}

export async function insertDeliveries(tx: DispatchTx, committed: EventRow[], pairs: Pair[]): Promise<number> {
  const ids = new Set(committed.map((e) => e.id));
  const rows = pairs.filter((p) => ids.has(p.eventId));
  if (rows.length === 0) return 0;
  return tx.$executeRaw`
    INSERT INTO "WebhookDelivery" ("id", "subscriptionId", "eventId", "status", "attempts", "nextAttemptAt", "createdAt")
    SELECT gen_random_uuid()::text, v.sub, v.evt, 'pending'::"WebhookDeliveryStatus", 0, now(), now()
    FROM unnest(${rows.map((r) => r.subscriptionId)}::text[], ${rows.map((r) => r.eventId)}::text[]) AS v(sub, evt)
    JOIN "WebhookSubscription" s ON s.id = v.sub AND s."disabledAt" IS NULL
    ON CONFLICT ("subscriptionId", "eventId") DO NOTHING`;
}

export const webhookFanOut: FanOut = {
  prepare: (events, report) => matchDeliveries(events, undefined, report),
  commit: async (tx, events, prepared) => {
    if ((await insertDeliveries(tx, events, prepared as Pair[])) > 0) runAfterCommit(kickWebhookDelivery);
  },
  beforePrune: async (tx, cutoff) => {
    await tx.webhookDelivery.deleteMany({
      where: { event: { dispatchedAt: { not: null }, occurredAt: { lt: cutoff } } },
    });
  },
};
