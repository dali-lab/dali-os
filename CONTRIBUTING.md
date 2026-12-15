# Contributing to DALI OS

This guide covers how to contribute. For *what* to contribute, check the project task board (maintained in DALI OS) or ask in Slack.

## Getting set up

See the [README](README.md) for local dev setup, commands, and environments. Add the `preview` label to a PR to get an ephemeral Neon branch + Fly app, torn down on close or merge.

## Branching & PRs

- All PRs target `staging`, not `prod`.
- Branch names: `feat/<short-description>` or `fix/<short-description>`. Claude's branches use `claude/issue-<N>`.
- Write a clear PR description. Call out data-losing migrations, collab schema changes, and changes to the routes the desktop app depends on (`/auth/pair/*`, `/auth/handoff`, `/link`, `/api/notifications*` including `/api/notifications/:id/read` and `/rsvp`, `/api/desktop/*`, `/calendar/meeting/:id`). The mobile, iOS, JobX, EMS extension and other client contracts are listed under "External API consumers" in `CLAUDE.md`; changes to them must be additive.

**Promotion to prod**

- Code reaches `prod` via a `staging` → `prod` PR: comment `/push` (write access required) to fast-forward `prod`.
- This is the only way to promote code.

## Database migrations

1. Edit `prisma/schema.prisma`.
2. Run `npx prisma migrate dev --name <descriptive-name>` from `dali-api/`.
3. Commit the schema and migration together in the same PR.

Never modify or delete an applied migration file. Add a new one instead. `migration-check` enforces this.

## Testing

Run these from `dali-api/` before pushing:

- `npm test`: unit tests (Vitest). `npm run test:coverage` adds a V8 report in `coverage/index.html`.
- `npm run test:integration`: real-Postgres tests (`*.integration.test.ts`); set `DATABASE_URL` to a throwaway local database.
- `npm run typecheck`: always run this; it also regenerates React Router type stubs. CI fails on any type error.
- `npm run lint`: ESLint (React hooks rules and the native-control rules).
- `npm run test:e2e`: Playwright against a seeded Postgres. Locally it starts the dev server; CI runs it against a production build (`npm run build`, then `CI=1`). Run it when touching routes, auth, or data flows.

`inference/` changes: `cd inference && uv run pytest`.

CI runs all of these. If `test.yml`, `build-check.yml`, `migration-check.yml`, or `codeql.yml` fail, the PR is blocked.

## Conventions

- Reuse shared components from `app/components/` and `app/components/ui/` before building a new one. Native `<select>`, `<input type="checkbox">`, and `window.confirm` are not the convention; use `Select`, `Checkbox`, `Toggle`, `DateField`, `Modal`, and `useDialog()` / `useToast()` / `useConfirmSubmit()`.
- Follow `STYLE_GUIDE.md` for tokens, spacing, and page chrome.
- Feature flags: add one entry to `dali-api/app/lib/feature-flags.ts`, then check `useFeatureFlag("key")` on the client or `isFeatureEnabled(...)` on the server. Targeting (everyone, role, specific users) is set in **Admin → Platform → Feature flags**. Flags default off.
- Background jobs: write a handler and add an entry to `app/jobs/registry.ts`. Handlers must be idempotent and finish well under the 5-minute lease.
- Notifications: add an entry to `app/lib/notification-events.ts` and dispatch through `notify()`. Never write `prisma.notification` directly.
- Outbound email goes through `enqueueOutbound()` in `app/lib/outbound.server.ts`, not raw `sendEmail`.
- Collab docs: never decode a live Y.Doc server-side without cloning it first. Don't use `@tiptap/*` for new editor work, apart from `@tiptap/pm` (BlockNote's ProseMirror); the rest exists only to decode legacy content.

## Security ground rules

- Never log auth tokens, JWTs, OAuth codes, session cookies, sign-in codes, or magic links.
- Never commit `.env` values or secrets.
- Never add routes that return the full user table or bypass role checks.

## Native clients

- `desktop/` has its own flow; see `desktop/README.md`. Releases cut from a version bump in `src-tauri/tauri.conf.json` once promoted to `prod`. Don't touch `desktop-release.yml` or the signing config (`plugins.updater.pubkey`, `src-tauri/capabilities/`) without flagging it.
- `ios/` builds in Xcode; see `ios/README.md`. Bump `MARKETING_VERSION` and `CURRENT_PROJECT_VERSION` in every PR that changes it.
- `inference/` deploys to Modal on push to `staging` or `prod`; see `inference/README.md`.
