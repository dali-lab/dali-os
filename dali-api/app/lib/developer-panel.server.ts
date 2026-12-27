import { listApiKeys, MAX_KEYS_PER_OWNER, type KeyOwner } from "~/lib/api-keys.server";
import { currentTerm } from "~/lib/roles";
import { listWebhooks, MAX_WEBHOOKS_PER_OWNER, type WebhookOwner } from "~/lib/webhooks/subscriptions.server";
import { listEventGroups, type EventGroup } from "~/lib/webhooks/event-catalog.server";
import { webhookSecretBox } from "~/lib/webhooks/secret.server";

export type KeyRowDTO = {
  id: string;
  name: string;
  prefix: string;
  access: "read" | "write";
  status: "active" | "expired";
  createdAt: string;
  expiresAt: string | null;
  lastUsedAt: string | null;
};

export type WebhookRowDTO = {
  id: string;
  name: string;
  url: string;
  eventLabels: string[];
  disabled: boolean;
  disabledReason: string | null;
  disabledAt: string | null;
  consecutiveFailures: number;
  lastDeliveryAt: string | null;
};

export type DeveloperPanelData = {
  keys: KeyRowDTO[];
  webhooks: WebhookRowDTO[];
  termEndsAt: string | null;
  webhooksConfigured: boolean;
  eventGroups: EventGroup[];
  limits: { keys: number; webhooks: number };
};

export async function loadDeveloperPanel(owner: KeyOwner & WebhookOwner, actorUserId: string): Promise<DeveloperPanelData> {
  const [keys, webhooks, term] = await Promise.all([listApiKeys(owner), listWebhooks(owner, actorUserId), currentTerm()]);
  const eventGroups = listEventGroups();
  const labelOf = new Map(eventGroups.flatMap((g) => g.events.map((e) => [e.type, e.label] as const)));
  return {
    keys: keys
      .filter((k) => k.status !== "revoked")
      .map((k) => ({
        id: k.id,
        name: k.name,
        prefix: k.prefix,
        access: k.access,
        status: k.status === "expired" ? "expired" : "active",
        createdAt: k.createdAt.toISOString(),
        expiresAt: k.expiresAt?.toISOString() ?? null,
        lastUsedAt: k.lastUsedAt?.toISOString() ?? null,
      })),
    webhooks: webhooks.map((w) => ({
      id: w.id,
      name: w.name,
      url: w.url,
      eventLabels: w.eventTypes.map((t) => labelOf.get(t) ?? t),
      disabled: w.disabledAt !== null,
      disabledReason: w.disabledReason,
      disabledAt: w.disabledAt?.toISOString() ?? null,
      consecutiveFailures: w.consecutiveFailures,
      lastDeliveryAt: w.lastDelivery?.at.toISOString() ?? null,
    })),
    termEndsAt: term && term.endDate > new Date() ? term.endDate.toISOString() : null,
    webhooksConfigured: webhookSecretBox.configured(),
    eventGroups,
    limits: { keys: MAX_KEYS_PER_OWNER, webhooks: MAX_WEBHOOKS_PER_OWNER },
  };
}
