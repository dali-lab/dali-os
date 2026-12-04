import type { Prisma } from "~/generated/prisma/client";
import { prisma } from "~/lib/db.server";
import { logAuditEvent } from "~/lib/audit";
import { EVENTS, isEventType } from "~/lib/events/registry";
import { emit, memberActor, serviceActor, withEvents } from "~/lib/events/emit.server";
import { BadRequestError, ConflictError, ForbiddenError, HttpError, NotFoundError } from "~/lib/http-error";
import { checkRateLimit } from "~/lib/rate-limit";
import { isAdmin, isLabMemberOrAlum } from "~/lib/roles";
import { keyAllowsTool } from "~/mcp/tool-policy";
import { CLAIM_LEASE_MS } from "./lease";
import { generateWebhookSecret, webhookSecretBox } from "./secret.server";
import { parseWebhookUrl } from "./url.server";

export const MAX_WEBHOOKS_PER_OWNER = 10;
export const TEST_EVENT_LIMIT = { max: 5, windowMs: 60_000 };

export type WebhookOwner = { kind: "user"; userId: string } | { kind: "serviceAccount"; serviceAccountId: string };

export type WebhookView = {
  id: string;
  name: string;
  url: string;
  eventTypes: string[];
  createdAt: Date;
  disabledAt: Date | null;
  disabledReason: string | null;
  consecutiveFailures: number;
  lastDelivery: { status: string; at: Date } | null;
};

export type DeliveryView = {
  id: string;
  status: string;
  attempts: number;
  nextAttemptAt: Date;
  lastStatusCode: number | null;
  lastError: string | null;
  durationMs: number | null;
  deliveredAt: Date | null;
  createdAt: Date;
  event: { id: string; type: string; label: string; entityType: string; entityId: string; data: unknown };
};

const ownerWhere = (owner: WebhookOwner) =>
  owner.kind === "user" ? { userId: owner.userId } : { serviceAccountId: owner.serviceAccountId };

function requireSecretKey(): void {
  if (!webhookSecretBox.configured()) throw new ConflictError("Webhooks aren't set up on this server yet.");
}

export function normalizeEventTypes(input: string[]): string[] {
  const unique = [...new Set(input.map((t) => t.trim()).filter(Boolean))];
  if (unique.length === 0) throw new BadRequestError("Pick at least one event.");
  const unknown = unique.filter((t) => !isEventType(t));
  if (unknown.length > 0) throw new BadRequestError(`Unknown event types: ${unknown.join(", ")}.`);
  return unique.sort();
}

async function assertCanManage(owner: WebhookOwner, actorUserId: string): Promise<void> {
  if (owner.kind === "user") {
    if (owner.userId !== actorUserId) throw new ForbiddenError("You can only manage your own webhooks.");
    if (!(await isLabMemberOrAlum(actorUserId))) throw new ForbiddenError("Only members and alumni can create webhooks.");
    return;
  }
  if (!(await isAdmin(actorUserId))) throw new ForbiddenError("Only admins can manage service account webhooks.");
  const account = await prisma.serviceAccount.findUnique({
    where: { id: owner.serviceAccountId },
    select: { policy: true, disabledAt: true },
  });
  if (!account) throw new NotFoundError("Service account not found.");
  if (account.disabledAt) throw new ConflictError("This service account is turned off.");
  if (!keyAllowsTool("list_events", account.policy)) {
    throw new BadRequestError("This service account's policy can't receive events.");
  }
}

async function loadManaged(id: string, actorUserId: string) {
  const row = await prisma.webhookSubscription.findUnique({ where: { id } });
  if (!row) throw new NotFoundError("Webhook not found.");
  const owner: WebhookOwner = row.userId
    ? { kind: "user", userId: row.userId }
    : { kind: "serviceAccount", serviceAccountId: row.serviceAccountId! };
  const allowed = owner.kind === "user" ? owner.userId === actorUserId : await isAdmin(actorUserId);
  if (!allowed) throw new NotFoundError("Webhook not found.");
  return { row, owner };
}

function toView(
  row: {
    id: string;
    name: string;
    url: string;
    eventTypes: string[];
    createdAt: Date;
    disabledAt: Date | null;
    disabledReason: string | null;
    consecutiveFailures: number;
  },
  last?: { status: string; createdAt: Date } | null,
): WebhookView {
  return {
    id: row.id,
    name: row.name,
    url: row.url,
    eventTypes: row.eventTypes,
    createdAt: row.createdAt,
    disabledAt: row.disabledAt,
    disabledReason: row.disabledReason,
    consecutiveFailures: row.consecutiveFailures,
    lastDelivery: last ? { status: last.status, at: last.createdAt } : null,
  };
}

export async function createWebhook(args: {
  owner: WebhookOwner;
  actorUserId: string;
  name: string;
  url: string;
  eventTypes: string[];
  request?: Request;
}): Promise<{ webhook: WebhookView; secret: string }> {
  requireSecretKey();
  const name = args.name.trim();
  if (!name) throw new BadRequestError("Give the webhook a name.");
  if (name.length > 80) throw new BadRequestError("Names can be at most 80 characters.");
  const url = parseWebhookUrl(args.url).toString();
  const eventTypes = normalizeEventTypes(args.eventTypes);
  await assertCanManage(args.owner, args.actorUserId);

  const secret = generateWebhookSecret();
  const where = ownerWhere(args.owner);
  const row = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"webhook-cap:" + JSON.stringify(where)}))`;
    if ((await tx.webhookSubscription.count({ where })) >= MAX_WEBHOOKS_PER_OWNER) {
      throw new ConflictError(`At most ${MAX_WEBHOOKS_PER_OWNER} webhooks per owner. Delete one first.`);
    }
    return tx.webhookSubscription.create({
      data: { name, url, eventTypes, secretEnc: webhookSecretBox.encrypt(secret), ...where, createdById: args.actorUserId },
    });
  });
  await logAuditEvent({
    action: "webhook.create",
    userId: args.actorUserId,
    targetId: row.id,
    metadata: { ...where, url, eventTypes },
    request: args.request,
  });
  return { webhook: toView(row), secret };
}

export async function listWebhooks(owner: WebhookOwner, actorUserId: string): Promise<WebhookView[]> {
  await assertCanView(owner, actorUserId);
  const rows = await prisma.webhookSubscription.findMany({
    where: ownerWhere(owner),
    orderBy: { createdAt: "desc" },
    include: { deliveries: { orderBy: { createdAt: "desc" }, take: 1, select: { status: true, createdAt: true } } },
  });
  return rows.map((r) => toView(r, r.deliveries[0]));
}

async function assertCanView(owner: WebhookOwner, actorUserId: string): Promise<void> {
  const allowed = owner.kind === "user" ? owner.userId === actorUserId : await isAdmin(actorUserId);
  if (!allowed) throw new ForbiddenError("You can't see these webhooks.");
}

export async function getWebhook(id: string, actorUserId: string): Promise<WebhookView> {
  const { row } = await loadManaged(id, actorUserId);
  return toView(row);
}

export async function updateWebhook(args: {
  id: string;
  actorUserId: string;
  name?: string;
  url?: string;
  eventTypes?: string[];
  enabled?: boolean;
  request?: Request;
}): Promise<void> {
  const { row } = await loadManaged(args.id, args.actorUserId);
  const data: Prisma.WebhookSubscriptionUpdateInput = {};
  const changed: string[] = [];
  if (args.name !== undefined) {
    const name = args.name.trim();
    if (!name || name.length > 80) throw new BadRequestError("Names must be 1 to 80 characters.");
    data.name = name;
    changed.push("name");
  }
  if (args.url !== undefined) {
    data.url = parseWebhookUrl(args.url).toString();
    changed.push("url");
  }
  if (args.eventTypes !== undefined) {
    data.eventTypes = normalizeEventTypes(args.eventTypes);
    changed.push("eventTypes");
  }
  if (args.enabled === true && row.disabledAt) {
    if (row.userId && !(await isLabMemberOrAlum(row.userId))) throw new ConflictError("This webhook's owner is no longer a member.");
    if (row.serviceAccountId) {
      const account = await prisma.serviceAccount.findUnique({ where: { id: row.serviceAccountId }, select: { disabledAt: true } });
      if (account?.disabledAt) throw new ConflictError("This service account is turned off.");
    }
    Object.assign(data, { disabledAt: null, disabledReason: null, consecutiveFailures: 0 });
    changed.push("enabled");
  } else if (args.enabled === false && !row.disabledAt) {
    Object.assign(data, { disabledAt: new Date(), disabledReason: "manual" });
    changed.push("disabled");
  }
  if (changed.length === 0) return;
  await prisma.webhookSubscription.update({ where: { id: row.id }, data });
  await logAuditEvent({
    action: "webhook.update",
    userId: args.actorUserId,
    targetId: row.id,
    metadata: { changed },
    request: args.request,
  });
}

export async function deleteWebhook(args: { id: string; actorUserId: string; request?: Request }): Promise<void> {
  const { row } = await loadManaged(args.id, args.actorUserId);
  await prisma.webhookSubscription.delete({ where: { id: row.id } });
  await logAuditEvent({
    action: "webhook.delete",
    userId: args.actorUserId,
    targetId: row.id,
    metadata: { url: row.url },
    request: args.request,
  });
}

export async function revealWebhookSecret(args: { id: string; actorUserId: string; request?: Request }): Promise<string> {
  requireSecretKey();
  const { row } = await loadManaged(args.id, args.actorUserId);
  const secret = webhookSecretBox.decrypt(row.secretEnc);
  await logAuditEvent({ action: "webhook.secret.reveal", userId: args.actorUserId, targetId: row.id, request: args.request });
  return secret;
}

export async function rotateWebhookSecret(args: { id: string; actorUserId: string; request?: Request }): Promise<string> {
  requireSecretKey();
  const { row } = await loadManaged(args.id, args.actorUserId);
  const secret = generateWebhookSecret();
  await prisma.webhookSubscription.update({ where: { id: row.id }, data: { secretEnc: webhookSecretBox.encrypt(secret) } });
  await logAuditEvent({ action: "webhook.secret.rotate", userId: args.actorUserId, targetId: row.id, request: args.request });
  return secret;
}

export async function listDeliveries(args: { id: string; actorUserId: string; limit?: number }): Promise<DeliveryView[]> {
  const { row } = await loadManaged(args.id, args.actorUserId);
  const rows = await prisma.webhookDelivery.findMany({
    where: { subscriptionId: row.id },
    orderBy: { createdAt: "desc" },
    take: Math.min(args.limit ?? 50, 200),
    include: { event: { select: { id: true, type: true, entityType: true, entityId: true, data: true } } },
  });
  return rows.map((d) => ({
    id: d.id,
    status: d.status,
    attempts: d.attempts,
    nextAttemptAt: d.nextAttemptAt,
    lastStatusCode: d.lastStatusCode,
    lastError: d.lastError,
    durationMs: d.durationMs,
    deliveredAt: d.deliveredAt,
    createdAt: d.createdAt,
    event: {
      ...d.event,
      label: isEventType(d.event.type) ? EVENTS[d.event.type].label : d.event.type,
    },
  }));
}

export async function retryDelivery(args: { deliveryId: string; actorUserId: string }): Promise<void> {
  const delivery = await prisma.webhookDelivery.findUnique({
    where: { id: args.deliveryId },
    select: { id: true, status: true, subscriptionId: true },
  });
  if (!delivery) throw new NotFoundError("Delivery not found.");
  const { row } = await loadManaged(delivery.subscriptionId, args.actorUserId);
  if (row.disabledAt) throw new ConflictError("Turn the webhook back on before retrying a delivery.");
  if (delivery.status === "delivered") throw new ConflictError("That delivery already succeeded.");
  const now = new Date();
  const claimedUntil = new Date(now.getTime() + CLAIM_LEASE_MS);
  const { count } = await prisma.webhookDelivery.updateMany({
    where: {
      id: delivery.id,
      status: { not: "delivered" },
      OR: [{ status: "gave_up" }, { nextAttemptAt: { lte: now } }, { nextAttemptAt: { gt: claimedUntil } }],
    },
    data: { status: "pending", attempts: 0, nextAttemptAt: now },
  });
  if (count === 0) throw new ConflictError("That delivery is being sent right now. Try again in a few minutes.");
}

export async function sendTestEvent(args: { id: string; actorUserId: string }): Promise<void> {
  const { row } = await loadManaged(args.id, args.actorUserId);
  if (row.disabledAt) throw new ConflictError("Turn the webhook back on before sending a test event.");
  if (checkRateLimit(new Request("http://internal/webhook-test"), TEST_EVENT_LIMIT, `webhook-test:${row.id}`)) {
    throw new HttpError(429, "Too many test events. Try again in a minute.");
  }
  const account = row.serviceAccountId
    ? await prisma.serviceAccount.findUnique({ where: { id: row.serviceAccountId }, select: { userId: true } })
    : null;
  const actor = account ? serviceActor(account.userId) : memberActor(row.userId!);
  await withEvents(async (tx) => {
    await emit(tx, { type: "webhook.test", entityId: row.id, actor, data: {} });
  });
}

export async function disableWebhooksOfOffboardedMembers(): Promise<number> {
  const rows = await prisma.webhookSubscription.findMany({
    where: { disabledAt: null, userId: { not: null } },
    select: { id: true, userId: true },
  });
  if (rows.length === 0) return 0;
  const members = await prisma.dALIMember.findMany({
    where: { userId: { in: [...new Set(rows.map((r) => r.userId!))] } },
    select: { userId: true },
  });
  const present = new Set(members.map((m) => m.userId));
  const orphaned = rows.filter((r) => !present.has(r.userId!)).map((r) => r.id);
  if (orphaned.length === 0) return 0;
  const { count } = await prisma.webhookSubscription.updateMany({
    where: { id: { in: orphaned }, disabledAt: null },
    data: { disabledAt: new Date(), disabledReason: "owner_offboarded" },
  });
  return count;
}
