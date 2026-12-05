---
title: "Changelog"
description: "Changes to the HTTP API, tools and events that affect people building on DALI OS."
questions: ["What changed in the API recently?","Have any tools been renamed?","Where did the public website routes move?"]
---

Tool names become a contract once API keys exist. Renames are allowed, and every one gets a line here.

## December 2026

### Developer platform

- Added API keys: personal (`dali_pat_`) and service account (`dali_sak_`).
- Added the HTTP API: `GET /api/v1/tools`, `POST /api/v1/tools/:name` and `GET /api/v1/events`.
- Added the `list_events` tool and the event cursor.
- Added webhooks with signed deliveries, retries and test events.
- Added service accounts with the `member_read`, `project` and `public_site` policies.
- Moved the public website routes from `api/public/*` to `/api/v1/public/*`. They take a `public_site` service account key in an `Authorization: Bearer` header. The old paths and the shared secret header no longer work.

### Tool renames

None yet.
