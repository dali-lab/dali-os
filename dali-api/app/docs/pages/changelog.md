---
title: "Changelog"
description: "Changes to the HTTP API, tools and events that affect people building on DALI OS."
questions: ["Which endpoints does the HTTP API have?","What kinds of API keys are there?"]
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
- Changed `share_page` with `set_folder_access` to take `limited` (true or false) in place of `scopeKind`, `scopeGroupId` and `scopePermission`. A limited folder is open only to the people and groups named on it.
- Core is now its own drive. `manage_page` (move, with `workspaceType`), `manage_notebook` (create) and `upload_drive_file` (`scope`) accept `Core` for Core members. Core items are no longer listed by `list_lab_documents` and are hidden from callers who are not Core, unless shared with them by name. Hiring is a folder inside Core.

### Tool renames

None yet.
