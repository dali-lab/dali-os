// Registry of background jobs. The runner (app/jobs/runner.server.ts) ticks
// every minute, claims due jobs via a DB lease, and calls the handler.
//
// What lives where:
//   code (this file)  — which jobs exist, descriptions, DEFAULT interval,
//                       declared settings (numeric knobs) with their defaults.
//   ScheduledJob row  — runtime state (enabled, nextRunAt, lastRun*) AND the
//                       operator-editable values: intervalMinutes and settings,
//                       both editable from Admin → Jobs. The registry only
//                       seeds them at row creation; it never overwrites.
// Rows self-heal from this list, so a wiped dev DB or a staging restore just
// re-seeds defaults.

export type JobResult = { items?: number; note?: string };

// A numeric, operator-editable knob. Declaring one here is all it takes for
// the admin panel to render an input and for the handler to receive the
// resolved value in ctx.settings.
export type JobSettingDef = {
  key: string;
  label: string; // shown in the admin panel
  unit: string; // "min", "hours", "days", …
  min: number;
  max: number;
  default: number;
};

export type JobContext = {
  now: Date;
  // The job's last successful run, from its ScheduledJob row. Null on first
  // run or after a DB rebuild. Handlers that batch work over time (digests)
  // gate on this.
  lastSuccessAt: Date | null;
  // Declared settings resolved against the row's stored values — every
  // declared key is present (stored value when valid, else the default).
  settings: Record<string, number>;
  kick?: boolean;
};

export type JobDefinition = {
  name: string; // stable DB key
  description: string; // shown in the admin Jobs panel
  intervalMinutes: number; // default cadence; the row's value wins once created
  // When false the job row is seeded with enabled=false so it only runs after an
  // operator explicitly turns it on in Admin → Jobs. Omit (or true) for the usual
  // always-on default. The DB row is authoritative once created — changing this
  // in code has no effect on existing rows.
  enabledByDefault?: boolean;
  settings?: JobSettingDef[];
  handler: (ctx: JobContext) => Promise<JobResult>;
};

/**
 * Overlay a row's stored settings JSON onto the declared defaults. Unknown
 * keys are dropped; non-finite or out-of-range values fall back to the
 * default — a hand-edited row can degrade a job to its defaults but never
 * break it.
 */
export function resolveJobSettings(
  def: JobDefinition,
  stored: unknown,
): Record<string, number> {
  const raw = (stored ?? {}) as Record<string, unknown>;
  const resolved: Record<string, number> = {};
  for (const s of def.settings ?? []) {
    const value = raw[s.key];
    resolved[s.key] =
      typeof value === "number" && Number.isFinite(value) && value >= s.min && value <= s.max
        ? value
        : s.default;
  }
  return resolved;
}

import { runTaskDueReminders } from "~/jobs/task-due-reminders.server";
import { runMeetingReminders } from "~/jobs/meeting-reminders.server";
import { runScheduledAnnouncements } from "~/jobs/scheduled-announcements.server";
import { runSessionFeedbackSweep } from "~/jobs/session-feedback-sweep.server";
import { runSessionReminderSweep } from "~/jobs/session-reminder-sweep.server";
import { runDailyDigest, runWeeklyDigest } from "~/lib/notification-digest.server";
import { runReleaseNotesRecap } from "~/jobs/release-notes-recap.server";
import { runReleaseNotesDraft } from "~/jobs/release-notes-draft.server";
import { runRetentionJanitor } from "~/jobs/retention-janitor.server";
import { runSprintLifecycle } from "~/jobs/sprint-lifecycle.server";
import { runFormWindows } from "~/jobs/form-windows.server";
import { runFormReminders } from "~/jobs/form-reminders.server";
import { runInterviewReminders } from "~/jobs/interview-reminders.server";
import { runStandupPrompts } from "~/jobs/standup-prompts.server";
import { runTimesheetDueReminders } from "~/jobs/timesheet-due-reminders.server";
import { runTaskAutoArchive } from "~/jobs/task-auto-archive.server";
import { runTaskSprints } from "~/jobs/task-sprints.server";
import { runMembershipStatusSync } from "~/jobs/membership-status-sync.server";
import { runSigningIssuance } from "~/jobs/signing-issuance.server";
import { runSlackIdentitySync } from "~/jobs/slack-identity-sync.server";
import { runOutboundDrain } from "~/lib/outbound.server";
import { runGalleryEmbed } from "~/jobs/gallery-embed.server";
import { runDocSearchIndex } from "~/jobs/doc-search-index.server";
import { runInfraSnapshot } from "~/jobs/infra-snapshot.server";
import { runInfraSetupResume } from "~/jobs/infra-setup-resume.server";
import { runTimetableSync } from "~/jobs/timetable-sync.server";
import { runWalletRestyleBroadcastJob } from "~/jobs/wallet-restyle-broadcast.server";
import { runApplicantEmailIndex } from "~/jobs/applicant-email-index.server";
import { runPartnerStaleSweep } from "~/jobs/partner-stale-sweep.server";
import { runPartnerNextStepReminders } from "~/jobs/partner-next-step-reminders.server";
import { runPartnerRenewalSweep } from "~/jobs/partner-renewal-sweep.server";
import { runPartnerRequestExpiry } from "~/jobs/partner-request-expiry.server";
import { runPartnerEmailIndex } from "~/jobs/shared-inbox-index.server";
import { runPartnerSurveySend } from "~/jobs/partner-survey-send.server";
import { runRecordingFinalizer } from "~/jobs/recording-finalizer.server";
import { runMeetingRecordPrompts } from "~/jobs/meeting-record-prompts.server";
import { runMeetingNotesNudge } from "~/jobs/meeting-notes-nudge.server";
import { runOpportunitiesFreshness } from "~/jobs/opportunities-freshness.server";
import { runAlumniOutreachNudge } from "~/jobs/alumni-outreach-nudge.server";
import { runUnpaidExpenseReminders } from "~/expenses/lib/reminders.server";
import { EVENTS_DISPATCH_SETTINGS, registerFanOut, runEventsDispatch } from "~/lib/events/dispatch.server";
import { webhookFanOut } from "~/lib/webhooks/fan-out.server";
import { WEBHOOK_DELIVER_SETTINGS, runWebhookDeliver } from "~/jobs/webhook-deliver.server";
import { runDeveloperAccessSweep } from "~/jobs/developer-access.server";
import {
  DRIVE_TRASH_PURGE_JOB,
  TRASH_RETENTION_DEFAULT_DAYS,
  TRASH_RETENTION_MAX_DAYS,
  runDriveTrashPurge,
} from "~/jobs/drive-trash-purge.server";

import {
  MEETING_NOTEBOOK_TIDY_JOB,
  TIDY_BATCH_DEFAULT,
  TIDY_BATCH_MAX,
  runMeetingNotebookTidy,
} from "~/jobs/meeting-notebook-tidy.server";

export const JOBS: JobDefinition[] = [
  {
    name: "task-due-reminders",
    description:
      "Reminds assignees a day before and at the moment a task's deadline hits.",
    intervalMinutes: 5,
    handler: runTaskDueReminders,
  },
  {
    name: "meeting-reminders",
    description:
      "Reminds organizer and participants before a meeting occurrence starts.",
    intervalMinutes: 5,
    settings: [
      {
        key: "leadMinutes",
        label: "Lead time before start",
        unit: "min",
        min: 1,
        max: 720,
        default: 15,
      },
    ],
    handler: runMeetingReminders,
  },
  {
    name: "scheduled-announcements",
    description: "Sends announcements composed with a future send time.",
    intervalMinutes: 1,
    handler: runScheduledAnnouncements,
  },
  {
    name: "session-feedback-sweep",
    description:
      "Requests session feedback once an education session ends, even when attendance was never marked.",
    intervalMinutes: 60,
    settings: [
      {
        key: "graceHours",
        label: "Grace after session start",
        unit: "hours",
        min: 0,
        max: 48,
        default: 2,
      },
      {
        key: "lookbackDays",
        label: "How far back to sweep",
        unit: "days",
        min: 1,
        max: 60,
        default: 14,
      },
    ],
    handler: runSessionFeedbackSweep,
  },
  {
    name: "session-reminder-sweep",
    description:
      "Reminds enrolled students before an education session starts (once per session).",
    intervalMinutes: 30,
    settings: [
      {
        key: "leadHours",
        label: "Remind this far ahead",
        unit: "hours",
        min: 1,
        max: 168,
        default: 24,
      },
    ],
    handler: runSessionReminderSweep,
  },
  // The digest jobs tick often and send to each member once their hour has
  // passed. sendHourEt is the default for members who haven't picked one.
  {
    name: "notification-digest-daily",
    description: "Emails each Daily-digest subscriber their unread notifications each morning.",
    intervalMinutes: 15,
    settings: [
      {
        key: "sendHourEt",
        label: "Default send hour (ET, 0–23)",
        unit: "h",
        min: 0,
        max: 23,
        default: 9,
      },
    ],
    handler: runDailyDigest,
  },
  {
    name: "notification-digest-weekly",
    description:
      "Emails each Weekly-digest subscriber their unread notifications once a week.",
    intervalMinutes: 15,
    settings: [
      {
        key: "sendHourEt",
        label: "Default send hour (ET, 0–23)",
        unit: "h",
        min: 0,
        max: 23,
        default: 9,
      },
      {
        key: "sendWeekday",
        label: "Send day (0=Sun … 6=Sat)",
        unit: "",
        min: 0,
        max: 6,
        default: 1,
      },
    ],
    handler: runWeeklyDigest,
  },
  {
    name: "release-notes-draft",
    description:
      "Prod only. When prod moves, drafts release note entries from the merged PRs with the AI model and queues them for Core review. Needs the release-notes flag on and a GitHub App with read access to contents and pull requests on RELEASE_NOTES_REPO (default dali-lab/dali-os). The first run only records the current prod commit.",
    intervalMinutes: 10,
    handler: runReleaseNotesDraft,
  },
  {
    name: "release-notes-recap",
    description:
      "Posts the weekly release notes recap to Slack, marks the week's entries as recapped, and dismisses drafts left untouched for a week. The channel comes from RELEASE_NOTES_SLACK_CHANNEL_ID.",
    intervalMinutes: 15,
    settings: [
      {
        key: "weekday",
        label: "Post day (0=Sun … 6=Sat)",
        unit: "",
        min: 0,
        max: 6,
        default: 4,
      },
      {
        key: "hour",
        label: "Post hour (ET, 0–23)",
        unit: "h",
        min: 0,
        max: 23,
        default: 10,
      },
    ],
    handler: runReleaseNotesRecap,
  },
  {
    name: "interview-reminders",
    description:
      "Emails applicant and interviewers 1 hour before a scheduled interview.",
    intervalMinutes: 5,
    handler: runInterviewReminders,
  },
  {
    name: "form-windows",
    description:
      "Publishes and unpublishes forms whose scheduled open/close time has passed.",
    intervalMinutes: 1,
    handler: runFormWindows,
  },
  {
    name: "form-reminders",
    description:
      "Reminds people who haven't responded to a form a day before it closes, for forms with that setting on. Sends once per close time.",
    intervalMinutes: 60,
    handler: runFormReminders,
  },
  {
    name: "sprint-lifecycle",
    description:
      "Posts a per-sprint wrap-up (done/total of the tasks due in it) to each project's members and Slack channel the day after a sprint — a term-anchored one-week band — ends. Sprints are computed from the project's terms, so nothing is activated or closed; the dedupKey makes the wrap-up fire once.",
    intervalMinutes: 60,
    handler: runSprintLifecycle,
  },
  {
    name: "standup-prompts",
    description:
      "Posts a weekday standup prompt to each Active project's Slack channel.",
    intervalMinutes: 15,
    settings: [
      {
        key: "sendHourEt",
        label: "Post hour (ET, 0–23)",
        unit: "h",
        min: 0,
        max: 23,
        default: 10,
      },
    ],
    handler: runStandupPrompts,
  },
  {
    name: "timesheet-due-reminders",
    description:
      "Reminds every member with a paid role to log and submit their hours before the biweekly pay period closes. Fires once per period, on the configured day before the period's last day (Saturday).",
    intervalMinutes: 15,
    settings: [
      {
        key: "daysBeforeEnd",
        label: "Days before period end (0 = the last day)",
        unit: "days",
        min: 0,
        max: 13,
        default: 1,
      },
      {
        key: "sendHourEt",
        label: "Send hour (ET, 0–23)",
        unit: "h",
        min: 0,
        max: 23,
        default: 10,
      },
    ],
    handler: runTimesheetDueReminders,
  },
  {
    name: "retention-janitor",
    description:
      "Deletes read notifications and stale reminder-ledger rows older than the retention window, plus finalized meeting transcripts older than their own window.",
    intervalMinutes: 1440,
    settings: [
      {
        key: "retentionMonths",
        label: "Retention window",
        unit: "months",
        min: 1,
        max: 36,
        default: 6,
      },
      {
        key: "meetingTranscriptDays",
        label: "Meeting transcript retention",
        unit: "days",
        min: 30,
        max: 1095,
        default: 365,
      },
    ],
    handler: runRetentionJanitor,
  },
  {
    name: "task-sprints",
    description:
      "Places dated tasks in their board's sprint, then rolls unfinished tasks into the current sprint when a sprint ends, adding to their carry count and moving only default deadlines. Boards with no sprints are skipped.",
    intervalMinutes: 60,
    enabledByDefault: false,
    handler: runTaskSprints,
  },
  {
    name: DRIVE_TRASH_PURGE_JOB,
    description:
      "Permanently deletes documents, folders and files that have been in Drive Trash longer than the retention period. Forms are never deleted this way.",
    intervalMinutes: 1440,
    enabledByDefault: false,
    settings: [
      {
        key: "days",
        label: "Delete after",
        unit: "days",
        min: 1,
        max: TRASH_RETENTION_MAX_DAYS,
        default: TRASH_RETENTION_DEFAULT_DAYS,
      },
      {
        key: "batchSize",
        label: "Items per run",
        unit: "",
        min: 10,
        max: 1000,
        default: 200,
      },
    ],
    handler: runDriveTrashPurge,
  },
  {
    name: MEETING_NOTEBOOK_TIDY_JOB,
    description:
      "Moves meeting notebooks left at the top of General into the Meetings folder. Sharing is not changed. With Dry run on (the default) it only lists what it would move in the run result; set Dry run to 0 to move them.",
    intervalMinutes: 60,
    enabledByDefault: false,
    settings: [
      { key: "dryRun", label: "Dry run (1 = list only, 0 = move)", unit: "", min: 0, max: 1, default: 1 },
      { key: "batchSize", label: "Notebooks per run", unit: "", min: 1, max: TIDY_BATCH_MAX, default: TIDY_BATCH_DEFAULT },
    ],
    handler: runMeetingNotebookTidy,
  },
  {
    name: "task-auto-archive",
    description:
      "Archives Done tasks (from when they were completed) and Cancelled tasks (from when they were cancelled) past the threshold so they drop off the project board.",
    // Weekly cadence; the board's Archive button can run the same sweep early.
    intervalMinutes: 10080,
    settings: [
      {
        key: "archiveAfterDays",
        label: "Archive after (idle)",
        unit: "days",
        min: 1,
        max: 365,
        default: 7,
      },
    ],
    handler: runTaskAutoArchive,
  },
  {
    name: "membership-status-sync",
    description:
      "Keeps member status (Active/Alumni) current: term-rollover Dartmouth sweep, daily re-sync of the ambiguous graduating cohort, and a DB-only recompute for time crossings.",
    intervalMinutes: 1440,
    settings: [
      {
        key: "maxApiPerRun",
        label: "Max Dartmouth API calls per run",
        unit: "",
        min: 10,
        max: 1000,
        default: 200,
      },
    ],
    handler: runMembershipStatusSync,
  },
  {
    name: "slack-identity-sync",
    description:
      "Resolves Slack user ids for members who joined the workspace after their provisioning step ran, so Hiring \u2192 Onboarding reports Slack status from live data instead of a one-shot snapshot. Only fills blanks \u2014 never clears a stored id.",
    intervalMinutes: 720,
    settings: [
      {
        key: "maxApiPerRun",
        label: "Max Slack lookups per run",
        unit: "",
        min: 10,
        max: 1000,
        default: 200,
      },
    ],
    handler: runSlackIdentitySync,
  },
  {
    name: "doc-search-index",
    description:
      "Backfills and repairs the document content search index: re-indexes page bodies whose CollabDocument is newer than the row search matches against (pages predating the index, edits made while it was unreachable). Pages are indexed on save too — this is the safety net.",
    intervalMinutes: 30,
    settings: [
      {
        key: "batchSize",
        label: "Pages per run",
        unit: "",
        min: 10,
        max: 2000,
        default: 200,
      },
    ],
    handler: runDocSearchIndex,
  },
  {
    name: "gallery-embed",
    description:
      "Embeds gallery photos in the background so search finds what is in them and each photo shows similar ones. Picks photos with no embedding, or one from an older model, oldest first. Skips when the embedding service is not configured.",
    intervalMinutes: 2,
    settings: [
      {
        key: "batchSize",
        label: "Photos per run",
        unit: "",
        min: 1,
        max: 100,
        default: 25,
      },
    ],
    handler: runGalleryEmbed,
  },
  {
    name: "signing-issuance",
    description:
      "Re-issues recurring (per-term) agreements each term: for every per-term document already put in force once, materializes the current term's binding and notifies its audience to sign.",
    intervalMinutes: 1440,
    handler: runSigningIssuance,
  },
  {
    name: "outbound-drain",
    description:
      "Drains the outbound message queue (email + Slack): sends Pending messages, retries transient failures with exponential backoff, defers over-cap sends to the next UTC day, and dead-letters exhausted ones. Single-leased, so it also paces egress. Runs inline after each enqueue too.",
    intervalMinutes: 1,
    settings: [
      { key: "batchSize", label: "Messages per run", unit: "", min: 1, max: 500, default: 50 },
      { key: "maxConcurrency", label: "Concurrent sends", unit: "", min: 1, max: 50, default: 5 },
      {
        key: "maxAttempts",
        label: "Attempts before dead-letter",
        unit: "",
        min: 1,
        max: 20,
        default: 6,
      },
      {
        key: "baseBackoffSeconds",
        label: "Base retry backoff",
        unit: "s",
        min: 5,
        max: 3600,
        default: 60,
      },
      { key: "lockSeconds", label: "Claim lock TTL", unit: "s", min: 30, max: 900, default: 120 },
    ],
    handler: runOutboundDrain,
  },
  {
    name: "infra-snapshot",
    description:
      "Sweeps every enabled Infrastructure-dashboard project's Fly.io + Neon accounts and caches inventory + usage to Postgres, so the dashboard renders instantly and keeps long-term usage trends. No-op when no projects are registered.",
    intervalMinutes: 60,
    settings: [
      {
        key: "neonAccessPerRun",
        label: "Projects whose Neon access is synced per run",
        unit: "",
        min: 0,
        max: 50,
        default: 5,
      },
    ],
    handler: runInfraSnapshot,
  },
  {
    name: "infra-setup-resume",
    description:
      "Picks up an infrastructure setup run that stopped moving, for example because a machine restarted mid-step, and keeps checking the first deploy of finished runs. Handles at most two runs a tick.",
    intervalMinutes: 3,
    handler: runInfraSetupResume,
  },
  {
    name: "timetable-sync",
    description:
      "Pre-syncs the Dartmouth public timetable into CourseOffering so the class composer can autofill title / period / location. One request per term fetches that term's whole catalog; each current/upcoming term is replaced atomically (adds, drops cancelled sections). Off by default — turn on with the classes feature.",
    intervalMinutes: 360,
    enabledByDefault: false,
    settings: [
      {
        key: "maxTermsPerRun",
        label: "Max terms synced per run",
        unit: "",
        min: 1,
        max: 20,
        default: 6,
      },
      {
        key: "requestSpacingMs",
        label: "Delay between term fetches",
        unit: "ms",
        min: 0,
        max: 10000,
        default: 1000,
      },
    ],
    handler: runTimetableSync,
  },
  {
    name: "applicant-email-index",
    description:
      "Indexes the applications@ shared inbox (headers only) and links each message to the applicant it was exchanged with, for the hiring review pages.",
    intervalMinutes: 10,
    enabledByDefault: false,
    settings: [
      {
        key: "backfillDays",
        label: "Initial backfill window",
        unit: "days",
        min: 1,
        max: 730,
        default: 365,
      },
      {
        key: "maxMessagesPerRun",
        label: "Max messages indexed per run",
        unit: "",
        min: 10,
        max: 500,
        default: 100,
      },
      {
        key: "overlapHours",
        label: "Incremental overlap",
        unit: "hours",
        min: 1,
        max: 168,
        default: 24,
      },
    ],
    handler: runApplicantEmailIndex,
  },
  {
    name: "partner-stale-sweep",
    description:
      "Nags Core once a week about an open partner card with no activity past the stale threshold (PartnerCrmSettings.staleDays).",
    intervalMinutes: 60,
    handler: runPartnerStaleSweep,
  },
  {
    name: "partner-next-step-reminders",
    description: "Reminds Core the morning a partner card's next step is due or overdue.",
    intervalMinutes: 5,
    handler: runPartnerNextStepReminders,
  },
  {
    name: "partner-renewal-sweep",
    description:
      "Reminds Core when a project's last planned term ends within 30 days and no decision exists for the next term. Links to Renewals.",
    intervalMinutes: 1440,
    handler: runPartnerRenewalSweep,
  },
  {
    name: "expense-unpaid-reminders",
    description:
      "Reminds staff about approved out-of-pocket expenses that have not been paid back, once per interval per expense. Does nothing while the Expenses flag is off.",
    intervalMinutes: 1440,
    settings: [
      {
        key: "unpaidAfterDays",
        label: "Remind after approved for",
        unit: "days",
        min: 1,
        max: 90,
        default: 14,
      },
    ],
    handler: runUnpaidExpenseReminders,
  },
  {
    name: "partner-request-expiry",
    description:
      "Marks a partner's meeting request Expired once its requested start time has passed while still Pending.",
    intervalMinutes: 60,
    handler: runPartnerRequestExpiry,
  },
  {
    name: "partner-email-index",
    description:
      "Indexes the partners@ shared inbox (headers only) and links each message to the partner contact it was exchanged with, for Partners.",
    intervalMinutes: 10,
    enabledByDefault: false,
    settings: [
      {
        key: "backfillDays",
        label: "Initial backfill window",
        unit: "days",
        min: 1,
        max: 730,
        default: 365,
      },
      {
        key: "maxMessagesPerRun",
        label: "Max messages indexed per run",
        unit: "",
        min: 10,
        max: 500,
        default: 100,
      },
      {
        key: "overlapHours",
        label: "Incremental overlap",
        unit: "hours",
        min: 1,
        max: 168,
        default: 24,
      },
    ],
    handler: runPartnerEmailIndex,
  },
  {
    name: "partner-survey-send",
    description:
      "Emails a partner org the post-project survey once their ProjectPartner link ends, within a 30-day lookback window, sending at most once per partnership (PartnerSurveyFormBinding must be set).",
    intervalMinutes: 1440,
    handler: runPartnerSurveySend,
  },
  {
    name: "wallet-restyle-broadcast",
    description:
      "On-demand: rolls out a wallet-pass design change to passes already on members' phones (Google REST patch in place + Apple APNs re-push). Disabled on a schedule — trigger it with “Run now” after a design change ships. New saves already show the current design; this restyles the installed ones. Idempotent — safe to re-run. Counts are in the run logs.",
    intervalMinutes: 1440,
    enabledByDefault: false,
    handler: runWalletRestyleBroadcastJob,
  },
  {
    name: "recording-finalizer",
    description:
      "Backstop for meeting recordings whose client never confirmed Stop cleanly, or whose transcription job never called back: starts processing (or finalizes empty) an abandoned Recording row, retries a Processing row stuck 30 minutes with no callback once, and fails it (deleting the audio) on a second timeout. Deletes a Pending row never claimed within 30 minutes.",
    intervalMinutes: 5,
    handler: runRecordingFinalizer,
  },
  {
    name: "meeting-record-prompts",
    description:
      "Notifies a meeting's organizer shortly before it starts, offering to record it (bell, desktop banner, Slack DM per preference). Skips when the series opted out, the project disabled recording, a recording already exists for the occurrence, or the meeting has no note to record into.",
    intervalMinutes: 1,
    settings: [
      {
        key: "leadMinutes",
        label: "Lead time before start",
        unit: "min",
        min: 0,
        max: 10,
        default: 1,
      },
    ],
    handler: runMeetingRecordPrompts,
  },
  {
    name: "meeting-notes-nudge",
    description:
      "Nudges a meeting recording's owner once its transcript is ready, when it hasn't been inserted into the note. Skips recordings with no scheduled meeting, before the configured delay past the occurrence's end.",
    intervalMinutes: 5,
    settings: [
      {
        key: "delayMinutes",
        label: "Delay after occurrence ends",
        unit: "min",
        min: 5,
        max: 120,
        default: 15,
      },
    ],
    handler: runMeetingNotesNudge,
  },
  {
    name: "opportunities-freshness",
    description:
      "Asks whoever shared a job in Community > Opportunities whether it's still open, closes it when they don't answer or its link stops working, and closes coffee chat asks after a month.",
    intervalMinutes: 60,
    settings: [
      { key: "askAfterDays", label: "Ask after", unit: "days", min: 7, max: 120, default: 30 },
      { key: "closeAfterDays", label: "Close with no answer after", unit: "days", min: 1, max: 30, default: 7 },
      { key: "chatAskDays", label: "Close coffee chat asks after", unit: "days", min: 7, max: 120, default: 30 },
    ],
    handler: runOpportunitiesFreshness,
  },
  {
    name: "alumni-outreach-nudge",
    description:
      "Reminds a card's owners when an alum emailed from Core > Alumni hasn't replied after 10 days. One reminder per email.",
    intervalMinutes: 24 * 60,
    enabledByDefault: false,
    handler: runAlumniOutreachNudge,
  },
  {
    name: "events-dispatch",
    description:
      "Numbers newly committed events in order so API clients can page through them, then deletes events past the retention window.",
    intervalMinutes: 1,
    settings: EVENTS_DISPATCH_SETTINGS,
    handler: runEventsDispatch,
  },
  {
    name: "webhook-deliver",
    description:
      "Sends queued webhook deliveries, retries failed ones on a backoff schedule, turns off webhooks that keep failing, and deletes old delivery records.",
    intervalMinutes: 1,
    settings: WEBHOOK_DELIVER_SETTINGS,
    handler: runWebhookDeliver,
  },
  {
    name: "developer-access-sweep",
    description:
      "Reminds owners a week before an API key expires, records keys that expired, and turns off service accounts and webhooks whose owner left the lab.",
    intervalMinutes: 15,
    handler: runDeveloperAccessSweep,
  },
];

registerFanOut(webhookFanOut);

export function jobByName(name: string): JobDefinition | undefined {
  return JOBS.find((j) => j.name === name);
}
