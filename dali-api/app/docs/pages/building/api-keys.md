---
title: "API keys"
description: "Personal and service account keys, their scopes and expiry, and what a key cannot reach."
questions: ["How do I create an API key?","What is the difference between a personal key and a service account key?","What can an API key not reach?"]
---

An API key lets a script or bot call DALI OS over HTTP. Keys work on `/api/v1` and nowhere else. They do not work on `/mcp`, which uses [OAuth](/building/mcp), and browser sessions do not work on `/api/v1`.

## Two kinds

| | Personal key | Service account key |
| --- | --- | --- |
| Prefix | `dali_pat_` | `dali_sak_` |
| Acts as | The member who created it | The service account |
| Created by | The member, in Settings | An Admin, in Admin under Accounts |
| Who can have one | Members and alumni. Partner and portal accounts cannot. | Any [service account](/building/service-accounts) |
| Limit | 10 active keys per member | 10 active keys per account |

A personal key checks on every request that its owner is still a member. When someone is off-boarded, their keys stop working without anyone revoking them.

## Create a key

In DALI OS, open Settings, then **API keys & webhooks**, then **Create key**. Choose:

- **Name.** Up to 80 characters. It shows in the list and in the activity log.
- **Access.** Read, or Read and write.
- **Expiry.** Personal keys: 30 days, 90 days, or the end of the current term. Service account keys can also last 1 year or never expire.

The key is shown once, so copy it then. DALI OS stores only a SHA-256 hash and a short display prefix. If a key is lost, revoke it and create another.

> **Note:** Treat a key like a password. Keep it in a secret store or an environment variable, never in code you share. The prefixes make leaked keys easy to find with secret scanning.

## Scopes

Keys reuse the OAuth scope names, and the interface calls them Read and Read and write.

| Access | Scopes |
| --- | --- |
| Read | `mcp:read` |
| Read and write | `mcp:read`, `mcp:write` |

There are no `mcp:admin` keys. See [Scopes and roles](/building/scopes-and-roles).

Only a service account with the `project` policy can have a key with write access.

## Expiry

Personal keys must expire, and nothing longer than a term is offered. Service account keys can also last 1 year or never expire; a public site account defaults to never. The owner, or a service account's responsible member, is notified a week before a key expires. An expired or revoked key answers `401`. Revoking takes effect immediately.

## What keys cannot reach

A key acts as its owner and can only do what the owner can. It is narrower than the owner in two ways.

**Member-level tools only.** Tools restricted to Core or Admin are never listed or callable with a key, even when the owner is Core. Automation that needs them uses OAuth through an agent client.

**No roles beyond membership.** Inside every tool a key reads as an ordinary lab member, whatever posts its owner holds. A key never carries:

- Core, Admin or Staff.
- Domain lead, including the hiring and resources rights that come with it.
- Instructor, including managing an offering, its grades, attendance and course space.
- Lab mentor, so no mentor notes or mentorship pairs.
- Hiring reviewer or interviewer, so no applications or deliberations.
- The Core, Hiring and Mentors groups, so nothing shared with those groups.

A key keeps what its owner has as a member: lab and project membership, the owner's own pages, files and tasks, and anything shared with the owner by name, through a term or project group, or through a group the owner was added to by hand.

The same rule applies to [webhooks](/building/webhooks) and to `GET /api/v1/events`: an event is delivered only when the owner could see it as an ordinary member.

**Some member tools are never reachable with a key.** These are blocked whatever the owner can do:

- Mail: `search_mail`, `get_mail_thread`, `draft_mail`, `comment_on_mail_thread`, `label_mail_thread`, `list_mail_inboxes`, `list_mail_labels`.
- Signing: `sign_document`.
- Money: every expense and card tool.
- Personal notes: `list_personal_notes`, `manage_personal_note`.

The [tools reference](/reference/tools) marks each tool that keys cannot call.

## Rate limits and abuse

Each key is limited to 120 calls a minute. Failed key checks are limited per IP address: after 30 bad attempts in 10 minutes, the address gets `429` with `Retry-After: 600`. See [HTTP API](/building/http-api#rate-limits).

## Activity log

Creating, revoking and expiring a key are recorded as `api_key.create`, `api_key.revoke` and `api_key.expire`. Every tool call made with a key is recorded with `origin: "api"` and the key id, as `mcp.tool_read` for a read tool and `mcp.tool_called` for a write tool.

## Usage

Every accepted request with a key adds one to that key's count for the day (UTC) and route. Routes are named by their path after `/api/v1/`: `public/projects`, `public/projects/:id`, `tools` for the tool list, `tools/list_projects` for a tool call, `tools/:unknown` for a tool name that does not exist, and `events`. A refused key is not counted. Admins read the counts with the `list_api_key_usage` tool.
