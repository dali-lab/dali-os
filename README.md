# DALI OS

Internal operations platform for DALI Lab. One React Router 7 app (`dali-api/`) serves the UI, the JSON API, the MCP server, and the Hocuspocus realtime collab server. Native clients (desktop, iOS, the mobile member app, two Chrome extensions) and a Modal transcription service live alongside it in this repo.

Covers hiring, projects and sprints, members and mentorship, alumni, partners, calendar, rooms and booking links, education and journeys, Drive (docs and files), forms, signing, expenses, payroll, and lab-wide notifications.

## Stack

| Layer | Tech |
|---|---|
| App | React Router 7 (full-stack), React 19, TypeScript |
| DB | Postgres 16 on Neon, Prisma 7 (`@prisma/adapter-pg` in all environments) |
| Realtime | Hocuspocus + Yjs, BlockNote editor. Redis (`REDIS_URL`) fans collab updates and SSE events across machines; prod has it, staging and local run single-process without it |
| AI | Anthropic SDK, first-party key or the Dartmouth Chat gateway (`app/lib/ai.server.ts`) |
| Auth | Passwordless on BetterAuth: email code, magic link and passkeys (`app/lib/betterauth.server.ts`) |
| Jobs | In-process 60s runner, Postgres lease for cross-machine dedup (no Redis) |
| Styling | Tailwind CSS 4, design system in `STYLE_GUIDE.md` |
| Runtime | Node 22, npm |
| Tests | Vitest (unit and integration), Playwright (e2e), pytest (`inference/`) |
| Deploy | Fly.io, branches `staging` → `prod`. Modal for `inference/` |

## Repo layout

```
dali-api/               the app (see dali-api/README.md)
  app/
    hiring/             cycles, reviewers, interviews, delibs, decisions
    projects/           project workspaces, epics, sprints, tasks
    members/            directory, profiles
    mentorship/         pairs, mentor notes
    alumni/             alumni roster and outreach
    partners/           partner CRM + partner portal
    calendar/           meetings, scheduling, check-in
    booking/            public booking links
    rooms/              room bookings, iPad door displays
    ems/                booking sources for the EMS extension
    education/          offerings, sessions, assignments
    journeys/           self-paced learning journeys
    forms/              form builder and responses
    signing/            agreements and e-signatures
    paperwork/          a member's forms and agreements to complete
    expenses/           expenses, cards, receipts
    activities/         time-boxed lab activities
    community/          gallery, opportunities
    ask/                Ask DALI assistant
    core/               Core hub: process-level admin (comms, staffing, term forms)
    admin/              Admin hub: system-level admin (payroll, access, flags, jobs)
    email/              templates, senders, outbound messages
    jobs/               background job handlers + registry
    collab/             Hocuspocus server, Yjs persistence, legacy TipTap decode
    mcp/                MCP tools, resources, prompts
    public-api/         key-authenticated endpoints for the public site
    slack/              bug-report bot (see slack/README.md)
    wallet/             Apple/Google wallet passes (see wallet/SETUP.md)
    help/               help articles (Markdown, see help/README.md)
    docs/               developer docs rendered at /docs
    routes/             auth, portal, oauth, uploads, notifications, AI
    components/ hooks/ lib/ types/   shared code
  prisma/               schema.prisma, migrations/, seed.ts
  e2e/                  Playwright specs
  integration/          integration test harness (real Postgres)
  docs/                 setup notes for specific pipelines
inference/              Modal apps: meeting transcription + diarization today (Python, uv)
desktop/                Tauri v2 shell (macOS, Linux, Windows)
ios/                    SwiftUI app (iPad room display, iPhone placeholder)
mobile/                 Expo React Native member app (iOS and Android)
jobx-extension/         Chrome extension: fill JobX timesheets from DALI OS
ems-extension/          Chrome extension: book EMS rooms for course sessions
specs/                  design docs; specs/archive/ holds superseded plans
.github/workflows/      CI/CD
docker-compose.yml      local Postgres + app + Prisma Studio
```

## Local dev

Prereqs: Docker, Node 22, and `dali-api/.env` populated from `dali-api/.env.example`.

```bash
docker compose up
```

Brings up Postgres, runs `prisma db push --force-reset && prisma db seed`, then starts the dev server on `:3001`, the collab server on `:3002`, and Prisma Studio on `:5555`.

Bare metal (your own Postgres):

```bash
cd dali-api
npm install
npx prisma generate
npm run db:reset:local   # destroys local DB
npm run dev
```

Skip login during dev at `/dev-login` (only when `NODE_ENV` is `development` or `test`).

## Commands

Run from `dali-api/`.

| Task | Command |
|---|---|
| Unit tests | `npm test` |
| Integration tests | `DATABASE_URL=<throwaway local db> npm run test:integration` (real Postgres) |
| Coverage | `npm run test:coverage` |
| E2E tests | `npm run test:e2e` (needs a seeded Postgres; with `CI=1` it runs against a prior `npm run build`) |
| Typecheck | `npm run typecheck` |
| Lint | `npm run lint` |
| Build | `npm run build` |
| Dev server | `npm run dev` |
| Reset local DB | `npm run db:reset:local` |

Lint is ESLint with the `react-hooks` rules and rules that block native form controls in favor of the shared components. There is no Prettier.

## Environments

| Env | Branch | Fly app | Neon branch | DB on deploy |
|---|---|---|---|---|
| Staging | `staging` | `dali-api-staging` | `staging` | restore from prod → migrate |
| Prod | `prod` | `dali-api-prod` | `production` | migrate only |
| Preview | PR head | `dali-api-pr-<N>` | `preview-pr-<N>` | wipe → migrate → seed |

PRs merge to `staging`. `promote-to-prod.yml` fast-forwards `prod` when a write-access user comments `/push` on a staging → prod PR. Previews come from `preview-deploy.yml` when a PR has the `preview` label and tear down on close. `deploy-inference.yml` deploys `inference/` to Modal on pushes to either branch that touch it.

## Database & migrations

- Edit `prisma/schema.prisma`, then `npx prisma migrate dev --name <change>`.
- Commit schema and migration in the same PR.
- Never edit or delete an applied migration. Fix forward with a new one.
- Flag data-losing migrations (drops, non-null without default) in the PR description.

Runtime uses the pooled `DATABASE_URL`. `prisma migrate` needs a non-pooled URL; `prisma.config.ts` derives it from `DATABASE_URL` or honors an explicit `DIRECT_URL`. Full detail: `dali-api/prisma/MIGRATIONS.md`.

## CI gates

Failures on these block merge:

- `test.yml`: Vitest unit tests, Vitest integration tests (`*.integration.test.ts`, real Postgres), Playwright against a Postgres service container, typecheck and lint, plus `inference/` pytest. Unit coverage lands in the run summary and the `coverage-report` artifact.
- `build-check.yml`: Docker build via flyctl.
- `satellites.yml`: mobile typecheck, desktop tests and iOS tests, each only when its package changes.
- `migration-check.yml`: schema drift, deleted-migration guard, pgfence safety analysis.
- `codeql.yml`: static security scan.
- `preview-deploy.yml`: Neon + Fly preview, opt-in with the `preview` label (blocks only when it fails on its own).

`claude.yml`, `claude-ci-fix.yml`, and `claude-auto-merge.yml` run Claude on issues and PRs; their conventions are in `CLAUDE.md`.

## Auth surface

- `/login`: one sign-in for everyone (lab members, applicants and students, partners) by email code, magic link or passkey. `/signup` creates an account.
- `/portal/*`: applicant and student portal (hiring applications, education offerings).
- `/partner/*`: partner portal.
- `/oauth/*`: DALI OS is an OAuth provider for MCP clients (`authorize`, `token`, `revoke`, `register`).
- `/auth/pair/*`, `/auth/handoff`, `/link`: device pairing for the desktop and mobile apps.
- `/api/v1/*`: HTTP API for API keys (`dali_pat_` personal, `dali_sak_` service account): tools, events, and `/api/v1/public/*` for the public website (a `public_site` service key). Keys never work on `/mcp`, and sessions never work here.

Browser auth uses the BetterAuth session cookie; bearer clients send BetterAuth or OAuth tokens. `requireAuth` (`app/lib/auth.ts`) resolves BetterAuth sessions only. Never log sign-in codes, magic links, session ids, OAuth codes, or `.env` contents.

## Realtime / collab

Documents are CRDT-synced through the Hocuspocus server (`app/collab/server.ts`) using Yjs, with Postgres for persistence and Redis for fan-out when `REDIS_URL` is set. The editor is BlockNote; `app/collab/legacy/` decodes pre-BlockNote TipTap content on load and stays for good. Never decode a live Y.Doc server-side without cloning it first. Schema changes to collaboratively edited documents can pass tests locally and still break sync in prod. Flag them in the PR description.

## Jobs, notifications, flags

- Background jobs: one handler plus one entry in `app/jobs/registry.ts`. Intervals and settings are edited in Admin → Jobs.
- Notifications: one entry in `app/lib/notification-events.ts`, dispatched through `notify()`. Channels are in-app, email or digest, and Slack DM, with desktop banners layered on the in-app feed.
- Outbound email and Slack messages go through the outbox (`enqueueOutbound()` in `app/lib/outbound.server.ts`), drained by a job.
- Feature flags: one entry in `app/lib/feature-flags.ts`, targeting edited in Admin → Feature Flags. Flags default off.

## Native clients

- `desktop/`: Tauri v2 shell around the hosted app. Native notifications, tray, auto-update, device-pairing sign-in. Releases cut from a version bump on `prod` via `desktop-release.yml`. See `desktop/README.md`.
- `ios/`: SwiftUI iPad door display and wallet-pass check-in. See `ios/README.md`.
- `mobile/`: Expo React Native member app (iOS and Android) reading `/api/mobile/*`. `mobile-release.yml` ships an EAS build or OTA update from `prod`. See `mobile/README.md`.
- `jobx-extension/`: Chrome extension that fills Dartmouth JobX timesheets from logged hours. See its README.
- `ems-extension/`: Chrome extension for Core and Admin that books Dartmouth EMS rooms for course sessions. See its README.

## Pointers

- `CLAUDE.md`: project conventions for Claude sessions and PRs.
- `CONTRIBUTING.md`: workflow for contributors.
- `dali-api/app/docs/pages/`: the developer docs, rendered in the app at `/docs`: contributing guides, and building on DALI OS with API keys, the HTTP API and webhooks.
- `STYLE_GUIDE.md`: the dali.os design system as it lives in code.
- `dali-api/README.md`: deploy detail and rate limits.
- `dali-api/prisma/MIGRATIONS.md`: migration and Neon URL detail.
- `dali-api/docs/ONBOARDING_PROVISIONING.md`: what runs when an applicant is accepted.
- `specs/`: design docs. `specs/feature-status.md` tracks what is shipped.
