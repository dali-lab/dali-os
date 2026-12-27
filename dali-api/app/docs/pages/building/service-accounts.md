---
title: "Service accounts"
description: "Non-person identities for bots and services, and the policies that limit them."
questions: ["When should I use a service account?","What policies limit a service account?","How does the public site policy work?"]
---

A service account is an identity for something that should keep working when people graduate: a kiosk, a website, a team bot. It has its own keys and webhooks, shows in the activity log under its own name, and is owned by a responsible member.

Only Admins create and manage service accounts, in Admin under Accounts, **Service accounts**.

## How they work

- A service account is backed by a user record flagged as a service user. It has no sign-in, no email address, no member record and no project assignments, so it never appears in staffing, payroll or people lists.
- It can never sign in to the site. Browser sessions are refused for it.
- It is never Core and never Admin.
- Its **responsible member** gets expiry reminders and failed-delivery emails. If that member is off-boarded, the account is turned off and Admins are told.
- Keys follow the [expiry rules](/building/api-keys#expiry) for service account keys, which can also last 1 year or never expire, with up to 10 active keys per account. Each account can also own up to 10 [webhooks](/building/webhooks).
- A turned-off account's keys stop working.

## Policies

A policy says what a service account can do. It is enforced twice: by which tools are visible and callable, and by the role checks inside each tool.

| Policy | Tools | Reads | Writes |
| --- | --- | --- | --- |
| `member_read` | Read tools a lab member has, minus the tools keys can never reach | What a lab member can read | None |
| `project` | The same read tools, plus task, story, comment and file writes | What a lab member can read | Within its one project |
| `public_site` | None | `/api/v1/public/*` only | None |

There is nothing wider. A bot that needs to act outside its project uses its owner's personal key, or OAuth.

`member_read` and `project` accounts can read [events](/building/events) and receive [webhooks](/building/webhooks). A `project` account's write tools are `manage_task`, `manage_story`, `manage_comment`, `manage_project_file`, `upload_project_file`, `create_project_file_upload` and `finalize_project_file_upload`.

## The public site policy

A `public_site` key is accepted only by [`/api/v1/public/*`](/building/public-api), and `/api/v1/public/*` accepts only a `public_site` key. The tool route, the events route and `/mcp` all refuse it, and every other key is refused by the public routes.

## Typical uses

- **A kiosk** that shows task status: a `member_read` account reading `GET /api/v1/events?types=task.status.changed`, or a webhook.
- **The public website**: a `public_site` account.
- **A team bot** that files tasks in one project: a `project` account with a key that has write access.
