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
- [Service accounts](/building/service-accounts) with the `member_read`, `project` and `public_site` policies. Their keys can last 1 year or never expire.
- `create_drive_file_upload` returns an upload link and the key to pass to `upload_drive_file`.
- The `project.pi.changed` event fires when a project's PI for a term is set or cleared, with the old and new PI.
- `manage_resources_page` renames, publishes and unpublishes a Resources hub.
- `list_api_key_usage` shows daily request counts for every API key, by route and by day, with when it was last used. Admins only.
- `manage_epic` has a `comment` action that adds a comment to an epic (`epicId`, `body`).
- Events `epic.comment.created`, `epic.comment.updated` and `epic.comment.deleted`, and `story.reordered` when an epic's stories change order.
- `manage_story` has a `reorder` action that sets the order of an epic's stories (`epicId` and `storyIds`, listing every story in the epic that is not archived).
- Projects have a `summary`, one line of up to 140 characters. `update_project` sets it, and `get_project` returns it.
- `get_task`, `list_my_tasks`, `list_board_tasks` and `list_epics` return `attention`, the reasons a task or epic needs a look. `list_my_tasks` and `list_board_tasks` take `attention: true` to return only those tasks.
- `manage_task` has an `acknowledge_attention` action that marks a quiet task as still being worked on (`taskId`).
- `manage_agreement` has a `rescind` action that takes an agreement out of force and tells the people asked to sign (`documentId`, `bindingId`, optional `note`).
- The `hiring.rubric.renamed` event fires when a rubric is renamed.
- Events `signing.binding.rescinded` and `partner.contract.withdrawn`.
- `get_activity` reads one activity in full. For a scavenger hunt that includes every code and the site spots a code can show on. Core only.
- The `timesheet.extension.connected` event fires the first time a member's JobX extension reads their hours. Only that member sees it.
- `manage_activity` accepts two more scavenger hunt spots: `timesheet-entry` (logging hours) and `jobx-extension` (connecting the JobX extension).
- `list_collab_versions` and `get_collab_version` return `label` and `sources`. `sources` holds `ask-ai`, `enhance`, `agent` or `restore` when a version's changes were not typed.

### Changed

- `restore_collab_version` saves the current document as a version named "Before restore" first, and credits the restored one to the caller.
- `name_collab_version` needs edit access, like the web app. Someone who can only view the document gets a 403.
- Edits made through tools are saved as their own version, credited to the caller with the source `agent`.
- `manage_education_session` can't open check-in more than 30 minutes after a session ends. It answers 400 "This session has ended." Closing check-in still works.
- `manage_page` `duplicate` needs only view access. The copy goes beside the original, or in your My Drive if you can't add there (`inMyDrive` is then true), and it doesn't keep the original's sharing. A refusal gives the real reason and status.
- `manage_education_session` and `manage_education_offering` keep the offset in a date such as `2026-10-01T18:00:00Z`, which was read as Eastern time before. `manage_education_assignment` reads a `dueAt` with no offset as Eastern time.
- `list_applications` returns `submittedAt` as null for an application that was withdrawn and reopened but not submitted again.
- `manage_journey` `publish` works on a journey that is already live, and the journey tools can edit its draft without unpublishing. People who already started keep their version until they choose the new one, and `offered` counts them.
- `get_application` hides identifying answers from a reviewer during blind review: they read "Hidden in blind review", names and links are masked in prose, and uploads and links come as DALI OS addresses (the links from a prose answer sit under its key with `~links` added). `search` leaves out applications the reviewer sees blind. Leads get the same data as before.
- The `close_out_education_offering` preview lists who already has a certificate in `issuedTo`.
- `list_infrastructure`, `get_project_infrastructure`, the `attention` fields and filters, and `manage_task` `acknowledge_attention` no longer depend on a feature flag. Role checks stay the same.
- `create_member` returns `warnings` when the person it promotes has an open hiring application, because making them a member doesn't accept it.
- `close_out_education_offering` no longer issues certificates for workshops. It still archives them and grants instructor CE credits.
- `enhance_meeting_notes` corrects misheard names and terms against the project's team, PI, partner contacts, epics, stories and shared documents. An action item can carry `ownerHeard`, the owner's name as the transcript had it.
- `manage_agreement` `activate` takes an optional `note`, shown to people who were asked to sign the version it replaces. `list_agreements` returns `rescinded` on each agreement and leaves rescinded bindings out of `bindings`, and `get_my_agreement` returns `closed` (`rescinded`, `archived` or null). `sign_document` refuses a rescinded or archived agreement.
- `manage_activity` (`update`) sets a scavenger hunt's `codes` (value, label, clue `description`, hint, points, `spot`, and for a `calendar-checkin` code the `targetId` meeting), `leaderboard`, `hintMode`, `hintPenalty`, `hintDelayMinutes` and `instructionsUrl`. Passing `codes` replaces the list; a code keeps members' finds when you pass its `id` or the same value.
- `manage_story` (`update`) no longer takes `priority`. A story's order within its epic is its priority, and `manage_story` `reorder` sets it.
- `manage_task` (`create` and `update`) and `manage_epic` (`update`) take `dependsOn`, the ids a task or epic waits on in the same project. `get_task` returns `blockedBy`, `blocks` and `blocked`; `list_epics` returns `dependsOn`, `blocked` and `dateConflicts` on each epic and story; `list_my_tasks`, `list_board_tasks` and the project backlog resource return `blocked` on each task and take a `dependencies` filter (`blocked` or `blocking`).
- `create_task`, `manage_task` (`create` and `update`) and `manage_outreach_alum` (`set_owner`) refuse to add an assignee who is not on the project team, with "Assignees must be on the project team." People already assigned can stay after they leave the team, and removing an assignee always works. The team is the project's staffed members and external mentors for the current or latest staffed term; on the Core, alumni outreach and Education boards it is Core and Admins (plus this term's instructors on Education). A project nobody has been staffed on accepts anyone.
- The `meeting.updated` event can carry `field: "video_link"`, when Google Meet is added to an existing meeting.
- The `meeting.attendance_marked` event carries `status`: `Here`, `Absent`, `Excused`, or null when someone is no longer marked. `mark_meeting_attendance` can change a sitting's attendance until 7 days after it ends; after that only Core and Admin can.
- `meeting.attendance_marked` events, in `list_events` and webhooks, reach the person marked, the organizer, P3 mentors on the meeting's project this term, and Core. Other project members no longer get them.
- `mark_meeting_attendance` takes `status` (`Here`, `Absent`, `Excused`, or null to clear), `late`, `arrivedAt`, `note` and `reason`; `present` still works. It returns `changed` and the `attendance` row, with times only if you can see them.
- `get_meeting_attendance` returns each attendee's `status`, `late`, `optional`, `reason`, `source`, `arrivedAt` and `markedAt`, and a `summary` with the counts and `attendanceRate`. `checkedInAt` is now when the person first checked in, not their last mark. Other people's times come back only to the organizer, P3 mentors on the project this term, and Core.
- `get_attendance_overview` returns each meeting's `summary` with `attendanceRate`, which leaves out excused and optional guests and counts optional guests who came, and each attendee's `status`, `late`, `optional`, `reason` and `checkedInAt`. `checkInRate` stays.
- The [public website routes](/building/public-api) are at `/api/v1/public/*` and take a `public_site` service account key in an `Authorization: Bearer` header.
- An OAuth access token is accepted on `/mcp` only. Web routes, `/api/auth/*` and the live editing socket answer `401` to it.
- An API key, a webhook and `GET /api/v1/events` act as an ordinary lab member: domain lead, instructor, lab mentor, reviewer and interviewer roles and the Core, Hiring and Mentors groups no longer apply, as Core, Admin and Staff already did not. See [API keys](/building/api-keys#what-keys-cannot-reach).
- `outline_content`, `get_content_blocks`, `edit_content` and `point_at_content` accept a Resources hub as `target`: `{ type: 'resourcesPage', id: hubId }`.
- The Resources, booking link, alumni outreach and expense tools no longer need a feature flag.
- `resources_page.updated` lists `domainId` in `fields` when a hub moves to another domain or becomes lab-wide.
- `manage_resources_page` has a `move` action: pass `toDomainId` (a domain id or `lab-wide`) to move a hub to another domain.
- `manage_class` puts the X-hour on the calendar unless `includeXHour` is `false`, keeps a class's X-hour choice on update when it's left out, and returns the new `classId` on create.
- `manage_education_session` needs `endsAt` to create a session, `endTime` for a weekday-mode `generate_series`, and the new `durationMinutes` for an interval-mode `generate_series`. Every education session now has an end time.
- `get_education_assignment` returns `needsRegrade` on the submission, true when it was turned in again after being graded.
- `manage_epic` `update` accepts `ownerId` (must be on the project team; null clears), `successMetric` and `archived` (true archives, false restores).
- `manage_story` `update` accepts `epicId` to move a story and its tasks to another epic in the same project that is not archived, `ownerId` (must be on the project team; null clears) and `archived`.
- `list_comments` accepts `targetType` `epic` and lists an epic's comments oldest first, with the same board read access as story comments.
- `list_epics` takes `includeArchived` (default false). Archived epics and stories are left out unless it is set. Each epic returns its `owner`, `successMetric` and `archivedAt`, and each story its `archivedAt`.
- `get_task` returns `story` (id, title, archived) and an `archived` flag on `epic`. `list_my_tasks` returns `epicArchived` on each task.
- `manage_story` (update): `acceptanceCriteria` adds each line to the story's checklist, skipping lines already there. A line starting `[x]` comes in checked, any other line unchecked. When every line is already on the checklist the call changes nothing. An empty string no longer clears anything; use `set_checklist` to edit or clear the checklist.
- `manage_story` (update) `dependsOn` only takes stories in the same epic as the story (the destination epic when `epicId` moves it in the same call). Any other id fails with "Invalid dependency target".
- `manage_story` (create) refuses an archived epic with "Epic is archived".
- `get_project_overview` skips archived epics when it picks the current epic.
- `manage_alumni_initiative` (`list`) leaves out archived initiatives and archived roles.
- `manage_education_assignment`, `manage_education_session` and `manage_education_offering` refuse a date they can't read in full, such as `2026-04-01T11:59 PM`, and keep the time when a date uses a space instead of `T`.
- `list_journeys` describes the version a member is on when they haven't moved to the newest one, so `modules` matches their `progress`. A published Drive deck no longer makes `hasUnpublishedChanges` true.
- `list_applications` reports each domain's own `status` and `submittedAt`: a domain that was never sent reads Draft, and one the applicant withdrew from reads Withdrawn.
- `manage_core_milestone` keeps an owner or project a milestone already has after they leave the term, so an update that sends them back no longer fails. New owners must still be Core that term, and new projects must run that term.
- The `hiring.application.submitted` event lists in `domainIds` only the domains that were sent.
- `list_applications` refuses a reviewer, interviewer or domain lead who hasn't signed the cycle's confidentiality agreement, as `get_application` does.
- During blind review, `list_events` and `GET /api/v1/events` no longer say who the applicant is: `actor.id` is null on an event the applicant caused, and `applicantUserId` is empty. A reviewer's `domainIds` lists only the domains they review. Applicants see their own events in full.
- `get_member_profile` returns the real `joinedAt` for members from before DALI OS: the first day of their first term on a project or Core. It was the day their record was imported.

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
