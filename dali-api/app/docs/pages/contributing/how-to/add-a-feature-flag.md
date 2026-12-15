---
title: "Add a feature flag"
description: "Gate a new or unfinished feature behind a flag."
questions: ["How do I add a feature flag?","How do I target a flag at a group of members?","What tests does a flag need?"]
---

Gate new or in-progress features behind a flag, not an ad-hoc boolean.

## Steps

1. Add one entry to `FEATURE_FLAGS` in `app/lib/feature-flags.ts`:

```ts
{
  key: "my-feature",
  label: "My feature",
  description: "What it does for a member. Ships off.",
}
```

2. Check it:
   - Client: `useFeatureFlag("my-feature")`.
   - Server: `isFeatureEnabled("my-feature", userId, roles, request)` from `app/lib/feature-flags.server.ts`.
3. Gate an MCP tool by setting `featureFlag` on its `McpTool` entry. A tool behind a flag that is off for the caller is hidden from `tools/list` and answers as an unknown tool.

## Targeting

Targeting is edited in Admin, Feature Flags: everyone, a role, or specific people. Flags default off. A flag that has rolled out can set `defaultEnabled` and `defaultEveryone` so a fresh environment matches production.

## Rules

- `evaluateFlag` stays in the client-safe `feature-flags.ts`, not a `.server` file, so its test needs no Prisma client.
- The database row is authoritative for targeting once it exists. The registry only seeds it.

## Tests

Test the flag-off path as well as the flag-on path.
