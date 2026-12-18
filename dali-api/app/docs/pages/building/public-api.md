---
title: "Public API"
description: "The routes dali.website reads, under /api/v1/public."
questions: ["Which routes does dali.website read?","How does the public API authenticate?","How are partner meeting requests handled?"]
---

`/api/v1/public/*` serves the public website, dali.website, server to server. It returns a deliberately narrow projection of the data: only what the website shows, never raw records.

This is a stable contract. Changes are additive.

## Authentication

Send a service account key with the `public_site` policy:

```text
Authorization: Bearer dali_sak_...
```

The routes fail closed. A missing key, a key with another policy, a personal key, a turned-off account, and a revoked or expired key all answer `401`. The reverse also holds: a `public_site` key is refused by the tool and event routes and by `/mcp`. See [Service accounts](/building/service-accounts).

The old `api/public/*` paths and the `x-showcase-secret` header no longer work.

Public reads are not recorded one by one. Each call adds one to the key's daily count for that route (`projects`, `projects/:id` and so on) and updates its last used time and address. Admins read the counts with the `list_api_key_usage` tool. The routes send no CORS headers, since the website calls them from its server.

## Routes

| Route | Returns |
| --- | --- |
| `GET /api/v1/public/projects` | Public projects, as `{ projects, total }`. |
| `GET /api/v1/public/projects/:id` | One public project. `404` if there is none. |
| `GET /api/v1/public/team` | The public team, as `{ members, total }`. |
| `GET /api/v1/public/offerings` | Published education offerings, as `{ offerings, total }`. Optional `scope` (`upcoming`, `past` or `all`), `term`, `type` (`miniseries`, `fellowship` or `workshop`), and `from` and `to` (dates) query parameters. `400` for an invalid `scope`, `type` or date. |
| `GET /api/v1/public/application-cycle` | Whether applications are open, with cycle names, close dates and domains. |
| `GET /api/v1/public/media?key=...` | A `302` redirect to a short-lived signed URL for a stored image. `400` for an invalid key, `503` if media storage is not configured. |
| `GET /api/v1/public/blogs` | Published blog posts, as `{ blogs, total }`. |
| `GET /api/v1/public/blogs/:id` | One blog post. `404` if there is none. |
| `POST /api/v1/public/partner-meeting-requests` | Takes a support plan request from the website and emails the partners inbox. Returns `{ "ok": true }`. |

Datetimes are ISO 8601 strings. The website decides how to show them.

## Errors

An authentication failure uses the standard [error shape](/building/http-api#errors) with status `401`. The rest of these routes answer other errors as `{ "error": "message" }` with the status shown above.

## Partner meeting requests

The one write on this surface. The body is JSON:

| Field | Required | Notes |
| --- | --- | --- |
| `name`, `org`, `project`, `need`, `plan`, `payer` | Yes | Strings, up to 200 characters. |
| `email` | Yes | A valid address. |
| `wantsMeeting` | No | Boolean, defaults to `true`. |
| `billing` | No | Up to 200 characters. |
| `addons` | No | Up to 10 strings. |
| `notes` | No | Up to 4000 characters. |

It only ever emails a fixed inbox, so a key cannot be used to send mail anywhere else. The route is behind the `website-meeting-requests` flag and answers `404` while the flag is off.
