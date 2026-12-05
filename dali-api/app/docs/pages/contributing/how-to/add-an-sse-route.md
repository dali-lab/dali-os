---
title: "Add an SSE route"
description: "Stream live changes to the browser through the realtime bus."
questions: ["How do I add a live stream route?","What does the stream send?","Why does a stream only work across machines in production?"]
---

Every server-sent event stream in the app is built on the realtime bus. Do not write a per-route poller.

## Steps

1. Pick a topic name and a small helper that publishes to it.
2. Publish to the topic whenever the data changes.
3. Add a route whose loader authenticates, checks access, and returns `busEventStream`.

```ts
// app/lib/activity-events.server.ts
export const activityTopic = (activityId: string) => `activity:${activityId}`;
export const publishActivityChange = (activityId: string) => publish(activityTopic(activityId));
```

```ts
// app/routes/api.activities.$id.stream.ts
export async function loader({ request, params }: Route.LoaderArgs) {
  const auth = await requireAuth(request);
  if (!auth.ok) return new Response("Unauthorized", { status: 401 });
  // ...check the caller may see this activity, return 404 otherwise
  return busEventStream(request, [activityTopic(params.id)]);
}
```

Register the route in `app/routes.ts`.

## What the stream sends

`busEventStream(request, topics, { syncMs, carryData })` emits a `change` event whenever a topic is published and a `sync` event every `syncMs` (5 minutes by default). A client that reconnects sends `Last-Event-ID` and gets an immediate `sync`, because publishes while it was away never reached it. The client should refetch on both events.

By default the event carries no payload, so the client refetches through a normal loader and every read still goes through its access checks. Set `carryData` only for streams of ephemeral events the client cannot refetch.

## Redis

With `REDIS_URL` set, the bus carries messages between machines. Without it, publishers and subscribers must share a process. Staging and local have no Redis, so cross-machine behavior only shows up in production.

## Tests

Test the access check and the 401 and 404 paths. The bus has a test reset helper, `__resetRealtimeBusForTests`.
