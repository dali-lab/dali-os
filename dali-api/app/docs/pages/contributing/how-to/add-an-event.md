---
title: "Add an event"
description: "Register an event and emit it from the one function that owns the change."
questions: ["How do I register a new event?","How do I emit an event from a change?","What pitfalls should I avoid with events?"]
---

An event is a durable, named record of a change, written in the same transaction as the change. API clients page through events with a cursor, and webhooks deliver them. Everything lives in `app/lib/events/`. The template is `moveTask` in `app/projects/lib/task-status.server.ts`, which emits `task.status.changed`.

## The API

```ts
import { emit, emitMany, withEvents, withEventsTx, afterCommit, memberActor, serviceActor, SYSTEM, type EventTx } from "~/lib/events/emit.server";
```

| Function | What it does |
| --- | --- |
| `withEvents(fn, opts?)` | Runs `fn` in one interactive transaction. Composes with `withDeferredDbHooks`. |
| `withEventsTx(tx, fn)` | Uses `tx` if the caller passed one, otherwise opens `withEvents`. Any owning function a caller may already run inside a transaction takes `tx?: EventTx` as its last parameter and uses this. |
| `afterCommit(cb)` | Runs `cb` after the outermost transaction commits, never on rollback, and immediately when there is no transaction. Use it for Slack, GitHub, `notify()`, email and Google calls. |
| `emit(tx, args)` | Writes one event, validated against its zod schema. Throws if `data` fails the schema, if the type is unknown, or if `tx` is the global client. |
| `emitMany(tx, events)` | One `createMany` for events and one for audit rows, in chunks of 200 so a large batch is safe. |

Actors are `memberActor(userId)`, `serviceActor(userId)`, `SYSTEM`, or an auth object with `{ user: { id } }`, which counts as a member.

## Before and after

```ts
export async function moveTask(args: MoveTaskArgs, tx?: EventTx) {
  // reads and planning happen BEFORE the transaction, on the global client
  await withEventsTx(tx, async (db) => {
    await db.task.update({ where: { id: taskId }, data: { status, position, activityAt: new Date() } });
    await emit(db, {
      type: "task.status.changed",
      entityId: taskId,
      actor: memberActor(actorId),
      data: { from: task.status, to: status, projectId: task.projectId },
      request: args.request,
    });
  });
  afterCommit(() => {
    void notifyTaskStatusChanged(taskId, actorId, status).catch(log);
  });
}
```

Callers keep calling `moveTask(args)`. A caller already inside `withEvents` passes its `tx` as the second argument.

## Register a new event

1. Add an entry to `app/lib/events/areas/<area>.ts`:

```ts
"hiring.decision.released": {
  label: "Hiring decision released",
  area: "hiring",
  entity: "Application",
  data: z.object({ cycleId: z.string(), decision: z.enum(["Accepted", "Rejected"]) }),
  visibility: "hiring-cycle-staff",
  audit: { action: "decision.release" },
},
```

`area` must equal the file's area. `entity` is the Prisma model name and becomes the entity type. `data` is the public payload: small ids and enums, never content bodies.

2. Add the visibility rule in `app/lib/events/visibility/<area>.server.ts`, reusing an existing access function:

```ts
export const HIRING_VISIBILITY = {
  "hiring-cycle-staff": (event, viewer, request) => canManageCycle(viewer.userId, event.entityId, request),
} as const satisfies Record<string, VisibilityRule>;
```

One rule per access pattern, not per event. Rule keys are global across areas, so name them specifically. A rule may depend only on the event's entity and actor, because `listEvents` caches per rule, entity type, entity id and actor id.

3. Emit it from exactly one function, with a literal `type: "..."` string.
4. Run `npm run docs:reference` so the [events reference](/reference/events) includes it.

## Move an audit call into the registry

Set `audit: { action: "<existing AuditAction>" }` on the event, delete the `logAuditEvent` call, and pass anything extra the old call put in `metadata` as `auditMetadata` on `emit`. The audit row gets the action, the actor as `userId`, the entity id as `targetId`, `{...data, ...auditMetadata}` as metadata, and the IP and user agent from `request`.

Once an event claims an action, `logAuditEvent` no longer compiles with it, so a leftover call is a type error. Audit is strict inside `withEvents`: a failed audit or event insert rolls the change back.

## Rules

- **One owner per event.** Emit from exactly one file. Reroute other writers through the owner and never give them their own `emit`. The ownership test scans every file that imports `events/emit.server`.
- **Literal types only.** `type` must be a string literal at the call site. A variable, shorthand or template string fails the ownership test. For `emitMany` over rows, put the literal in the mapped object.
- **No outside I/O inside `withEvents`**: no fetch, Slack, Google, GitHub, Gmail, `notify()` or `enqueueOutbound()`. The last two write through the global client, so they belong in `afterCommit`. The transaction holds a pool connection and Prisma's 5 second default timeout.
- **Reads first.** Do access checks, position lookups and similar reads before the transaction on the global client. Keep the transaction to writes plus `emit`.
- **Only `tx` inside the transaction.** Calling the global client in there opens a second connection, and its writes commit even if the transaction rolls back.
- **Bulk changes.** Use `emitMany`, which chunks large batches itself. For a change too big to list row by row, emit one `*.bulk_changed` event with the ids in `data`. `updateMany` returns no ids, so select them first inside the transaction.
- **What never emits:** sign-in, credentials, keys, pairing, and personal content such as mail, personal notes, personal Drive and private calendar bodies. Those stay `logAuditEvent` or nothing.
- **`data` is a public contract.** It is validated with zod on every emit, unknown keys are dropped, and it carries no bodies.
- Do not touch `dispatch.server.ts` or the job runner. Position and cursor behavior belongs to the event foundation.

## Tests

Unit test the owning function with `~/lib/db.server` mocked. Keep `withEventsTx` and `withEvents` real and mock only `emit`:

```ts
vi.mock("~/lib/db.server");
vi.mock("~/lib/events/emit.server", async (orig) => ({
  ...(await orig<typeof import("~/lib/events/emit.server")>()),
  emit: vi.fn().mockResolvedValue(undefined),
}));
db.$transaction = vi.fn((fn) => fn(db));

expect(emit).toHaveBeenCalledExactlyOnceWith(db, {
  type: "task.status.changed", entityId: "t1", actor: { kind: "member", userId: "u1" },
  data: { from: "Todo", to: "Done", projectId: "p1" }, request,
});
```

Also assert that:

- nothing is emitted when nothing changed,
- nothing is emitted and no side effect runs when the write throws,
- side effects run only after the transaction resolves,
- a passed `tx` is used instead of `$transaction`.

The shared database mock's `$transaction` returns `undefined`, so the callback never runs unless a test gives it a real implementation, as above.

Use an integration test (`*.integration.test.ts`, real Postgres) when the behavior relies on rollback together with the event. `app/lib/events/__tests__/events.integration.test.ts` is the example.

Registry-level tests already check that keys are unique across areas, that `area` matches the file, that every visibility key exists, that every claimed audit action exists and is claimed once, and that every event has exactly one emitter.

## Pitfalls

- Prisma's transaction client has a `$transaction` property at runtime that throws when called, so `emit` detects the global client by the presence of `$connect` instead.
- `TRUNCATE ... RESTART IDENTITY` does not reset `event_position_seq`. Integration tests must compare positions relative to a cursor and never assume absolute values.
- Postgres jsonb rejects a `"\u0000"` string, which is a handy way to force a failing audit insert in a test.
- Events do not send notifications. Keep existing `notify()` calls, moved into `afterCommit`.
