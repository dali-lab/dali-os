---
title: "Changelog"
description: "Changes to the HTTP API, tools and events that affect people building on DALI OS."
questions: ["Which endpoints does the HTTP API have?","What kinds of API keys are there?"]
---

## December 2026

### Added

- [API keys](/building/api-keys): personal (`dali_pat_`) and service account (`dali_sak_`).
- The [HTTP API](/building/http-api): `GET /api/v1/tools`, `POST /api/v1/tools/:name` and `GET /api/v1/events`.
- The `list_events` tool and the event cursor, see [events](/building/events).
- [Webhooks](/building/webhooks) with signed deliveries, retries and test events.
- [Service accounts](/building/service-accounts) with the `member_read`, `project` and `public_site` policies.
- `create_drive_file_upload` returns an upload link and the key to pass to `upload_drive_file`.
- `import_card_statement` accepts an optional `status` column in its mapping and returns `skippedPending`. The `expense.statement.undone` event fires when a statement upload is undone.
- `manage_staffing` `set_slot_mapping` sets which question or built-in value fills each column of an Intent to Work, Project Bids or Level Up board. `get_form` `usedBy` shows each staffing slot's current `columns`.
- The `project.pi.changed` event fires when a project's PI for a term is set or cleared, with the old and new PI.
- `manage_resources_page` renames, publishes and unpublishes a Resources hub.
- `list_api_key_usage` shows daily request counts for every API key, by route and by day, with when it was last used. Admins only.

### Changed

- The `meeting.attendance_marked` event carries `status`: `Here`, `Absent`, `Excused`, or null when someone is no longer marked. `mark_meeting_attendance` can change a sitting's attendance until 7 days after it ends; after that only Core and Admin can.
- `meeting.attendance_marked` events, in `list_events` and webhooks, reach the person marked, the organizer, P3 mentors on the meeting's project this term, and Core. Other project members no longer get them.
- `mark_meeting_attendance` takes `status` (`Here`, `Absent`, `Excused`, or null to clear), `late`, `arrivedAt`, `note` and `reason`; `present` still works. It returns `changed` and the `attendance` row, with times only if you can see them.
- `get_meeting_attendance` returns each attendee's `status`, `late`, `optional`, `reason`, `source`, `arrivedAt` and `markedAt`, and a `summary` with the counts and `attendanceRate`. `checkedInAt` is now when the person first checked in, not their last mark. Other people's times come back only to the organizer, P3 mentors on the project this term, and Core.
- `get_attendance_overview` returns each meeting's `summary` with `attendanceRate`, which leaves out excused and optional guests and counts optional guests who came, and each attendee's `status`, `late`, `optional`, `reason` and `checkedInAt`. `checkInRate` stays.
- `finalize_staffing` takes an optional `slackWelcome`: `edit` updates the project's last Slack welcome post in place, `new` posts another. Without it a re-run leaves the earlier post as is.
- `list_core_milestones` returns each item's `dueOn` deadline, and `manage_core_milestone` takes `dueOn` on create and update (null or empty clears it).
- `list_core_milestones` returns each item's `groups`, `projects` and `showOnProjects`, and `manage_core_milestone` takes `groupIds`, `projectIds` and `showOnProjects`. An item shows on a project's timeline when it is for every project or lists that project.
- `outline_content`, `get_content_blocks`, `edit_content` and `point_at_content` accept a Resources hub as `target`: `{ type: 'resourcesPage', id: hubId }`. Only the hub's editors can edit it or point in it.
- `get_application` matches the application page: reviewers who aren't leads get submitted reviews and released decisions only, with no interviewer rec notes or prep note.
- `get_delibs_session`: cycle managers read any session; a domain's reviewers read only its active session. Personal API keys can't read delibs.
- `list_epics` checks board access and returns not found for an unknown project. `list_archived_tasks` needs edit access to the project, so `member_read` service account keys no longer have it; `project` keys keep it for their project.
- `list_project_files`, `list_project_pages` and `list_lab_documents` return only what you can open, and their totals count only those. `includeArchived` needs edit access to the project. `list_lab_documents` returns not found for a folder you can't open.
- `list_groups` is for current members.
- `get_education_offering` returns the public course page fields to people who don't manage the course, plus session notes and recordings for enrolled students. Archived courses can be read like on the web, and a draft course by anyone who applied to it. `manage_education_session` `update` that moves `datetime` without `endsAt` keeps the session's length.
- `manage_partner_org`, `manage_education_offering`, `manage_education_session` and `manage_education_assignment` `update` keep any field you leave out. `manage_partner_org` runs the same individual partner checks as the web. An unreadable `dueAt` is refused.
- `list_resources_pages` and `get_resources_page` return each hub's `description`. A lab-wide hub has a null `domainId` and `domain`, and `resources_page.created` carries a null `domainId` for one.
- `submit_form` refuses hiring and partner application forms, which are filled out on their own pages.
- `mark_notification_read` leaves coffee chat and resume review invites until they're answered.
- `finalize_staffing`: the Slack welcome post names the project's PI for the term when one is set.
- `import_card_statement` skips a charge with the same date, merchant and amount as one already imported. `list_card_charges` has a `waiting` state for a charge whose expense is filed but not reviewed.
- `manage_expense` `delete` also deletes a returned expense, not only a draft.
- `manage_staffing` (`set_slot_form`), `set_partner_application_scope` (`set_form`) and `manage_education_offering` (`set_form_binding`) refuse a form that another feature already uses. Pass `allowMove` to take the form off that feature. Binding a form that is in Trash is refused. A hiring application form and a continued interest form can only be changed or moved while the cycle is a draft, and a hiring challenge only while its setup is editable and no applicant has picked it. A move releases nothing unless every form it takes the form off can be released. Links on ended features (a completed hiring cycle, a past term, an archived or finished offering) don't count as in use and are left in place when the form is bound elsewhere.
- `manage_staffing` `set_slot_form`, `set_slot_published` and `set_slot_gate` only change the newest term with a form for that slot, and `set_slot_published` records the term's open and close dates like the board does. A form linked to several terms collects for the newest one.
- Service account keys can last 1 year or never expire (#3094).
- `update_project`: `calendarEmail`, `repoUrls`, `githubTeamSlug` and `slackChannelName` are Core only. `repoUrls` entries must be `https://github.com` links in the lab's GitHub organization.
- `link_task_to_github` and `create_task` with `mirrorToGithubRepo` only accept a project repository in the lab's GitHub organization.
- `list_outbound_messages` returns a null `subject` for sign-in and code emails unless the caller is an Admin, and a search no longer matches those subjects for other callers.
- `manage_domain_lead` only adds a lead who is a lab member.
- The [public website routes](/building/public-api) are at `/api/v1/public/*` and take a `public_site` service account key in an `Authorization: Bearer` header.
- Core is its own drive. `manage_page` (move, with `workspaceType`), `manage_notebook` (create) and `upload_drive_file` (`scope`) accept `Core` for Core members, and Core items are hidden from callers who are not Core unless shared by name.
- `read_help` lists for alumni only the help articles written for them, and returns no `docs/` pages to alumni who aren't Core or Admin.
- `list_jobs` returns each job's `health` (including `warning` and `overdue`) and what its last run did: `lastItems`, `lastFailed`, `lastNote`, `lastStartedAt` and `lastDurationMs`. `lastStatus` can be `Warning`.
- `update_profile` refuses a `classYear` from an alum that would make them a current member again. Core changes it for them.
- Limited folders now apply to every Drive and sharing tool. `manage_page` (move, pin), `move_drive_item`, `manage_drive_trash`, `purge_drive_item`, `create_page`, `share_page`, `share_file` and `get_sharing` refuse a caller the limited folder does not let in, whatever their role on the project or course. Moving an item into or out of a limited folder needs the right to manage its sharing. `list_document_sharing` leaves out pages and files the caller cannot open, and its `total` counts only the ones it returns.
- An OAuth access token is accepted on `/mcp` only. Web routes, `/api/auth/*` and the live editing socket answer `401` to it.
- A call to a Core or Admin tool from a member outside that audience answers `403` before the tool runs, on `/mcp` and in Ask DALI.
- An API key, a webhook and `GET /api/v1/events` act as an ordinary lab member: domain lead, instructor, lab mentor, reviewer and interviewer roles and the Core, Hiring and Mentors groups no longer apply, as Core, Admin and Staff already did not. See [API keys](/building/api-keys#what-keys-cannot-reach).
- `get_application` and `list_applications` on a Lab members cycle show a Core member or domain lead only the domains they review. Admins still see every domain.
- Tools open to domain leads (`list_domains`, `list_applications`, `get_application`, `get_hiring_cycle`, `list_hiring_cycles`, `get_delibs_session`) count a lead assignment only for the current term, or for the term before it while that domain has no lead for the current term.
- `upload_drive_file` only takes a storage key that was issued to the caller for a Drive file, such as one from `create_drive_file_upload`. Any other key is refused.
- `submit_assignment` only takes files the caller uploaded for that assignment, or files already on their submission.
- `update_project` only takes an `imageUrl` storage key that was uploaded for that project. Links and cover patterns work as before.
- `GET /api/v1/public/media` only serves member photos, project images and images in story bodies.
- `list_resources_pages`, `get_resources_page`, `list_my_booking_links`, `list_alumni_roster`, `list_outreach_alumni`, `manage_alumni_initiative` and `manage_outreach_alum` no longer depend on a feature flag.
- The expense tools (`list_expenses`, `get_expense`, `create_expense_receipt_upload`, `manage_expense`, `decide_expense`, `list_expense_categories`, `list_expense_cards`, `manage_expense_card`, `manage_expense_category`, `create_card_statement_upload`, `import_card_statement` and `list_card_charges`) no longer depend on a feature flag.
- Instructors can create journeys in any domain with `manage_journey` (create), and `list_journeys` reports `canCreateIn: "any domain"` for them.

## November 2026

### Added

- Email tools for project and shared inboxes: search, read, label, comment and save drafts. They are behind a flag.
- Room tools `list_rooms`, `get_room_schedule`, `book_room` and `cancel_room_booking`.
- `share_page`, `share_file` and `get_sharing`.
- Slide deck tools `get_slide_deck`, `manage_slide_deck` and `manage_slide_elements`.
- `backfill_hiring_cycle`.

### Changed

- `edit_content` edits pages, blog posts and education material block by block, and shows the agent on the page while it writes.
- Agents can rename notes and docs, set a notebook note's date, and nest folders as deep as Drive allows.
- `list_projects` and `get_project` take `terms` for past projects and rosters. `get_member_profile` returns `history`.
- `tools/list` shows only the tools your scopes and role can call, and every tool carries read-only and destructive hints.

## October 2026

### Added

- Blog post tools `list_blog_posts`, `read_blog_post` and `manage_blog_post`.
- `get_meeting_transcript` and `enhance_meeting_notes`.
- Gallery tools for posts, uploads and albums.
- `create_member` and history backfill tools for Admin.
- Agents show as presence on the page they are working in.

### Changed

- Every list tool pages with `limit` and `cursor`.
- Public API: each showcased project lists its partners.

## September 2026

### Added

- `optimize_group_meetings`.
- Chart string tools for Core: `list_project_chart_strings` and `set_project_chart_string`.
- Payroll CSV import for Admin.
- Project files up to 100 MB through `create_project_file_upload`.

### Changed

- The public API returns whether the hiring cycle is open, structured project write-ups and ISO dates.

## August 2026

### Added

- About 90 tools across 11 areas, and the `mcp:admin` scope.
- `create_project`.
- Public API education offerings (upcoming, past, calendar) with a type filter.

### Changed

- `manage_mentor_note_template` writes template bodies.

## July 2026

### Added

- `list_projects` and `list_terms`.
- Timesheet tools.
- Tools for project settings, showcase, staffing and document sharing.
- The [public API](/building/public-api) for dali.website, starting with the project showcase.

### Changed

- Tools follow the same role checks as the web app.

## June 2026

### Added

- Tools to mark notifications read, RSVP, cancel meetings and list groups.
- Project tools covering tasks, epics, pages and files.

## May 2026

### Added

- The [MCP server](/building/mcp) at `/mcp`, with OAuth sign-in and `whoami`.
- Read tools for notifications, upcoming meetings, free and busy times, members and profiles.
- `schedule_meeting` and `list_my_calendar_links`.
