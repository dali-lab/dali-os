---
title: "Testing"
description: "Unit, integration and end-to-end tests, and the gotchas that cost time."
questions: ["Which kind of test should I write?","How do I run integration tests?","What are the common testing gotchas?"]
---

Every change ships with tests. A new feature gets tests for all of its behavior: access checks, validation and rejection paths, what gets written, and the edge cases. A bug fix gets a regression test that fails without the fix. Prefer a test over a comment for anything that must behave a specific way.

## Unit tests

```bash
npm test
```

Vitest, with the database mocked. The CI unit job runs without a generated Prisma client, so:

- Never `vi.importActual`, or otherwise really import, a module chain that reaches `app/generated/prisma`. Mock `~/lib/db.server` instead.
- Check a new test by running it with `app/generated` moved aside.
- From `app/generated/prisma`, use `import type` only. A value import pulls the Prisma runtime into the client bundle and into unit tests.
- Client-reachable modules must not import `node:*` builtins, even unused ones. A dead import crashes the client bundle. Server-only code goes in `*.server.ts`.

`npm run test:coverage` writes a V8 report to `coverage/`. Coverage is reported in CI, not gated.

## Integration tests

```bash
DATABASE_URL=postgresql://dali:dali@localhost:55432/dali_integration npm run test:integration
```

Files named `*.integration.test.ts` run against a real Postgres. The harness migrates the database, then truncates every table between tests, and refuses to run against a non-local host. Use a throwaway database.

Use an integration test when the behavior depends on the database itself: raw SQL, transactions, unique constraints, cascades, locking. Start the database with `pgvector/pgvector:pg16` on a free port.

Some checks live here only because they import the registry chain, which reaches the Prisma client. The generated API reference is one of them.

## End-to-end tests

```bash
npm run build
npm run test:e2e
```

Playwright against a seeded Postgres. CI runs a production build rather than the Vite dev server. Locally Playwright starts the dev server unless `CI=1` is set, so the build step is only needed for the CI path. Run these when touching routes, auth or data flows. Fixtures pin the tabbed shell, and page content renders in an `?embed=1` iframe.

## Docs reference check

`integration/docs-reference.integration.test.ts` regenerates `app/docs/pages/reference/tools.md` and `app/docs/pages/reference/events.md` in memory and fails if the committed files differ. When it fails, run:

```bash
npm run docs:reference
```

and commit the result.

## Design guards

The other tests in `app/__tests__/guards/` hold pages to `STYLE_GUIDE.md`: colors, type, buttons, tables, statuses, empty states, page titles and more. They run with the unit tests. When one fails:

- **A look rule** (`look-rules.test.ts`): use the shared part the message names. Each rule is in `look-rules.table.ts`. Don't add to `look-rules.baseline.json`.
- **A page title or trail**: add the new route to `page-titles.table.ts`.
- **The style guide tables**: a token changed in `app.css`. Run `npm run docs:style` and commit the result.

## Gotchas

- Use Node 22. Node 25 breaks jsdom's `localStorage`. Run with `NODE_OPTIONS=--no-experimental-webstorage` if you must.
- Date and number output differs between Node versions because of ICU. Match CI.
- Tests use placeholder people (Ada, `ada@example.edu`). The repo is public, so never put real names in tests.
- Seeded data that depends on the wall clock can make end-to-end tests fail at a date rollover. Seed relative to now, or pin the date.
- `npm run typecheck` runs `react-router typegen`, then `tsgo` (the Go TypeScript compiler). `npm run typecheck:tsc` runs the JS `tsc` as a fallback.
