---
title: "Add a job"
description: "Write a background job handler and register it."
questions: ["How do I add a background job?","How do I run a job by hand?","What rules must a job handler follow?","How does a job report failures?"]
---

Jobs run in-process on a 60 second tick, with a Postgres lease so only one machine runs each job.

## Steps

1. Write a handler in `app/jobs/<name>.server.ts` that takes a `JobContext` and returns a `JobResult`.
2. Add one entry to `JOBS` in `app/jobs/registry.ts`. The database row, the Admin panel row and the tick pickup all follow from that entry.

```ts
{
  name: "webhook-deliver",
  description: "Sends queued webhook deliveries and retries failed ones.",
  intervalMinutes: 1,
  settings: WEBHOOK_DELIVER_SETTINGS,
  handler: runWebhookDeliver,
}
```

## Context and settings

The handler receives `{ now, lastSuccessAt, settings }`. `settings` holds every key declared in the entry's `settings` array, resolved against the stored values. Declare a setting with `{ key, label, unit, min, max, default }`.

Set `enabledByDefault: false` for a job that should only run after an operator turns it on in Admin, Jobs.

## Report what happened

Return `{ items, failed, errors, note }`. Admin, Jobs shows all four, and runs that did work or failed are kept in the job's history.

- `items` counts work that went through, not rows found or attempted.
- `failed` counts work that did not go through. Collect it with `jobFailures()` from `app/jobs/failures.server.ts`, which logs each failure and keeps a few messages for `errors`.
- With `failed > 0` the run is recorded as a warning, or as an error when nothing went through. Either way `lastSuccessAt` does not advance, so a job that uses it as a cursor tries the same window again.
- Throw when the job cannot run at all, such as a missing credential in prod. Do not return a note for that, because a note reads as a healthy run.
- Use `note` for a short line on what the run did or why it did nothing ("no current term", "not prod").
- Don't catch an error in a helper and return nothing. Return an outcome the job can count, or let it throw.

```ts
const failures = jobFailures("task-due-reminders");
for (const reminder of due) {
  try {
    await send(reminder);
    sent += 1;
  } catch (err) {
    failures.record(`reminder ${reminder.id}`, err);
  }
}
return { items: sent, ...failures.result() };
```

## Rules

- The `ScheduledJob` row is authoritative for interval, settings and the enabled toggle once it exists. The registry only seeds defaults, so changing a default in code does not change an existing row.
- Handlers must be idempotent. The lease recovers a crashed run by running the job again.
- Keep the work per tick bounded, well under the 5 minute lease.
- Send email and Slack through `enqueueOutbound()`, and notify people through `notify()`.

## Run it by hand

- `POST /internal/jobs/tick` with an `x-jobs-secret` header or an Admin session.
- **Run now** in Admin, Jobs.

Digest jobs gate themselves on the wall clock, so Run now outside the send window does nothing by design.

## Tests

Test the handler with `~/lib/db.server` mocked. Cover the idempotent rerun, the bounded batch, and what the job returns when some or all of its work fails. Use an integration test when the behavior depends on the database itself, such as locking.
