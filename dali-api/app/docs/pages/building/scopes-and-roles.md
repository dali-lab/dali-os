---
title: "Scopes and roles"
description: "How OAuth scopes, API key access and member roles combine."
questions: ["How do scopes and roles combine?","Why can a tool refuse a key that has the right scope?","How do feature flags affect tools?"]
---

Three things decide whether a call works. All three must allow it.

1. **Scope.** Each tool requires one scope. The caller must hold it.
2. **Audience and key rules.** Some tools are limited to Core or Admin, and some are never reachable with an API key.
3. **Roles.** The tool runs the same access checks as the web app for the person, or service account, behind the call.

## Scopes

| Scope | Lets the caller | Granted to |
| --- | --- | --- |
| `mcp:read` | Call read tools | Any OAuth grant or key |
| `mcp:write` | Call write tools | Any OAuth grant, or a key created with write access |
| `mcp:admin` | Call Admin-level tools | OAuth grants for Core and Admin members only. Never a key. |

A call to a tool without its scope answers `403` with `Missing required scope: <scope>`.

## Audience

Tools restricted to Core or Admin are hidden from everyone else in `tools/list` and `GET /api/v1/tools`, and a call from anyone else answers `403` before the tool runs. For a key they are hidden and uncallable even when the owner is Core, and the call answers `404` as an unknown tool. The [tools reference](/reference/tools) states each tool's audience.

## Roles inside a tool

Passing the first two checks gets a call to the tool. The tool then applies the same checks as the matching page: whether you can see this project, edit this task, read this document. A member never gets more through the API than in the app. A failed role check answers `403`.

With an API key the role checks see an ordinary lab member: no Core, Admin, Staff, domain lead, instructor, lab mentor, reviewer or interviewer role, and no Core, Hiring or Mentors group. See [API keys](/building/api-keys#what-keys-cannot-reach).

## Service accounts

A service account is not a person, so role checks have special cases:

- It is never Core and never Admin.
- `member_read` and `project` accounts count as lab members.
- Project membership and edit rights apply only to the account's one project, and only for the `project` policy.

See [Service accounts](/building/service-accounts).

## Feature flags

A tool behind a feature flag that is off for the caller is hidden and answers as an unknown tool.
