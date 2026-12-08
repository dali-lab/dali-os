import { publish, subscribe } from "~/lib/realtime-bus.server";

export const EVENTS_NEW_TOPIC = "events:new";

export function kickEventDispatch(): void {
  publish(EVENTS_NEW_TOPIC);
}

export function onEventDispatchKick(run: () => void): () => void {
  return subscribe(EVENTS_NEW_TOPIC, () => run());
}

export const WEBHOOKS_DUE_TOPIC = "webhooks:due";

export function kickWebhookDelivery(): void {
  publish(WEBHOOKS_DUE_TOPIC);
}

export function onWebhookDeliveryKick(run: () => void): () => void {
  return subscribe(WEBHOOKS_DUE_TOPIC, () => run());
}
