import { data, redirect } from "react-router";
import { prisma } from "~/lib/db.server";
import { BadRequestError, isHttpError } from "~/lib/http-error";
import {
  deleteWebhook,
  getWebhook,
  listDeliveries,
  retryDelivery,
  revealWebhookSecret,
  rotateWebhookSecret,
  sendTestEvent,
  updateWebhook,
} from "~/lib/webhooks/subscriptions.server";
import { listEventGroups } from "~/lib/webhooks/event-catalog.server";
import { webhookSecretBox } from "~/lib/webhooks/secret.server";

export type DeliveryRowDTO = {
  id: string;
  status: string;
  attempts: number;
  lastStatusCode: number | null;
  lastError: string | null;
  durationMs: number | null;
  createdAt: string;
  deliveredAt: string | null;
  eventType: string;
  eventLabel: string;
  entityType: string;
  entityId: string;
  data: unknown;
};

export async function loadWebhookDetail(id: string, actorUserId: string) {
  const webhook = await getWebhook(id, actorUserId);
  const [deliveries, owner, total, failed] = await Promise.all([
    listDeliveries({ id, actorUserId, limit: 50 }),
    prisma.webhookSubscription.findUnique({ where: { id }, select: { serviceAccountId: true } }),
    prisma.webhookDelivery.count({ where: { subscriptionId: id } }),
    prisma.webhookDelivery.count({ where: { subscriptionId: id, status: "gave_up" } }),
  ]);
  return {
    webhook: {
      id: webhook.id,
      name: webhook.name,
      url: webhook.url,
      eventTypes: webhook.eventTypes,
      createdAt: webhook.createdAt.toISOString(),
      disabled: webhook.disabledAt !== null,
      disabledReason: webhook.disabledReason,
      disabledAt: webhook.disabledAt?.toISOString() ?? null,
      consecutiveFailures: webhook.consecutiveFailures,
    },
    ownedByServiceAccount: owner?.serviceAccountId != null,
    deliveries: deliveries.map<DeliveryRowDTO>((d) => ({
      id: d.id,
      status: d.status,
      attempts: d.attempts,
      lastStatusCode: d.lastStatusCode,
      lastError: d.lastError,
      durationMs: d.durationMs,
      createdAt: d.createdAt.toISOString(),
      deliveredAt: d.deliveredAt?.toISOString() ?? null,
      eventType: d.event.type,
      eventLabel: d.event.label,
      entityType: d.event.entityType,
      entityId: d.event.entityId,
      data: d.event.data,
    })),
    counts: { total, failed },
    eventGroups: listEventGroups(),
    configured: webhookSecretBox.configured(),
  };
}

function text(form: FormData, key: string): string {
  const value = form.get(key);
  return typeof value === "string" ? value : "";
}

export type WebhookActionResult =
  | { updated: true }
  | { secret: string; rotated: boolean }
  | { tested: true }
  | { retried: true };

export async function runWebhookIntent(args: {
  id: string;
  form: FormData;
  actorUserId: string;
  request: Request;
}): Promise<WebhookActionResult | Response> {
  const { id, form, actorUserId, request } = args;
  const intent = text(form, "intent");
  const base = { id, actorUserId, request };

  if (intent === "rename") {
    await updateWebhook({ ...base, name: text(form, "name") });
    return { updated: true };
  }
  if (intent === "update-url") {
    await updateWebhook({ ...base, url: text(form, "url") });
    return { updated: true };
  }
  if (intent === "update-events") {
    await updateWebhook({ ...base, eventTypes: form.getAll("eventTypes").filter((v): v is string => typeof v === "string") });
    return { updated: true };
  }
  if (intent === "enable" || intent === "disable") {
    await updateWebhook({ ...base, enabled: intent === "enable" });
    return { updated: true };
  }
  if (intent === "delete") {
    await deleteWebhook(base);
    return redirect(text(form, "next") === "admin" ? "/admin/accounts/service-accounts" : "/settings/developer");
  }
  if (intent === "reveal") return { secret: await revealWebhookSecret(base), rotated: false };
  if (intent === "rotate") return { secret: await rotateWebhookSecret(base), rotated: true };
  if (intent === "test") {
    await sendTestEvent({ id, actorUserId });
    return { tested: true };
  }
  if (intent === "retry") {
    const deliveryId = text(form, "deliveryId");
    if (!deliveryId) throw new BadRequestError("Choose a delivery to retry.");
    await retryDelivery({ deliveryId, actorUserId });
    return { retried: true };
  }
  throw new BadRequestError("Unknown action.");
}

export function webhookErrorResponse(err: unknown) {
  if (isHttpError(err)) return data({ error: err.message }, { status: err.status });
  throw err;
}
