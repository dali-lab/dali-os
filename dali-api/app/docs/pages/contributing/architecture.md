---
title: "Architecture"
description: "The stack, how the app is laid out, and the systems every feature plugs into."
questions: ["How is the app laid out?","How do two machines avoid running the same background job?","How do I send an email or Slack message from feature code?"]
---

## Stack

| Layer | Technology |
| --- | --- |
| App | React Router 7 (full-stack), React 19, TypeScript |
| Database | Postgres 16 on Neon, through Prisma 7 and `@prisma/adapter-pg` in every environment (`app/lib/db.server.ts`) |
| Realtime documents | Hocuspocus server, Yjs, BlockNote editor |
| Redis | `ioredis`, optional locally and on staging, present in production |
| Auth | Passwordless sign-in (email code, magic link, passkeys) on BetterAuth |
| AI | Anthropic SDK, first-party key or the Dartmouth Chat gateway |
| Styling | Tailwind CSS 4, tokens in `app/app.css` |
| Hosting | Fly.io, with Neon for the database |

One process serves the UI, the JSON API, the MCP server, the Hocuspocus collab server and the background job runner.

## Repo layout

```text
dali-api/        the app
  app/
    <area>/      hiring, projects, members, mentorship, partners, calendar, rooms, education, signing, ...
    jobs/        background job handlers and registry.ts
    collab/      Hocuspocus server, Yjs persistence, legacy TipTap decode
    mcp/         MCP tools, resources, prompts, tool policy
    public-api/  routes dali.website reads, under /api/v1/public
    help/        help articles (Markdown)
    docs/        these developer docs (Markdown) and their loader
    lib/         shared server and client code
    routes/      auth, portal, OAuth, uploads, notifications, AI, /api/v1
  prisma/        schema.prisma, migrations/, seed.ts
  e2e/           Playwright specs
  integration/   real-Postgres test harness
desktop/         Tauri v2 shell
ios/             SwiftUI app
mobile/          Expo React Native member app
inference/       Modal apps (Python)
jobx-extension/  Chrome extension
specs/           design documents
```

## Documents and collaboration

Documents sync through the Hocuspocus server (`app/collab/server.ts`) using Yjs, with Postgres for persistence and Redis for fan-out when `REDIS_URL` is set. There is one shared `<DocEditor>` in `app/components/doc/`, with capability presets in `features.ts`. Server reads go through `app/collab/read.ts`.

- Saves go through `app/collab/save-queue.ts` instead of Hocuspocus's own debouncer. It retries a failed save for several minutes and keeps the document in memory meanwhile.
- Legacy TipTap-era content converts lazily when a document loads (`app/collab/persistence.ts`). The decode layer in `app/collab/legacy/` reads old `"default"` fragments for good, so it stays.
- Never decode a live Y.Doc on the server without cloning it first. y-prosemirror deletes content it cannot decode, and Hocuspocus broadcasts the deletion.
- Schema changes to collaboratively edited documents can pass local tests and still break sync in production. Flag them in the pull request.
- `@tiptap/pm` is BlockNote's ProseMirror and is fine to import. Do not use the other `@tiptap/*` packages for new work.

## Background jobs

An in-process runner ticks every 60 seconds (`app/jobs/`). A Postgres compare-and-set lease on `ScheduledJob` rows keeps two machines from running the same job, with no Redis involved. The `ScheduledJob` row is authoritative for interval and settings once it exists, and operators edit both in Admin, Jobs. See [Add a job](/contributing/how-to/add-a-job).

## Outbound messages

Email, Slack direct messages and Slack channel posts go through the outbox: `enqueueOutbound()` in `app/lib/outbound.server.ts`, drained by a job. Dedup keys are built in `app/lib/outbound-keys.server.ts`. Never put a credential or a one-time URL in a key, because keys outlive message bodies. Feature code does not call `sendEmail` or the Slack client directly.

The drain ends in `sendEmail`, which handles environment safety itself: development skips, staging redirects to a test inbox. Slack direct messages are production only.

## Notifications

`notify()` (`app/lib/notify.server.ts`) delivers to three channels by each person's preferences: in-app, email or digest, and Slack direct message. Email and Slack go through the outbox. The desktop app layers native banners over the in-app feed, gated per event by a `desktop` sub-preference. See [Add a notification type](/contributing/how-to/add-a-notification-type).

## Auth

Sign-in is passwordless on BetterAuth (`app/lib/betterauth.server.ts`): an email code, a magic link or a passkey. `requireAuth` (`app/lib/auth.ts`) resolves BetterAuth sessions from a cookie or a bearer token. New auth code targets BetterAuth only. Never log tokens, session cookies, OAuth codes, sign-in codes or magic links.

Two other kinds of caller exist alongside people:

- OAuth grants for MCP clients, issued by DALI OS itself under `/oauth/*`.
- API keys for scripts and bots, used on `/api/v1`. See [API keys](/building/api-keys).

## MCP server and HTTP API

`/mcp` (`app/routes/mcp.ts`) is the MCP server. Tools live in `app/mcp/tools/` and are spread into `REGISTRY_TOOLS` in `app/mcp/registry.ts`, the only list the route dispatches from. `/api/v1/tools` serves the same registry over plain HTTP for API keys. Both end in `dispatchTool` (`app/mcp/dispatch.server.ts`), so role checks, scopes and audit are shared. Per-tool audience and key rules live in `app/mcp/tool-policy.ts`. See [Add an MCP tool](/contributing/how-to/add-an-mcp-tool).

## Events and webhooks

Every domain change emits a named event inside the same database transaction as the change (`app/lib/events/`). A dispatch job numbers committed events in order, which gives clients a cursor, and fans them out to webhook subscriptions (`app/lib/webhooks/`). See [Add an event](/contributing/how-to/add-an-event) and [Events](/building/events).

## Realtime bus

Server-sent event streams share one realtime bus (`app/lib/realtime-bus.server.ts`). With Redis it carries messages between machines. Without it, it falls back to the one process. Streams are built with `busEventStream` from `app/lib/sse.server.ts`. See [Add an SSE route](/contributing/how-to/add-an-sse-route).

## Feature flags

New or unfinished features sit behind a flag defined in `app/lib/feature-flags.ts`, checked with `useFeatureFlag("key")` on the client or `isFeatureEnabled(...)` on the server. Targeting (everyone, by role, by user) is edited in Admin, Feature Flags, and flags default off. See [Add a feature flag](/contributing/how-to/add-a-feature-flag).

## Help articles

Markdown files in `app/help/articles/` are served at `/help/articles/<slug>` and read by Ask DALI and MCP clients through the `read_help` tool. A pull request that changes what members can do, or where they do it, updates the matching article. See [Add a help article](/contributing/how-to/add-a-help-article).

## Public API for dali.website

`/api/v1/public/*` (`app/public-api/`) serves the public website. It returns a deliberately narrow projection and fails closed without a key. Never widen it to raw models. See [Public API](/building/public-api).

## Design system

`STYLE_GUIDE.md` at the repo root holds the design rules, and its token tables are generated from `app.css` by `npm run docs:style`. Colors are tokens, never hex values or raw Tailwind palette colors. Reuse shared components from `app/components/` and `app/components/ui/` before building a new one.
