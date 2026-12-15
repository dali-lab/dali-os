---
title: "External contracts"
description: "Routes and tables that clients outside this repo depend on."
questions: ["Which routes can I not change freely?","Can I rename or merge an MCP tool?","What is the collaboration schema contract?"]
---

Some routes serve clients that cannot be hot-fixed. Changes to them must be additive: new fields and routes are fine, and renaming, removing or reshaping an existing one is not. The pull request description must say which client is affected.

| Client | What it depends on | Rule |
| --- | --- | --- |
| Mobile app | `/api/mobile/*`, `/api/meeting-recordings/*`, and `/api/tasks/:id/move`, `/api/notebooks`, `/api/notebooks/:id`, `/api/notifications/:id/rsvp`, `/api/wallet/google/save-url`, `/auth/handoff`, `/documents/:id?embed=1` | Additive only. Builds already on phones keep the old shape until people update. |
| iOS room display | `/api/room-display/*` | Additive only |
| JobX extension | `/api/timesheets/export` | Additive only |
| EMS booking extension | `/api/ems/sources/:kind`, `/api/ems/sources/:kind/:id`, `/api/ems/sources/:kind/:id/bookings` | Additive only |
| dali-kiosk | `TaskStatusChange` table, read directly from Postgres | Do not rename or reshape the table or its columns |
| dali.website | `/api/v1/public/*` | Additive only. See [Public API](/building/public-api). |
| MCP clients | Tool names and input schemas in `app/mcp/` | Renames and merges are allowed outright. Clients refetch `tools/list`. A new tool, or a change to what one does, gets a [changelog](/changelog) line. |
| API key holders | `/api/v1/tools`, `/api/v1/tools/:name`, `/api/v1/events` and the event payload | Treated as in development until there are outside users. A new route or event, or a change to what one does, gets a [changelog](/changelog) line. |
| Desktop app | `/auth/pair/*`, `/auth/handoff`, `/link`, `/api/notifications`, `/api/notifications/stream`, `/api/notifications/:id/read` and `/rsvp`, `/api/desktop/*`, `/calendar/meeting/:id` | Additive only. Note it in the pull request description. |

## Desktop app extras

Do not touch the signing config (`plugins.updater.pubkey` in `src-tauri/tauri.conf.json`, or `src-tauri/capabilities/`) without flagging it. A signing mismatch breaks auto-update for every installed client. Do not add `remote.urls` entries for the production origin to any capability file, since the main window has no IPC access by design.

## Collaboration schema

Schema changes to collaboratively edited documents are a contract with every open editor. Flag them in the pull request.
