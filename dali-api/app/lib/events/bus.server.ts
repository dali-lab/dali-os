import { publish, subscribe } from "~/lib/realtime-bus.server";

export const EVENTS_NEW_TOPIC = "events:new";

export function kickEventDispatch(): void {
  publish(EVENTS_NEW_TOPIC);
}

export function onEventDispatchKick(run: () => void): () => void {
  return subscribe(EVENTS_NEW_TOPIC, () => run());
}
