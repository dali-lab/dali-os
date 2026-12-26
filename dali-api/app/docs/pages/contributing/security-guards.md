---
title: "Security guards"
description: "Static tests that check who can reach a route, what a query returns, and who can sign a storage URL, and how to fix each failure."
questions: ["Why did a guard test fail on my pull request?","How do I make a route public on purpose?","How do I add an admin route?"]
---

The security tests in `app/__tests__/guards/` read the source code and fail when a change opens something up without saying so. The same folder holds the design tests, covered in [Testing](/contributing/testing#design-guards). They all run with the unit tests, need no database, and finish in a few seconds:

```bash
npx vitest run app/__tests__/guards
```

Each security guard has a list of today's known cases next to it. A new case fails the test. A known case that gets fixed also fails the test until you take it off the list, so the lists only get shorter. Changes to anything in that folder need a review from a code owner.

## Route access

`route-access.test.ts` walks every route module registered in `app/routes.ts` and works out which access helpers each `loader` and `action` calls. It follows helpers defined in the same file, imported helpers whose names read as a guard (`requireX`, `guardX`, `gateX`, `xAction`, `xLoader`), and imported helpers that are handed the request and call `requireAuth` themselves.

`requireAuth` only tells you who is signed in. Anyone can make an account at the sign-up page, so a handler that calls `requireAuth` and nothing else is open to everyone who signs up.

**"calls requireAuth and no helper that decides who may get in"**

Add the check the route needs, straight after `requireAuth`:

| Who should get in | Helper |
|---|---|
| Lab members, current or alum | `isLabMemberSession`, `requireLabMemberSession`, `redirectToPortalUnlessLabMember` |
| Current members | `guardFeatureOutsideAlumniView`, `isCurrentMember` |
| Core | `isCore`, `requireCore` |
| Admin | `isAdmin` |
| People with access to one record | `getPageAccess`, `requireProjectEditAccess`, `hasCycleAccess`, `canViewFile`, or the feature's own helper |

If the route already checks access with a helper the test does not know, add that helper to `AUTHORIZATION_HELPERS` in `guards/lib/access.ts`. Only add a helper that returns or enforces a decision about the caller. A helper that shapes the response, or that turns one kind of account away and lets every other account through, does not count.

If every account is meant to get in (the applicant portal, for example), add the handler to `ANY_ACCOUNT_HANDLERS` in `guards/route-access.allowlist.ts` with the reason.

**"without calling any access helper"**

The handler reads or writes app data and calls no access helper at all. Add `requireAuth` and the right check from the table. If the route is public on purpose, add it to `PUBLIC_HANDLERS` in `guards/route-access.allowlist.ts` and write why it is safe: what the route returns, and what stands in for a session (a token in the URL, a signature, a one-time code). A handler that only redirects or returns a fixed response, and imports nothing from the app, passes without an entry.

**"Remove them from route-access.baseline.json"**

You fixed a handler on the list. Delete its line from the baseline. Never add a line to that file.

## Whole user rows

`whole-user-rows.test.ts` reads `prisma/schema.prisma` to find every relation that points at `User`, then fails on a query that loads one whole: `include: { user: true }`, `select: { author: true }`, or `user: { include: { ... } }` with no `select`.

A whole row carries every column, and whatever a query returns tends to end up in a loader, an API response or an MCP result. Pick the fields instead:

```ts
include: { user: { select: USER_NAME_SELECT } }
```

`app/lib/prisma-shapes.ts` has the common shapes. If the flagged line is a plain object and not a query, add it to `NOT_A_QUERY` in `guards/whole-user-rows.allowlist.ts`.

## Admin tiers

`admin-tiers.table.ts` lists every handler in the admin area (`app/admin/routes/`, every `admin.*` route module, and everything served under `/admin`, `/api/admin` or `/internal`) with the tier that may reach it. `admin-tiers.test.ts` works out the checks each handler makes and compares them with the table.

- **A new admin handler is missing from the table.** Add a row. The failure message shows the checks the code makes today. Decide whether the route is for Core or for Admin, and make the handler check that before it reads or writes anything.
- **The checks changed.** If you loosened a route by mistake, put the check back. If the change is intended, update the row so the reviewer sees it.

`checks` lists the tiers a handler tests, with the first one in front. `core, admin` means Core gets in and some part of the handler needs Admin; use `note` to say which part.

## Storage signing

A signed storage URL works for anyone who holds it, so the code that asks for one has to decide who gets it. `storage-signers.test.ts` checks three things:

- Only `app/lib/s3.server.ts` imports the AWS SDK or calls its signing functions.
- Only the files in `SIGNED_URL_CALLERS` (`guards/storage-signers.allowlist.ts`) call `getUploadPost` or `getDownloadUrl`. Before adding a caller, look for an existing one that already checks access to the object. If a new caller is right, add it to the list and say in the pull request how it checks that this viewer may read or write this key.
- A file that signs an upload builds the key with `mintUploadKey` from `app/lib/upload-keys.ts`, so the folder, the uploader and the uuid come from the server and never from the request.

## Code owners

`.github/CODEOWNERS` names the reviewers for the workflows, the auth and role helpers, the MCP tool policy, the storage and upload-key modules, the migrations folder and the guards themselves. A pull request that touches one of those paths waits for one of them.
