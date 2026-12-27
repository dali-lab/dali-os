---
title: "Events and the cursor"
description: "Read what changed in DALI OS with a position cursor."
questions: ["How do I read what changed in DALI OS?","What does the cursor do?","Which events can I see?"]
---

An event is a durable, named record of a change, written in the same database transaction as the change. If the change rolls back, so does the event. Events are how you find out what happened without polling every list.

Two ways to consume them:

- **Pull** with the cursor on this page: `GET /api/v1/events`, or the `list_events` tool.
- **Push** with [webhooks](/building/webhooks).

The [events reference](/reference/events) lists every event type and its `data` fields.

## Shape of an event

```json
{
  "id": "cmiq8f2k30001abcd",
  "type": "task.status.changed",
  "occurredAt": "2026-12-04T15:02:11.000Z",
  "actor": { "kind": "member", "id": "cmhz1a9p40000abcd" },
  "entity": { "type": "Task", "id": "cmhz2b8q50000abcd" },
  "data": { "from": "review", "to": "done", "projectId": "cmhz3c7r60000abcd" },
  "position": "18342",
  "version": 1
}
```

| Field | Meaning |
| --- | --- |
| `id` | Unique id of the event. |
| `type` | The event type, like `task.status.changed`. |
| `occurredAt` | When the change was committed, as an ISO 8601 timestamp. |
| `actor.kind` | `member`, `service` or `system`. |
| `actor.id` | The user id behind the actor. `null` for `system`. |
| `entity` | The kind of record that changed, and its id. |
| `data` | A small payload of ids and codes. It never carries names, titles or content. |
| `position` | A string holding the event's place in the global order. |
| `version` | The envelope version. Always `1`. |

To get details, call a tool with your key using the ids. Every read then goes through the role checks.

## The cursor

```bash
curl "$DALI/api/v1/events?after=18342&types=task.status.changed&limit=100" \
  -H "Authorization: Bearer $DALI_KEY"
```

```json
{ "events": [ { "...": "..." } ], "next": "18390" }
```

| Parameter | Meaning |
| --- | --- |
| `after` | A position from a previous response's `next`. Returns events after it. |
| `types` | Comma-separated event types to include. |
| `limit` | Page size. Default 100, maximum 500. |

How to use it:

1. **Start from now.** Call without `after`. You get no events and a `next` holding the current position.
2. **Page forward.** Pass the last `next` as `after`. Store the new `next` after you handle each page.
3. **Wait and repeat.** An empty page returns the same `next` you sent.

Positions are strings that hold big integers. Compare them as numbers, and never as text. Events are numbered in order by a job that runs every minute, so an event can appear a minute or so after its change. Position order is the order to process in.

`next` advances past events you were not allowed to see, so a page can come back with fewer events than `limit`, or none, and still move the cursor forward.

A malformed `after` or a `limit` that is not a positive integer answers `400`.

## Who sees what

You only receive events you could see in the app. Each event type has a visibility rule, for example a task event is visible to people who can read that board. The rule runs for every event, so losing access to something stops its events immediately.

Events are kept for 30 days by default, an operator setting. Start from a position within that window. If `after` is older than the oldest event still kept, the response also carries `"gap": true`: events between your cursor and the first one returned were deleted.

## Same thing as a tool

`list_events` is a tool, and the route is a convenience over it. `POST /api/v1/tools/list_events` with the same parameters in the body returns the same result; there `types` is an array of strings. Keys with the `member_read` or `project` policy can read events. A `public_site` key cannot.
