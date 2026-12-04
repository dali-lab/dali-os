---
title: "Deploy and CI"
description: "Branches, environments, the checks that gate a pull request, and how these docs deploy."
questions: ["Which checks gate a pull request?","How do branches map to environments?","How do these docs deploy?"]
---

## Branches and environments

Pull requests target `staging`, never `prod`. Branch names use `feat/`, `fix/`, `chore/` or `docs/` prefixes. The issue workflow uses `claude/issue-<N>`.

| Environment | Branch | Fly app | Neon branch | Database on deploy |
| --- | --- | --- | --- | --- |
| Staging | `staging` | `dali-api-staging` | `staging` | Restored from production, then migrated |
| Production | `prod` | `dali-api-prod` | `production` | Migrated only |
| Preview | Pull request head | `dali-api-pr-<N>` | `preview-pr-<N>` | Wiped, migrated, seeded |

`deploy.yml` deploys to Fly on every push to `staging` or `prod`. Deploys run one at a time per branch and never cancel mid-flight, because a cancelled `prisma migrate deploy` poisons the next run.

Code reaches `prod` only through promotion: a write-access user comments `/push` on a `staging` to `prod` pull request, and `promote-to-prod.yml` fast-forwards `prod`. Nothing merges to `prod` directly.

Previews are opt-in. Add the `preview` label to a pull request for an ephemeral Neon branch and Fly app, torn down when the pull request closes.

## Checks that gate a pull request

| Workflow | What it checks |
| --- | --- |
| `test.yml` | Vitest unit tests, Vitest integration tests against Postgres, Playwright end-to-end tests, and `inference/` pytest |
| `build-check.yml` | Docker build through flyctl. It runs `react-router build`, not `tsc`. |
| `migration-check.yml` | Schema drift, deleted migrations, pgfence safety analysis |
| `codeql.yml` | Static security scan |
| `preview-deploy.yml` | The preview, only when the label is set |

`typecheck-api` in `test.yml` is non-blocking while baseline errors remain. Run `npm run typecheck` yourself when you touch TypeScript.

## Other workflows

- `deploy-inference.yml` deploys `inference/` to Modal.
- `desktop-release.yml` builds the desktop app when `version` in `src-tauri/tauri.conf.json` changes on `prod`.
- `mobile-release.yml` runs EAS build or update on `prod`.
- `sync-lockfiles.yml` regenerates lockfiles when `dali-api/package.json` changes.
- `claude.yml`, `claude-ci-fix.yml` and `claude-auto-merge.yml` are the issue-to-pull-request workflow.

## Pull request descriptions

Call out data-losing migrations, schema changes to collaboratively edited documents, and any change to an [external contract](/contributing/external-contracts), naming the client affected. Release notes are opt-in: text under the "Release note" heading in the description becomes a drafted entry, written for a member and only when the change is user-facing.

## How these docs deploy

This site is part of the app. The Markdown files under `dali-api/app/docs/pages/` are bundled into the build with `import.meta.glob` (they live inside `dali-api/` because that is the Docker build context), and the navigation lives in `nav.json` beside them. They ship with every deploy of `staging` and `prod` like any other code, so a docs change reaches members when its pull request merges and the branch deploys.

The site is served at `/docs` on the DALI OS domain, for lab members and alumni only (the people who can create API keys). `app/routes/docs.$.tsx` checks the viewer with `DEVELOPER_ACCESS`, finds the page by its path under `app/docs/pages/`, and returns a 404 for anything else. To add a page, create `app/docs/pages/<group>/<name>.md` with a `title` and `description` header, and list it in `nav.json`. A test fails when a page is missing from the navigation or the navigation names a page that does not exist.

Write plain Markdown. A blockquote that starts with `**Note:**` renders as a callout, a fenced block gets a header with a Copy button, and root-relative links to other docs pages (for example `/building/webhooks`) resolve inside `/docs`.

The two reference pages are generated from code. After changing a tool or an event, run `npm run docs:reference` from `dali-api/` and commit the result. The integration test fails on stale files.
