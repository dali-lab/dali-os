// Registry of typed notification events. Every Notification row carries an
// `eventType` from this table; notify() (app/lib/notify.server.ts) resolves
// each recipient's channels from their NotificationPreference row, falling
// back to the `defaults` here when no row exists. Defaults mostly preserve the
// pre-preference-layer behavior for a user with zero preference rows; the
// exceptions are a short list of high-signal, low-frequency events that default
// to Instant email (lab announcements, onboarding, staffing assignments,
// fellowship invites, sign requests, plus the education announcement/certificate
// flows that always emailed).
//
// Client-safe on purpose (no process.env, no server imports): the settings
// page renders its matrix from this table.

import type { NotificationKind } from "~/generated/prisma/client";

export type EmailDefault = "Instant" | "Daily" | "Weekly" | "Off";

export type EventDef = {
  // Default NotificationKind stamped on rows (a caller may override, e.g.
  // the admin composer's kind picker). `kind` stays the UI discriminator;
  // eventType is the preference/digest key.
  kind: NotificationKind;
  // Settings-page section and digest grouping.
  area:
    | "Meetings"
    | "Tasks"
    | "Staffing"
    | "Documents"
    | "Hiring"
    | "Education"
    | "Mentorship"
    | "Announcements"
    | "Forms"
    | "Onboarding"
    | "Partners"
    | "People"
    | "Community"
    | "Expenses"
    | "Developer"
    | "Infrastructure";
  label: string;
  description: string;
  // The in-app row IS the workflow surface (RSVP buttons, form todo,
  // interview tile) — not muteable; dispatch ignores inApp:false rows and
  // the settings page renders the toggle disabled.
  lockedInApp?: boolean;
  // Email for this event is owned by a feature-specific template pipeline
  // (e.g. education decision emails); notify() never emails these and the
  // settings page shows no email control.
  externalEmail?: boolean;
  // Loses its value if seen late (meeting starting, spontaneous lab event).
  // The desktop app surfaces these with sound and pins them in its tray.
  timeSensitive?: boolean;
  // Only admins ever receive this event, so its settings row is shown only to
  // admins (and the save action ignores it for non-admins).
  adminOnly?: boolean;
  // Same idea as `adminOnly` but for the Core-wide Partners area: no partner
  // application has an owner (spec §3 dropped assignedMeeterId), so every
  // partner event fans out to all of Core and no one outside Core ever
  // receives one. The settings-page route/component is expected to hide
  // these rows from non-Core viewers the same way it already does for
  // `adminOnly`; that gate is out of scope for this change (see the
  // notify.server-area change notes) and still needs to be wired in.
  coreOnly?: boolean;
  // Opt-in coalescing window (ms). When set, notify() merges a second
  // notification for the same (recipient, eventType, link) inside the window
  // into the existing in-app row instead of writing a new one — taming a burst
  // (e.g. many comments on one task) into one row that re-surfaces unread with
  // a refreshed preview. Email/Slack stay suppressed to one-per-window.
  coalesceWindowMs?: number;
  // Singular noun for the merged-body summary ("comment" → "3 new comments").
  // Only read when coalesceWindowMs is set; omit to keep the latest preview
  // without a count prefix.
  coalesceNoun?: string;
  // Unread rows older than this drop off live surfaces on their own.
  staleAfterMs?: number;
  // `desktop` gates the native banner the desktop app raises for an in-app
  // row — it is a sub-preference of inApp (no row, no banner), resolved at
  // feed-read time so a preference change applies to unseen rows too.
  defaults: { inApp: boolean; desktop: boolean; slackDm: boolean; email: EmailDefault };
  // Who can receive this event; omitted means lab members only.
  audiences?: readonly Audience[];
  // Email default for portal students and partners, who rarely open the app.
  outsideEmail?: EmailDefault;
};

// member: has a DALIMember row. partner: a partner contact's account.
// portal: everyone else who signs in (non-member Dartmouth students).
export type Audience = "member" | "portal" | "partner";

export function reachesAudience(def: EventDef, audience: Audience): boolean {
  return (def.audiences ?? ["member"]).includes(audience);
}

export function defaultEmailFor(def: EventDef, audience: Audience): EmailDefault {
  return audience === "member" ? def.defaults.email : (def.outsideEmail ?? def.defaults.email);
}

const STUDENTS = ["member", "portal"] as const;

export const EVENT_TYPES = {
  "meeting.invite": {
    kind: "MeetingInvite",
    area: "Meetings",
    label: "Meeting invites",
    description: "When someone schedules a meeting with you.",
    lockedInApp: true,
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Off" },
  },
  "meeting.reminder": {
    kind: "MeetingReminder",
    area: "Meetings",
    label: "Meeting reminders",
    description: "15 minutes before a meeting you're in starts.",
    timeSensitive: true,
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Off" },
  },
  "meeting.cancelled": {
    kind: "General",
    area: "Meetings",
    label: "Meeting cancellations",
    description: "When a meeting you were invited to is cancelled.",
    staleAfterMs: 3 * 24 * 3_600_000,
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Off" },
  },
  "meeting.time_proposed": {
    kind: "General",
    area: "Meetings",
    label: "Proposed time changes",
    description: "When an invitee proposes a new time for a meeting you organized.",
    staleAfterMs: 7 * 24 * 3_600_000,
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Off" },
  },
  "booking.created": {
    kind: "General",
    area: "Meetings",
    label: "New bookings",
    description: "When someone books time with you through a booking link.",
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Instant" },
  },
  "booking.rescheduled": {
    kind: "General",
    area: "Meetings",
    label: "Rescheduled bookings",
    description: "When someone moves a booking they made through your booking link.",
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Instant" },
  },
  "booking.cancelled": {
    kind: "General",
    area: "Meetings",
    label: "Cancelled bookings",
    description: "When someone cancels a booking they made through your booking link.",
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Instant" },
  },
  "meeting.record_prompt": {
    kind: "General",
    area: "Meetings",
    label: "Record this meeting?",
    description: "One minute before a meeting you organize starts, when it can be recorded.",
    timeSensitive: true,
    staleAfterMs: 3 * 3_600_000,
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Off" },
  },
  "meeting.cancelled_in_google": {
    kind: "General",
    area: "Meetings",
    label: "Meetings deleted in Google Calendar",
    description: "When a meeting you organize was deleted in Google Calendar, so DALI OS cancelled it too.",
    defaults: { inApp: true, desktop: false, slackDm: false, email: "Off" },
  },
  "meeting.google_conflict": {
    kind: "General",
    area: "Meetings",
    label: "Meeting changed in DALI OS and Google Calendar",
    description: "When a meeting you organize was edited in both places and DALI OS kept the Google Calendar version.",
    defaults: { inApp: true, desktop: false, slackDm: false, email: "Off" },
  },
  "meeting.google_delete_unconfirmed": {
    kind: "General",
    area: "Meetings",
    label: "Meeting may be deleted in Google Calendar",
    description: "When a meeting you organize may have been deleted in Google Calendar and needs your check.",
    defaults: { inApp: true, desktop: false, slackDm: false, email: "Off" },
  },
  "meeting.transcript_ready": {
    kind: "General",
    area: "Meetings",
    label: "Transcript ready",
    description:
      "After a meeting you recorded, when its transcript is ready and hasn't been added to the note.",
    staleAfterMs: 7 * 24 * 3_600_000,
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Off" },
  },
  "meeting.check_in_closed": {
    kind: "General",
    area: "Meetings",
    label: "Check-in closed",
    description: "After self check-in closes for a meeting you organize, with who was marked absent.",
    staleAfterMs: 7 * 24 * 3_600_000,
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Daily" },
  },
  "meeting.attendance_wrap_up": {
    kind: "General",
    area: "Meetings",
    label: "Attendance to finish",
    description: "When a meeting you organize ends and some people aren’t marked yet.",
    staleAfterMs: 2 * 24 * 3_600_000,
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Off" },
  },
  "meeting.attendance_not_taken": {
    kind: "General",
    area: "Meetings",
    label: "Attendance not taken",
    description: "The morning after a meeting you organize, when some people still aren’t marked.",
    staleAfterMs: 7 * 24 * 3_600_000,
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Daily" },
  },
  "meeting.marked_absent": {
    kind: "General",
    area: "Meetings",
    label: "Marked absent",
    description: "When you’re marked absent from a meeting, so you can tell the organizer if that’s wrong.",
    staleAfterMs: 7 * 24 * 3_600_000,
    defaults: { inApp: true, desktop: true, slackDm: true, email: "Daily" },
  },
  "meeting.excuse_requested": {
    kind: "General",
    area: "Meetings",
    label: "Can’t make it requests",
    description: "When someone asks to be excused from a meeting you organize.",
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Daily" },
  },
  "meeting.excuse_decided": {
    kind: "General",
    area: "Meetings",
    label: "Can’t make it decisions",
    description: "When the organizer approves or declines your request to be excused.",
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Daily" },
  },
  "room.booking_bumped": {
    kind: "General",
    area: "Meetings",
    label: "Room bumped for interviews",
    description: "When your room booking or meeting loses its room to a hiring cycle's interview hold.",
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Instant" },
  },
  "class.schedule_changed": {
    kind: "General",
    area: "Meetings",
    label: "Class schedule changes",
    description: "When Dartmouth changes the time or room of a class you added.",
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Off" },
    timeSensitive: true,
  },
  "class.add_reminder": {
    kind: "General",
    area: "Meetings",
    label: "Add your classes",
    description: "Reminders before a term starts to add your classes, until you do.",
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Instant" },
  },
  "mentorship.note_reminder": {
    kind: "General",
    area: "Mentorship",
    label: "Mentorship note reminders",
    description:
      "When Core reminds you to fill in your weekly mentorship notes.",
    // Slack is force-sent by the nudge action itself (bypassing this
    // preference on purpose), so notify() must not also DM here.
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Off" },
  },
  "task.due_reminder": {
    kind: "General",
    area: "Tasks",
    label: "Task deadline reminders",
    description: "A day before and at the moment a task you're assigned is due.",
    defaults: { inApp: true, desktop: true, slackDm: true, email: "Off" },
  },
  "api-key.expiring": {
    kind: "General",
    area: "Developer",
    label: "API key expiring",
    description: "A week before one of your API keys, or a key on a service account you answer for, expires.",
    defaults: { inApp: true, desktop: false, slackDm: false, email: "Instant" },
  },
  "webhook.disabled": {
    kind: "General",
    area: "Developer",
    label: "Webhook turned off",
    description: "When a webhook you own, or one on a service account you answer for, is turned off after repeated failures.",
    defaults: { inApp: true, desktop: false, slackDm: false, email: "Instant" },
  },
  "service-account.disabled": {
    kind: "General",
    area: "Developer",
    label: "Service account turned off",
    description: "When the member responsible for a service account leaves the lab and its account is turned off.",
    adminOnly: true,
    defaults: { inApp: true, desktop: false, slackDm: false, email: "Instant" },
  },
  "alumni.outreach_no_reply": {
    kind: "General",
    area: "Tasks",
    label: "Alumni outreach with no reply",
    description: "When an alum you emailed hasn't replied after 10 days.",
    defaults: { inApp: true, desktop: false, slackDm: false, email: "Daily" },
  },
  "task.assigned": {
    kind: "General",
    area: "Tasks",
    label: "Task assignments",
    description: "When someone assigns you to a task.",
    defaults: { inApp: true, desktop: true, slackDm: true, email: "Off" },
  },
  "task.comment": {
    kind: "General",
    area: "Tasks",
    label: "Task comments",
    description: "New comments on tasks you're assigned.",
    coalesceWindowMs: 60 * 60_000, // one ping per task per hour
    coalesceNoun: "comment",
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Off" },
  },
  "task.status_changed": {
    kind: "General",
    area: "Tasks",
    label: "Task status changes",
    description: "When someone moves a task you're assigned to a new status.",
    staleAfterMs: 7 * 24 * 3_600_000,
    defaults: { inApp: false, desktop: false, slackDm: false, email: "Off" },
  },
  "task.attention": {
    kind: "General",
    area: "Tasks",
    label: "Stuck task check-ins",
    description: "When a teammate asks if you're still on a task that has gone quiet.",
    defaults: { inApp: true, desktop: true, slackDm: true, email: "Off" },
  },
  "task.github_update": {
    kind: "General",
    area: "Tasks",
    label: "GitHub task updates",
    description: "When a linked GitHub issue closes or reopens one of your tasks.",
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Off" },
  },
  "collab.comment_reply": {
    kind: "General",
    area: "Documents",
    label: "Comment replies",
    description: "Replies in document and file comment threads you're part of.",
    coalesceWindowMs: 30 * 60_000, // one ping per thread per half hour
    coalesceNoun: "reply",
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Off" },
    audiences: ["member", "partner"],
    outsideEmail: "Instant",
  },
  "file.comment": {
    kind: "General",
    area: "Documents",
    label: "File feedback",
    description: "New comments on files you uploaded or are working on via a task.",
    coalesceWindowMs: 60 * 60_000,
    coalesceNoun: "comment",
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Off" },
  },
  "file.new_version": {
    kind: "General",
    area: "Documents",
    label: "New file versions",
    description: "When a new version of a file you commented on or are working on is uploaded.",
    coalesceWindowMs: 60 * 60_000,
    coalesceNoun: "version",
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Off" },
  },
  "pagedoc.mention": {
    kind: "General",
    area: "Documents",
    label: "Mentions",
    description: "When someone @mentions you in a document or comment.",
    defaults: { inApp: true, desktop: true, slackDm: true, email: "Off" },
  },
  "document.shared_with_you": {
    kind: "General",
    area: "Documents",
    label: "Documents shared with you",
    description: "When someone shares a document with you or raises your access level.",
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Off" },
  },
  "document.sign_request": {
    kind: "General",
    area: "Documents",
    label: "Documents to sign",
    description:
      "When you're required to review and sign an agreement (e.g. a term or mentorship agreement).",
    // The in-app row is the workflow surface (links to the signing page) and is
    // a hard-gate requirement, so it can't be muted.
    lockedInApp: true,
    timeSensitive: true,
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Instant" },
  },
  "document.countersign_request": {
    kind: "General",
    area: "Documents",
    label: "Agreements to countersign",
    description:
      "When your mentor has signed a mentorship agreement and you're required to countersign it.",
    // Same hard-gate workflow surface as sign_request — the mentee is blocked
    // until they countersign, so the in-app row can't be muted.
    lockedInApp: true,
    timeSensitive: true,
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Instant" },
  },
  "document.withdrawn": {
    kind: "General",
    area: "Documents",
    label: "Agreements withdrawn",
    description: "When an agreement you were asked to sign, or already signed, is withdrawn.",
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Instant" },
  },
  "staffing.assigned": {
    kind: "General",
    area: "Staffing",
    label: "Staffing assignments",
    description: "When your project assignment for a term is confirmed.",
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Instant" },
  },
  "timesheet.due_reminder": {
    kind: "General",
    area: "Staffing",
    label: "Timesheet reminders",
    description: "Before each biweekly pay period closes, a nudge to log and submit your hours.",
    defaults: { inApp: true, desktop: true, slackDm: true, email: "Off" },
  },
  "hiring.interview_assigned": {
    kind: "General",
    area: "Hiring",
    label: "Interview assignments",
    description: "When you're assigned to conduct an interview.",
    lockedInApp: true,
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Off" },
  },
  "hiring.interview_cancelled": {
    kind: "General",
    area: "Hiring",
    label: "Interview cancellations",
    description: "When an interview you were assigned to is cancelled or moved to a new time.",
    lockedInApp: true,
    // The ICS cancellation already goes out by email; this is the in-app tile.
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Off" },
  },
  "hiring.fellowship_invite": {
    kind: "General",
    area: "Hiring",
    label: "Fellowship invitations",
    description: "When a fellowship (intern → full-time) application window opens for you.",
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Instant" },
  },
  "hiring.core_invite": {
    kind: "General",
    area: "Hiring",
    label: "Core application invitations",
    description: "When a Core application window opens for you.",
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Instant" },
  },
  "hiring.core_decision": {
    kind: "General",
    area: "Hiring",
    label: "Core application decisions",
    description: "When a decision on your Core application is released, or you're added to Core.",
    lockedInApp: true,
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Instant" },
  },
  "hiring.feedback_requested": {
    kind: "General",
    area: "Hiring",
    label: "Feedback requests",
    description: "When an applicant who wasn't accepted asks for feedback on a role you lead or a cycle you run.",
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Instant" },
  },
  "partner.inquiry_received": {
    kind: "General",
    area: "Partners",
    label: "New partner inquiry",
    description: "When a new partner application comes in from the portal or an inbound email.",
    coreOnly: true,
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Daily" },
  },
  "partner.meeting_requested": {
    kind: "General",
    area: "Partners",
    label: "Partner asked for a meeting",
    description: "When a partner requests a meeting through the portal scheduler.",
    coreOnly: true,
    timeSensitive: true,
    defaults: { inApp: true, desktop: true, slackDm: true, email: "Instant" },
  },
  "infra.quota_threshold": {
    kind: "General",
    area: "Infrastructure",
    label: "Database near its limit",
    description: "When a project database reaches 75% and again at 90% of a monthly compute or transfer limit.",
    coreOnly: true,
    timeSensitive: true,
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Instant" },
  },
  "partner.stale": {
    kind: "General",
    area: "Partners",
    label: "Partner card gone quiet",
    description: "When an open partner card has had no activity past the stale threshold.",
    coreOnly: true,
    defaults: { inApp: true, desktop: false, slackDm: false, email: "Daily" },
  },
  "partner.next_step_due": {
    kind: "General",
    area: "Partners",
    label: "Partner next step due",
    description: "When the next step on a partner card is due today or overdue.",
    coreOnly: true,
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Off" },
  },
  "partner.renewal_due": {
    kind: "General",
    area: "Partners",
    label: "Partner project ending, renewal created",
    description:
      "When a partner's project is ending soon and a renewal card is created automatically.",
    coreOnly: true,
    defaults: { inApp: true, desktop: false, slackDm: false, email: "Daily" },
  },
  "partner.contract_signed": {
    kind: "General",
    area: "Partners",
    label: "Partner signed the contract",
    description: "When a partner signs their contract.",
    coreOnly: true,
    defaults: { inApp: true, desktop: false, slackDm: true, email: "Instant" },
  },
  "partner.sow_approved": {
    kind: "General",
    area: "Partners",
    label: "Partner approved the statement of work",
    description: "When a partner approves the statement of work for their project.",
    coreOnly: true,
    defaults: { inApp: true, desktop: false, slackDm: false, email: "Instant" },
  },
  "partner.sow_shared": {
    kind: "General",
    area: "Partners",
    label: "Statement of work shared",
    description: "When the DALI team shares a statement of work for you to review.",
    externalEmail: true,
    audiences: ["partner"],
    defaults: { inApp: true, desktop: false, slackDm: false, email: "Off" },
  },
  "partner.contract_sent": {
    kind: "General",
    area: "Partners",
    label: "Contract ready to sign",
    description: "When your contract is ready to sign.",
    externalEmail: true,
    audiences: ["partner"],
    defaults: { inApp: true, desktop: false, slackDm: false, email: "Off" },
  },
  "partner.contract_withdrawn": {
    kind: "General",
    area: "Partners",
    label: "Contract withdrawn",
    description: "When a contract you were asked to sign is withdrawn.",
    externalEmail: true,
    audiences: ["partner"],
    defaults: { inApp: true, desktop: false, slackDm: false, email: "Off" },
  },
  "partner.decision": {
    kind: "General",
    area: "Partners",
    label: "Decision on your project",
    description: "When the DALI team decides on your project inquiry.",
    externalEmail: true,
    audiences: ["partner"],
    defaults: { inApp: true, desktop: false, slackDm: false, email: "Off" },
  },
  "partner.more_info_requested": {
    kind: "General",
    area: "Partners",
    label: "More information requested",
    description: "When the DALI team asks for more information about your project.",
    externalEmail: true,
    audiences: ["partner"],
    defaults: { inApp: true, desktop: false, slackDm: false, email: "Off" },
  },
  "partner.meeting_request_accepted": {
    kind: "General",
    area: "Partners",
    label: "Meeting request accepted",
    description: "When the DALI team accepts your meeting request.",
    externalEmail: true,
    audiences: ["partner"],
    defaults: { inApp: true, desktop: false, slackDm: false, email: "Off" },
  },
  "partner.meeting_request_declined": {
    kind: "General",
    area: "Partners",
    label: "Meeting request declined",
    description: "When the DALI team can't make the time you requested.",
    externalEmail: true,
    audiences: ["partner"],
    defaults: { inApp: true, desktop: false, slackDm: false, email: "Off" },
  },
  "partner.survey_invite": {
    kind: "General",
    area: "Partners",
    label: "Feedback survey",
    description: "When your project wraps up and the feedback survey is ready.",
    externalEmail: true,
    audiences: ["partner"],
    defaults: { inApp: true, desktop: false, slackDm: false, email: "Off" },
  },
  "partner.survey_received": {
    kind: "General",
    area: "Partners",
    label: "Partner feedback received",
    description: "When a partner submits the post-project feedback survey.",
    coreOnly: true,
    defaults: { inApp: true, desktop: false, slackDm: false, email: "Daily" },
  },
  "partner.referral_received": {
    kind: "General",
    area: "Partners",
    label: "New partner referral",
    description: "When a member refers a potential partner through the bounty program.",
    coreOnly: true,
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Daily" },
  },
  announcement: {
    kind: "SystemAnnouncement",
    area: "Announcements",
    label: "Lab announcements",
    description: "Announcements and action items sent by Core.",
    lockedInApp: true,
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Instant" },
  },
  listserv: {
    kind: "General",
    area: "Announcements",
    label: "Listserv emails",
    description: "New listserv submissions to review, and updates on the ones you submitted.",
    coreOnly: true,
    defaults: { inApp: true, desktop: false, slackDm: false, email: "Off" },
  },
  "member.onboarding": {
    kind: "SystemAnnouncement",
    area: "Onboarding",
    label: "Onboarding steps",
    description: "Your onboarding checklist when you join the lab.",
    lockedInApp: true,
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Instant" },
  },
  "member.onboarding.reminder": {
    kind: "SystemAnnouncement",
    area: "Onboarding",
    label: "Onboarding reminders",
    description:
      "In-app nudges from Core when an onboarding step is still incomplete. Email reminders are sent separately and never paired with an in-app ping.",
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Off" },
  },
  "journey.lab_submitted": {
    kind: "General",
    area: "Onboarding",
    label: "Lab work to review",
    description: "When someone submits whiteboard or document lab work on an onboarding journey you can edit.",
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Off" },
  },
  "journey.lab_reviewed": {
    kind: "General",
    area: "Onboarding",
    label: "Lab reviews",
    description: "When a mentor approves your onboarding lab work or asks for changes.",
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Off" },
  },
  "form.submission": {
    kind: "General",
    area: "Forms",
    label: "Form responses",
    description: "When someone submits a form you created (per-form toggle).",
    coalesceWindowMs: 60 * 60_000, // one ping per form per hour
    coalesceNoun: "response",
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Off" },
  },
  "form.reminder": {
    kind: "General",
    area: "Forms",
    label: "Form reminders",
    description: "When a form you were asked to fill out is still waiting on you.",
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Instant" },
  },
  "education.announcement": {
    kind: "Education",
    area: "Education",
    label: "Course announcements",
    description: "Announcements from instructors of your offerings.",
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Instant" },
    audiences: STUDENTS,
  },
  "education.decision": {
    kind: "Education",
    area: "Education",
    label: "Application decisions",
    description: "Decisions on your education applications.",
    externalEmail: true,
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Off" },
    audiences: STUDENTS,
  },
  "education.application_received": {
    kind: "Education",
    area: "Education",
    label: "Application receipts",
    description: "A confirmation when your application is waiting on review.",
    defaults: { inApp: true, desktop: false, slackDm: false, email: "Instant" },
    audiences: STUDENTS,
  },
  "education.assignment": {
    kind: "Education",
    area: "Education",
    label: "New assignments",
    description: "When an instructor posts an assignment.",
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Off" },
    audiences: STUDENTS,
    outsideEmail: "Instant",
  },
  "education.discussion": {
    kind: "Education",
    area: "Education",
    label: "Discussion replies",
    description: "Replies in discussion threads you're part of.",
    coalesceWindowMs: 30 * 60_000,
    coalesceNoun: "reply",
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Off" },
    audiences: STUDENTS,
  },
  "education.feedback_request": {
    kind: "SystemAnnouncement",
    area: "Education",
    label: "Feedback requests",
    description: "Session feedback and exit-survey forms to fill.",
    lockedInApp: true,
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Off" },
    audiences: STUDENTS,
    outsideEmail: "Instant",
  },
  "education.certificate": {
    kind: "Education",
    area: "Education",
    label: "Certificates",
    description: "When you're issued a certificate of completion.",
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Instant" },
    audiences: STUDENTS,
  },
  "education.session_reminder": {
    kind: "Education",
    area: "Education",
    label: "Session reminders",
    description: "A reminder before each session of a course you're enrolled in.",
    timeSensitive: true,
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Off" },
    audiences: STUDENTS,
    outsideEmail: "Instant",
  },
  "education.grade": {
    kind: "Education",
    area: "Education",
    label: "Grades & feedback",
    description: "When an instructor grades or leaves feedback on your submission.",
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Off" },
    audiences: STUDENTS,
    outsideEmail: "Instant",
  },
  "education.ce_reminder": {
    kind: "Education",
    area: "Education",
    label: "CE credit reminders",
    description: "A nudge when you still owe your continuing-education credit for the term.",
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Off" },
  },
  "member.promotion": {
    kind: "General",
    area: "Staffing",
    label: "Member promotions",
    description:
      "When a member is promoted to a new pay level, made an instructor, or added to Core.",
    adminOnly: true,
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Off" },
  },
  "blog.submitted": {
    kind: "General",
    area: "Documents",
    label: "Stories to review",
    description: "When a member submits a story for approval.",
    adminOnly: true,
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Off" },
  },
  "blog.approved": {
    kind: "General",
    area: "Documents",
    label: "Story approvals",
    description: "When a story you submitted is approved and published.",
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Off" },
  },
  "blog.comment": {
    kind: "General",
    area: "Documents",
    label: "Story comments",
    description: "New comments on stories you wrote.",
    coalesceWindowMs: 60 * 60_000,
    coalesceNoun: "comment",
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Off" },
  },
  "blog.reaction": {
    kind: "General",
    area: "Documents",
    label: "Story reactions",
    description: "When someone reacts to a story you wrote.",
    coalesceWindowMs: 60 * 60_000,
    coalesceNoun: "reaction",
    staleAfterMs: 7 * 24 * 3_600_000,
    defaults: { inApp: true, desktop: false, slackDm: false, email: "Off" },
  },
  "alumni.history_correction": {
    kind: "General",
    area: "People",
    label: "Alumni history corrections",
    description: "When an alum reports that their DALI projects or roles are wrong or missing.",
    coreOnly: true,
    defaults: { inApp: true, desktop: false, slackDm: false, email: "Daily" },
  },
  "coffee_chat.invite": {
    kind: "General",
    area: "People",
    label: "Coffee chat invites",
    description: "When someone invites you to a coffee chat.",
    lockedInApp: true,
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Instant" },
  },
  "coffee_chat.accepted": {
    kind: "General",
    area: "People",
    label: "Coffee chat accepted",
    description: "When a coffee chat invite is accepted, whether you sent it or accepted it.",
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Instant" },
  },
  "coffee_chat.declined": {
    kind: "General",
    area: "People",
    label: "Coffee chat declined",
    description: "When someone declines a coffee chat invite you sent.",
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Instant" },
  },
  "resume_review.invite": {
    kind: "General",
    area: "People",
    label: "Resume review requests",
    description: "When someone asks you to review their resume.",
    lockedInApp: true,
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Instant" },
  },
  "resume_review.accepted": {
    kind: "General",
    area: "People",
    label: "Resume review accepted",
    description: "When a resume review request is accepted, whether you sent it or accepted it.",
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Instant" },
  },
  "resume_review.declined": {
    kind: "General",
    area: "People",
    label: "Resume review declined",
    description: "When someone declines a resume review request you sent.",
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Instant" },
  },
  "gallery.comment": {
    kind: "General",
    area: "Community",
    label: "Gallery comments",
    description: "New comments on photos you posted to the gallery.",
    coalesceWindowMs: 60 * 60_000,
    coalesceNoun: "comment",
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Off" },
  },
  "gallery.reaction": {
    kind: "General",
    area: "Community",
    label: "Gallery reactions",
    description: "When someone reacts to a photo you posted to the gallery.",
    coalesceWindowMs: 60 * 60_000,
    coalesceNoun: "reaction",
    staleAfterMs: 7 * 24 * 3_600_000,
    defaults: { inApp: true, desktop: false, slackDm: false, email: "Off" },
  },
  "community.event_nearby": {
    kind: "General",
    area: "Community",
    label: "Alumni events near you",
    description: "When an alum hosts an event within 50 km of where you're based.",
    defaults: { inApp: false, desktop: false, slackDm: false, email: "Off" },
  },
  "opportunities.interest": {
    kind: "General",
    area: "Community",
    label: "Interest in your jobs",
    description: "When someone says they're interested in a job you shared.",
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Instant" },
  },
  "opportunities.chat_offered": {
    kind: "General",
    area: "Community",
    label: "Coffee chat offers",
    description: "When someone offers to chat about something you asked.",
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Instant" },
  },
  "opportunities.chat_ask_match": {
    kind: "General",
    area: "Community",
    label: "Coffee chat asks for you",
    description: "When someone asks to chat about a topic on your Ask me about list or a review you're open to.",
    defaults: { inApp: false, desktop: false, slackDm: false, email: "Off" },
  },
  "opportunities.still_open": {
    kind: "General",
    area: "Community",
    label: "Is your job still open?",
    description: "A check-in a month after you share a job. Posts with no answer are closed.",
    defaults: { inApp: true, desktop: false, slackDm: false, email: "Instant" },
  },
  "opportunities.referral_shipped": {
    kind: "General",
    area: "Community",
    label: "Your referral became a project",
    description: "When a partner you referred becomes a DALI project.",
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Instant" },
  },
  "chart_string.ledger": {
    kind: "General",
    area: "Staffing",
    label: "Chart strings and Dartmouth's ledger",
    description:
      "When Dartmouth's ledger changes what it says about a chart string in use, or a sponsored project has no chart string for the next term.",
    adminOnly: true,
    defaults: { inApp: true, desktop: false, slackDm: false, email: "Daily" },
  },
  "expense.submitted": {
    kind: "General",
    area: "Expenses",
    label: "Expenses to review or approve",
    description: "When someone files an expense you can review or approve.",
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Daily" },
  },
  "expense.returned": {
    kind: "General",
    area: "Expenses",
    label: "Expense returned",
    description: "When an approver returns your expense with a note.",
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Daily" },
  },
  "expense.resubmitted": {
    kind: "General",
    area: "Expenses",
    label: "Expenses resubmitted to you",
    description: "When someone resubmits an expense you returned.",
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Daily" },
  },
  "expense.approved": {
    kind: "General",
    area: "Expenses",
    label: "Expense approved",
    description: "When your personal card expense is approved and will be paid back.",
    defaults: { inApp: true, desktop: false, slackDm: false, email: "Daily" },
  },
  "expense.paid": {
    kind: "General",
    area: "Expenses",
    label: "Expense paid",
    description: "When your out-of-pocket expense is marked as paid back.",
    defaults: { inApp: true, desktop: false, slackDm: false, email: "Daily" },
  },
  "expense.needs_receipt": {
    kind: "General",
    area: "Expenses",
    label: "Receipt needed",
    description: "When a charge on a card you can use has no receipt yet.",
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Daily" },
  },
  "expense.unpaid_reminder": {
    kind: "General",
    area: "Expenses",
    label: "Unpaid reimbursements",
    description: "A reminder about approved expenses that have not been paid back.",
    defaults: { inApp: true, desktop: false, slackDm: false, email: "Daily" },
  },
  "expense.reviewed": {
    kind: "General",
    area: "Expenses",
    label: "Staff card expense reviewed",
    description: "When staff mark your staff card expense as reviewed.",
    defaults: { inApp: true, desktop: false, slackDm: false, email: "Off" },
  },
  "expense.review_reminder": {
    kind: "General",
    area: "Expenses",
    label: "Expenses waiting for your review",
    description: "A reminder about submitted expenses you can review or approve that have waited a few days.",
    defaults: { inApp: true, desktop: false, slackDm: false, email: "Daily" },
  },
  "expense.idle_nudge": {
    kind: "General",
    area: "Expenses",
    label: "Expenses you have not submitted",
    description: "A reminder about your drafts and returned expenses that have sat untouched for a while.",
    defaults: { inApp: true, desktop: false, slackDm: false, email: "Off" },
  },
  "expense.statement_reminder": {
    kind: "General",
    area: "Expenses",
    label: "Card statement upload",
    description: "A monthly reminder to upload the statement for a card you own.",
    defaults: { inApp: true, desktop: false, slackDm: false, email: "Off" },
  },
  // Fallback stamped on rows that predate the registry (schema column
  // default). Never emitted by code; hidden from the settings page.
  general: {
    kind: "General",
    area: "Announcements",
    label: "Other",
    description: "Everything else.",
    defaults: { inApp: true, desktop: true, slackDm: false, email: "Off" },
  },
} as const satisfies Record<string, EventDef>;

export type EventType = keyof typeof EVENT_TYPES;

export const EVENT_TYPE_KEYS = Object.keys(EVENT_TYPES) as EventType[];

export const CORE_ONLY_EVENT_TYPES = EVENT_TYPE_KEYS.filter(
  (key) => (EVENT_TYPES[key] as EventDef).coreOnly === true,
);

export function isEventType(value: unknown): value is EventType {
  return typeof value === "string" && value in EVENT_TYPES;
}

export const PROJECT_WORK_EVENT_TYPES = EVENT_TYPE_KEYS.filter(
  (key) => (EVENT_TYPES[key] as EventDef).area === "Tasks",
);

export function isProjectWorkEvent(eventType: string | null | undefined): boolean {
  return isEventType(eventType) && (EVENT_TYPES[eventType] as EventDef).area === "Tasks";
}
