---
title: "Add a notification type"
description: "Register a notification event and send it with notify()."
questions: ["How do I add a notification type?","How do I send it with notify()?","What tests does a notification need?"]
---

Settings, preference matching and digest grouping all derive from one registry, so a new type is one entry plus one call.

## Steps

1. Add an entry to `app/lib/notification-events.ts`.
2. Dispatch it with `notify()` from `app/lib/notify.server.ts`.

```ts
"webhook.disabled": {
  kind: "General",
  area: "Developer",
  label: "Webhook turned off",
  description: "When a webhook you own is turned off after repeated failures.",
  defaults: { inApp: true, desktop: false, slackDm: false, email: "Instant" },
},
```

```ts
await notify({
  eventType: "webhook.disabled",
  message: { vars: { itemTitle: sub.name }, link: "/settings/developer" },
  recipients: [{ userId }],
});
```

## Rules

- Never write `prisma.notification` directly for a notification members see. Everything goes through `notify()`.
- Pick defaults that keep behavior the same for people with no preference rows.
- Renaming an `eventType` means backfilling both `Notification` and `NotificationPreference`.
- Registry `timeSensitive` marks an event urgent for the desktop app. The desktop `desktop` preference gates banners per event.
- Email and Slack are enqueued through the outbox for you. Slack direct messages send only in production, unless `NOTIFY_SLACK_DM_OVERRIDE=1` is set.
- Inside a database transaction, call `notify()` from `afterCommit` (see [Add an event](/contributing/how-to/add-an-event)), because it writes through the global client.
- UI copy follows the copy rules: plain language, sentence case, no em dashes.

## Tests

Assert who is notified, with which event type, and that nothing is sent when the triggering write fails.
