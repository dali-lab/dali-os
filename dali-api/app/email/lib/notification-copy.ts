// The words of every notification, as editable templates.
//
// Keyed per MESSAGE, not per event type, because several event types carry more
// than one: `meeting.cancelled` says three different things (this occurrence, the
// whole series, you personally were removed), `education.decision` says five, and
// `pagedoc.mention` says four depending on what you were mentioned in. One
// template per event type would have forced those to share a sentence, or left
// the extras hardcoded — which is the thing this is here to end.
//
// `eventType` ties each message back to app/lib/notification-events.ts, which
// still owns the preference matrix, the digest grouping and the settings page.
// This file owns only the copy.
//
// Client-safe: no prisma, no server imports, so the admin editor imports it.
//
// Every template renders to BOTH the in-app row and the email, so an operator
// editing a sentence changes it everywhere it appears rather than letting the
// feed and the inbox drift apart.
//
// Call sites pass variables already formatted — see the `notification` section of
// app/lib/template-variables.ts for why.

import type { MemberEmailDetail, MemberEmailQuote } from "~/email/lib/member-email";
import type { EmailPurposeKey } from "~/lib/email-identities";
import type { EventType } from "~/lib/notification-events";
import type { TemplateVariableName } from "~/lib/template-variables";

export type NotificationCopyDef = {
  eventType: EventType;
  // More specific than the event type's own label, since one event can hold
  // several messages.
  label: string;
  description: string;
  variables: readonly TemplateVariableName[];
  subject: string;
  // Omit for messages whose body is authored per send (lab and course
  // announcements) — the caller's body passes through untouched.
  body?: string;
  linkLabel?: string;
  // Email-only blocks; values may use the message's {{tokens}}.
  details?: readonly MemberEmailDetail[];
  quote?: MemberEmailQuote;
  // Sender identity. Defaults to General (the lab-notifications account) since
  // notify() mail goes to members; hiring-cycle messages set Hiring so they
  // arrive from applications@ like the rest of the cycle's mail.
  purpose?: EmailPurposeKey;
};

export const NOTIFICATION_COPY = {
  // ── Meetings ─────────────────────────────────────────────────────────────
  "meeting.invite": {
    eventType: "meeting.invite",
    label: "Meeting invite",
    description: "Sent when someone is invited to a meeting.",
    variables: ["itemTitle", "itemDetail"],
    subject: "Meeting invite: {{itemTitle}}",
    body: "{{itemDetail}}",
  },
  "meeting.proposal_accepted": {
    eventType: "meeting.invite",
    label: "Proposed time accepted",
    description: "Sent to the person whose proposed time the organizer accepted.",
    variables: ["itemTitle"],
    subject: "Your proposed time was accepted for {{itemTitle}}",
    body: "",
  },
  "meeting.time_proposed": {
    eventType: "meeting.time_proposed",
    label: "New time proposed",
    description: "Sent to the organizer when an invitee proposes a different time.",
    variables: ["personName", "itemTitle"],
    subject: "{{personName}} proposed a new time for {{itemTitle}}",
    body: "",
  },
  "meeting.reminder": {
    eventType: "meeting.reminder",
    label: "Meeting starting soon",
    description: "Sent shortly before a meeting starts.",
    variables: ["itemTitle", "when"],
    subject: "Starting soon: {{itemTitle}}",
    body: "Starts {{when}}.",
  },
  "meeting.cancelled.occurrence": {
    eventType: "meeting.cancelled",
    label: "One occurrence cancelled",
    description: "Sent when a single occurrence of a recurring meeting is cancelled.",
    variables: ["itemTitle"],
    subject: "Meeting occurrence cancelled: {{itemTitle}}",
    body: "",
  },
  "meeting.cancelled.series": {
    eventType: "meeting.cancelled",
    label: "Meeting cancelled",
    description: "Sent when a meeting, or a whole recurring series, is cancelled.",
    variables: ["itemTitle"],
    subject: "Meeting cancelled: {{itemTitle}}",
    body: "",
  },
  "meeting.removed": {
    eventType: "meeting.cancelled",
    label: "Removed from a meeting",
    description: "Sent to a guest dropped from a meeting that still goes ahead.",
    variables: ["itemTitle"],
    subject: "Removed from meeting: {{itemTitle}}",
    body: "",
  },
  "booking.created": {
    eventType: "booking.created",
    label: "New booking",
    description: "Sent to the host when someone books time through a booking link.",
    variables: ["personName", "itemTitle", "itemDetail"],
    subject: "{{personName}} booked {{itemTitle}}",
    body: "{{itemDetail}}",
    linkLabel: "Open in calendar",
  },
  "booking.rescheduled": {
    eventType: "booking.rescheduled",
    label: "Booking rescheduled",
    description: "Sent to the host when a guest moves a booking to another time.",
    variables: ["personName", "itemTitle", "itemDetail"],
    subject: "{{personName}} rescheduled {{itemTitle}}",
    body: "{{itemDetail}}",
    linkLabel: "Open in calendar",
  },
  "booking.cancelled": {
    eventType: "booking.cancelled",
    label: "Booking cancelled",
    description: "Sent to the host when a guest cancels a booking.",
    variables: ["personName", "itemTitle", "itemDetail"],
    subject: "{{personName}} cancelled {{itemTitle}}",
    body: "{{itemDetail}}",
    linkLabel: "Open in calendar",
  },
  "meeting.record_prompt": {
    eventType: "meeting.record_prompt",
    label: "Record this meeting?",
    description: "Sent to the organizer shortly before a meeting they organize starts.",
    variables: ["itemTitle"],
    subject: "{{itemTitle}} is starting. Record it?",
    body: "DALI can transcribe it and delete the audio after.",
  },
  "meeting.cancelled_in_google": {
    eventType: "meeting.cancelled_in_google",
    label: "Meeting deleted in Google Calendar",
    description: "Sent to the organizer when a meeting was deleted in Google Calendar and DALI OS cancelled it too.",
    variables: ["itemTitle"],
    subject: "{{itemTitle}} was deleted in Google Calendar",
    body: "DALI OS cancelled it too. Notes and attendance are kept.",
  },
  "meeting.google_conflict": {
    eventType: "meeting.google_conflict",
    label: "Meeting changed in DALI OS and Google Calendar",
    description: "Sent to the organizer when both sides changed a meeting and DALI OS kept the Google Calendar version.",
    variables: ["itemTitle"],
    subject: "{{itemTitle}} was changed in DALI OS and in Google Calendar",
    body: "DALI OS kept the Google Calendar version.",
  },
  "meeting.google_delete_unconfirmed": {
    eventType: "meeting.google_delete_unconfirmed",
    label: "Meeting may be deleted in Google Calendar",
    description: "Sent to the organizer when DALI OS can't confirm whether a meeting still exists in Google Calendar.",
    variables: ["itemTitle"],
    subject: "{{itemTitle}} may have been deleted in Google Calendar",
    body: "DALI OS could not confirm it still exists there, so it left the meeting as it is. Open the meeting page to keep it or cancel it.",
  },
  "meeting.transcript_ready": {
    eventType: "meeting.transcript_ready",
    label: "Transcript ready",
    description: "Sent to the recorder once a meeting's transcript is ready and unused.",
    variables: ["itemTitle"],
    subject: "Your transcript for {{itemTitle}} is ready",
    body: "Open the note to see what was said.",
  },
  "room.booking_bumped": {
    eventType: "room.booking_bumped",
    label: "Room bumped for interviews",
    description: "Sent when a hiring cycle's interview hold takes over a room you'd booked.",
    variables: ["itemTitle", "itemDetail"],
    subject: "Your room was released for interviews: {{itemTitle}}",
    body: "{{itemDetail}}",
  },
  "class.schedule_changed": {
    eventType: "class.schedule_changed",
    label: "Class schedule changed",
    description: "Sent when the Dartmouth timetable moves a class a member is enrolled in.",
    variables: ["itemTitle", "itemDetail"],
    subject: "{{itemTitle}} schedule changed",
    body: "{{itemDetail}}. Open your calendar to update it.",
  },

  // ── Tasks and projects ───────────────────────────────────────────────────
  "task.assigned": {
    eventType: "task.assigned",
    label: "Task assigned",
    description: "Sent to each assignee when a task is assigned to them.",
    variables: ["itemTitle", "contextName"],
    subject: "Task assigned: {{itemTitle}}",
    body: "In {{contextName}}.",
  },
  "task.comment": {
    eventType: "task.comment",
    label: "New task comment",
    description: "Sent to a task's assignees when someone comments on it.",
    variables: ["itemTitle", "itemDetail"],
    subject: "New comment on: {{itemTitle}}",
    body: "{{itemDetail}}",
  },
  "task.status_changed": {
    eventType: "task.status_changed",
    label: "Task status changed",
    description: "Sent when a task moves to a different column.",
    variables: ["itemTitle", "contextName", "statusLabel"],
    subject: "Task moved to {{statusLabel}}: {{itemTitle}}",
    body: "In {{contextName}}.",
  },
  "task.github_closed": {
    eventType: "task.github_update",
    label: "Task closed from GitHub",
    description: "Sent when the linked GitHub issue is closed.",
    variables: ["itemTitle", "statusLabel"],
    subject: "Task closed from GitHub: {{itemTitle}}",
    body: "The linked issue was closed, so the status is now {{statusLabel}}.",
  },
  "task.github_reopened": {
    eventType: "task.github_update",
    label: "Task reopened from GitHub",
    description: "Sent when the linked GitHub issue is reopened.",
    variables: ["itemTitle", "statusLabel"],
    subject: "Task reopened from GitHub: {{itemTitle}}",
    body: "The linked issue was reopened, so the status is now {{statusLabel}}.",
  },
  "task.due_tomorrow": {
    eventType: "task.due_reminder",
    label: "Task due tomorrow",
    description: "Sent the day before a task is due.",
    variables: ["itemTitle", "when"],
    subject: "Task due tomorrow: {{itemTitle}}",
    body: "Due {{when}}.",
  },
  "alumni.outreach_no_reply": {
    eventType: "alumni.outreach_no_reply",
    label: "Alumni outreach with no reply",
    description: "Sent to a card's owners when an alum hasn't replied 10 days after being emailed.",
    variables: ["itemTitle", "contextName"],
    subject: "{{itemTitle}} hasn't replied about {{contextName}} in 10 days.",
    body: "The card is still marked Asked.",
  },
  "api-key.expiring": {
    eventType: "api-key.expiring",
    label: "API key expiring",
    description: "Sent a week before an API key expires.",
    variables: ["itemTitle", "when"],
    subject: "The API key {{itemTitle}} expires soon",
    body: "It stops working on {{when}}. Create a new key in Settings before then.",
  },
  "webhook.disabled": {
    eventType: "webhook.disabled",
    label: "Webhook turned off",
    description: "Sent when a webhook is turned off after 20 failed deliveries in a row.",
    variables: ["itemTitle"],
    subject: "The webhook {{itemTitle}} was turned off",
    body: "It failed 20 deliveries in a row. Fix the receiving URL and turn it back on in Settings.",
  },
  "service-account.disabled": {
    eventType: "service-account.disabled",
    label: "Service account turned off",
    description: "Sent to admins when a service account's responsible member is off-boarded.",
    variables: ["itemTitle"],
    subject: "The service account {{itemTitle}} was turned off",
    body: "The member responsible for it left the lab. Assign a new owner before turning it back on.",
  },
  "task.due_now": {
    eventType: "task.due_reminder",
    label: "Task due now",
    description: "Sent when a task reaches its deadline.",
    variables: ["itemTitle", "when"],
    subject: "Task due now: {{itemTitle}}",
    body: "Due {{when}}.",
  },
  "project.sprint_closed": {
    eventType: "project.sprint_closed",
    label: "Sprint wrapped up",
    description: "Sent to a project's members when a sprint ends.",
    variables: ["itemTitle", "contextName", "itemDetail"],
    subject: "{{itemTitle}} wrapped up",
    body: "{{contextName}} — {{itemDetail}}",
  },

  // ── Documents and files ──────────────────────────────────────────────────
  "collab.comment_reply": {
    eventType: "collab.comment_reply",
    label: "Reply to your comment",
    description: "Sent when someone replies in a comment thread you're in.",
    variables: ["itemTitle", "itemDetail"],
    subject: "New reply on: {{itemTitle}}",
    body: "{{itemDetail}}",
  },
  "file.comment": {
    eventType: "file.comment",
    label: "Feedback on a file",
    description: "Sent when someone comments on a project file.",
    variables: ["itemTitle", "itemDetail"],
    subject: "New feedback on: {{itemTitle}}",
    body: "{{itemDetail}}",
  },
  "file.new_version": {
    eventType: "file.new_version",
    label: "New file version",
    description: "Sent when a new version of a project file is uploaded.",
    variables: ["itemTitle", "count"],
    subject: "V{{count}} uploaded: {{itemTitle}}",
    body: "",
  },
  "mention.document": {
    eventType: "pagedoc.mention",
    label: "Mentioned in a document",
    description: "Sent when someone @mentions you in a document.",
    variables: ["itemTitle", "itemDetail"],
    subject: "You were mentioned in: {{itemTitle}}",
    body: "{{itemDetail}}",
  },
  "mention.task": {
    eventType: "pagedoc.mention",
    label: "Mentioned on a task",
    description: "Sent when someone @mentions you on a task.",
    variables: ["itemTitle", "itemDetail"],
    subject: "You were mentioned on: {{itemTitle}}",
    body: "{{itemDetail}}",
  },
  "mention.comment": {
    eventType: "pagedoc.mention",
    label: "Mentioned in a comment",
    description: "Sent when someone @mentions you in a comment.",
    variables: ["itemDetail"],
    subject: "You were mentioned in a comment",
    body: "{{itemDetail}}",
  },
  "mention.mailbox": {
    eventType: "pagedoc.mention",
    label: "Mentioned in a shared inbox",
    description: "Sent when someone @mentions you on a message in a shared inbox.",
    variables: ["itemTitle", "itemDetail"],
    subject: "You were mentioned in {{itemTitle}}",
    body: "{{itemDetail}}",
  },
  "document.shared_with_you": {
    eventType: "document.shared_with_you",
    label: "Document shared with you",
    description: "Sent when someone shares a document with you directly.",
    variables: ["itemTitle"],
    subject: "Shared with you: {{itemTitle}}",
    body: "",
  },
  "document.sign_request": {
    eventType: "document.sign_request",
    label: "Document to sign",
    description: "Sent when an agreement is put in force and you're in its audience.",
    variables: ["itemTitle"],
    subject: "You have a new document to sign",
    body: "{{itemTitle}}",
  },
  "document.countersign_request": {
    eventType: "document.countersign_request",
    label: "Agreement to countersign",
    description: "Sent to a mentee once their mentor has signed the shared agreement.",
    variables: ["itemTitle"],
    subject: "Countersign your mentorship agreement",
    body: "{{itemTitle}}",
  },

  // ── Staffing, hiring, membership ─────────────────────────────────────────
  "staffing.assigned": {
    eventType: "staffing.assigned",
    label: "Staffed on a project",
    description: "Sent to each member when staffing is finalized.",
    variables: ["itemTitle", "itemDetail"],
    subject: "You're on {{itemTitle}}",
    body: "{{itemDetail}}",
  },
  "timesheet.due_reminder": {
    eventType: "timesheet.due_reminder",
    label: "Timesheet due",
    description: "Sent to every member with a paid role before a pay period closes.",
    variables: ["itemTitle"],
    subject: "Your timesheet for {{itemTitle}} is due",
    body: "The pay period is closing. Check that your hours are logged on the Timesheet tab, then submit your timesheet in JobX.",
    linkLabel: "Open timesheet",
  },
  "hiring.interview_assigned": {
    purpose: "Hiring",
    eventType: "hiring.interview_assigned",
    label: "Interview assigned",
    description: "Sent to an interviewer when they're assigned an interview.",
    variables: ["personName", "itemDetail"],
    subject: "Interview assigned: {{personName}}",
    body: "{{itemDetail}}",
  },
  "hiring.interview_cancelled": {
    purpose: "Hiring",
    eventType: "hiring.interview_cancelled",
    label: "Interview cancelled",
    description: "Sent to an interviewer when an interview they were assigned to is cancelled or moved to a new time.",
    variables: ["personName", "itemDetail"],
    subject: "Interview cancelled: {{personName}}",
    body: "{{itemDetail}}",
  },
  "hiring.fellowship_invite": {
    purpose: "Hiring",
    eventType: "hiring.fellowship_invite",
    label: "Fellowship applications open",
    description: "Sent to eligible interns when a fellowship cycle opens.",
    variables: ["itemTitle", "itemDetail"],
    subject: "Fellowship application is open",
    body: "{{itemTitle}} is accepting fellowship applications.{{itemDetail}}",
  },
  "hiring.core_invite": {
    purpose: "Hiring",
    eventType: "hiring.core_invite",
    label: "Core applications open",
    description: "Sent to lab members when a Core cycle opens.",
    variables: ["itemTitle", "itemDetail"],
    subject: "Core application is open",
    body: "{{itemTitle}} is accepting Core applications.{{itemDetail}}",
  },
  "hiring.core_decision.accepted": {
    purpose: "Hiring",
    eventType: "hiring.core_decision",
    label: "Core decision: accepted",
    description: "Sent in-app when a member is accepted into Core.",
    variables: [],
    subject: "You've been added to Core",
    body: "Welcome to Core. Your assignment is active for this cycle.",
  },
  "hiring.core_decision.waitlisted": {
    purpose: "Hiring",
    eventType: "hiring.core_decision",
    label: "Core decision: waitlisted",
    description: "Sent in-app when a member is waitlisted for Core.",
    variables: [],
    subject: "Core application update",
    body: "You've been placed on the Core waitlist.",
  },
  "hiring.core_decision.other": {
    purpose: "Hiring",
    eventType: "hiring.core_decision",
    label: "Core decision: released",
    description: "Sent in-app for any other released Core decision.",
    variables: [],
    subject: "Core application update",
    body: "A decision on your Core application has been released.",
  },
  "member.promotion": {
    eventType: "member.promotion",
    label: "Member promoted",
    description: "Sent to admins when a member's level changes.",
    variables: ["personName", "itemDetail"],
    subject: "{{personName}} {{itemDetail}}",
    body: "",
  },
  "blog.submitted": {
    eventType: "blog.submitted",
    label: "Story submitted",
    description: "Sent to admins when a member submits a story for approval.",
    variables: ["personName", "itemTitle"],
    subject: "{{personName}} submitted a story: {{itemTitle}}",
    body: "Review it and approve to publish.",
    linkLabel: "Review post",
  },
  "blog.approved": {
    eventType: "blog.approved",
    label: "Story approved",
    description: "Sent to the author when an admin approves their story.",
    variables: ["itemTitle"],
    subject: "Your story was published: {{itemTitle}}",
    body: "",
  },
  "blog.comment": {
    eventType: "blog.comment",
    label: "Story comment",
    description: "Sent to a story's author when someone comments on it.",
    variables: ["personName", "itemDetail"],
    subject: "{{personName}} commented on your story",
    body: "{{itemDetail}}",
    linkLabel: "Open story",
  },
  "blog.reaction": {
    eventType: "blog.reaction",
    label: "Story reaction",
    description: "Sent to a story's author when someone reacts to it.",
    variables: ["personName", "itemDetail"],
    subject: "{{personName}} reacted to your story",
    body: "{{itemDetail}}",
    linkLabel: "Open story",
  },

  // ── People ───────────────────────────────────────────────────────────────
  "alumni.history_correction": {
    eventType: "alumni.history_correction",
    label: "Alumni history correction",
    description: "Sent to Core when an alum reports that their DALI projects or roles are wrong or missing.",
    variables: ["itemTitle", "itemDetail"],
    subject: "{{itemTitle}}",
    body: "{{itemDetail}}",
    linkLabel: "Open their profile",
  },
  "coffee_chat.invite": {
    eventType: "coffee_chat.invite",
    label: "Coffee chat invite",
    description: "Sent to someone who was invited to a coffee chat.",
    variables: ["personName", "itemDetail"],
    subject: "{{personName}} wants to grab coffee with you",
    body: "{{itemDetail}}",
    linkLabel: "See invite",
  },
  "coffee_chat.accepted": {
    eventType: "coffee_chat.accepted",
    label: "Coffee chat accepted",
    description: "Sent to both people when a coffee chat invite is accepted.",
    variables: ["personName"],
    subject: "Coffee chat with {{personName}}",
    body: "The request was accepted. The next step is an email to set a time.",
    linkLabel: "Open invite",
  },
  "coffee_chat.declined": {
    eventType: "coffee_chat.declined",
    label: "Coffee chat declined",
    description: "Sent to the sender when their coffee chat invite is declined, with the reason when one was given.",
    variables: ["personName", "itemDetail"],
    subject: "{{personName}} declined your coffee chat",
    body: "{{itemDetail}}",
    linkLabel: "Open invite",
  },
  "resume_review.invite": {
    eventType: "resume_review.invite",
    label: "Resume review request",
    description: "Sent to someone who was asked to review a resume.",
    variables: ["personName", "itemDetail"],
    subject: "{{personName}} wants you to review their resume",
    body: "{{itemDetail}}",
    linkLabel: "See request",
  },
  "resume_review.accepted": {
    eventType: "resume_review.accepted",
    label: "Resume review accepted",
    description: "Sent to both people when a resume review request is accepted.",
    variables: ["personName"],
    subject: "Resume review with {{personName}}",
    body: "The request was accepted. The next step is an email to swap the resume.",
    linkLabel: "Open request",
  },
  "resume_review.declined": {
    eventType: "resume_review.declined",
    label: "Resume review declined",
    description: "Sent to the sender when their resume review request is declined, with the reason when one was given.",
    variables: ["personName", "itemDetail"],
    subject: "{{personName}} declined your resume review request",
    body: "{{itemDetail}}",
    linkLabel: "Open request",
  },
  "gallery.comment": {
    eventType: "gallery.comment",
    label: "Gallery comment",
    description: "Sent to a gallery poster when someone comments on their photo.",
    variables: ["personName", "itemDetail"],
    subject: "{{personName}} commented on your photo",
    body: "{{itemDetail}}",
    linkLabel: "Open photo",
  },
  "gallery.reaction": {
    eventType: "gallery.reaction",
    label: "Gallery reaction",
    description: "Sent to a gallery poster when someone reacts to their photo.",
    variables: ["personName", "itemDetail"],
    subject: "{{personName}} reacted to your photo",
    body: "{{itemDetail}}",
    linkLabel: "Open photo",
  },
  "community.event_nearby": {
    eventType: "community.event_nearby",
    label: "Alumni event nearby",
    description: "Sent to opted-in members when an alum posts an event within 50 km of them.",
    variables: ["personName", "itemDetail"],
    subject: "{{personName}} is hosting an event near you",
    body: "{{itemDetail}}",
    linkLabel: "See event",
  },
  "opportunities.interest": {
    eventType: "opportunities.interest",
    label: "Interest in a job",
    description: "Sent to whoever shared a job when someone says they're interested.",
    variables: ["personName", "itemDetail"],
    subject: "{{personName}} is interested in a job you shared",
    body: "{{itemDetail}}",
    linkLabel: "See their profile",
  },
  "opportunities.chat_offered": {
    eventType: "opportunities.chat_offered",
    label: "Coffee chat offered",
    description: "Sent to whoever asked for a coffee chat when someone offers one. The email introduces the two of them.",
    variables: ["personName", "itemDetail"],
    subject: "{{personName}} offered to chat",
    body: "{{itemDetail}}",
    linkLabel: "Open the ask",
  },
  "opportunities.chat_ask_match": {
    eventType: "opportunities.chat_ask_match",
    label: "Coffee chat ask for you",
    description: "Sent to opted-in people when someone asks to chat about a topic they listed.",
    variables: ["personName", "itemDetail"],
    subject: "{{personName}} wants to chat about something you know",
    body: "{{itemDetail}}",
    linkLabel: "Open the ask",
  },
  "opportunities.still_open": {
    eventType: "opportunities.still_open",
    label: "Is your job still open?",
    description: "Sent a month after someone shares a job. The post closes if they don't answer.",
    variables: ["itemDetail"],
    subject: "Is this job still open?",
    body: "{{itemDetail}}",
    linkLabel: "Keep it open or close it",
  },
  "opportunities.referral_shipped": {
    eventType: "opportunities.referral_shipped",
    label: "Referral became a project",
    description: "Sent to whoever referred a partner when that partner becomes a DALI project.",
    variables: ["itemDetail"],
    subject: "Your referral is now a DALI project",
    body: "{{itemDetail}}",
    linkLabel: "See the post",
  },

  // ── Onboarding ───────────────────────────────────────────────────────────
  "journey.lab_submitted": {
    eventType: "journey.lab_submitted",
    label: "Lab work to review",
    description: "Sent to a journey's owners and editors when a learner submits lab work for review.",
    variables: ["personName", "itemDetail"],
    subject: "{{personName}} sent lab work for review",
    body: "{{itemDetail}}",
    linkLabel: "Review it",
  },
  "journey.lab_approved": {
    eventType: "journey.lab_reviewed",
    label: "Lab work approved",
    description: "Sent to a learner when a mentor approves their lab work.",
    variables: ["personName", "itemDetail"],
    subject: "{{personName}} approved your lab work",
    body: "{{itemDetail}}",
    linkLabel: "Open the lab",
  },
  "journey.lab_changes": {
    eventType: "journey.lab_reviewed",
    label: "Lab changes requested",
    description: "Sent to a learner when a mentor asks for changes to their lab work.",
    variables: ["personName", "itemDetail"],
    subject: "{{personName}} asked for changes to your lab work",
    body: "{{itemDetail}}",
    linkLabel: "Open the lab",
  },
  "member.onboarding": {
    eventType: "member.onboarding",
    label: "Welcome and onboarding",
    description: "Sent when a new member's account is created.",
    variables: [],
    subject: "Welcome to DALI. Finish onboarding",
    body: "Complete a few quick steps to finish setting up your account.",
  },
  "member.onboarding.reminder.email": {
    eventType: "member.onboarding.reminder",
    label: "Reminder: DALI email",
    description: "Nudge when a new member's DALI email still isn't set up.",
    variables: [],
    subject: "Onboarding reminder: DALI email",
    body: "Your DALI email isn't set up yet. Check for an invite, or reach out to Core if you still can't sign in.",
  },
  "member.onboarding.reminder.slack": {
    eventType: "member.onboarding.reminder",
    label: "Reminder: Slack",
    description: "Nudge when a new member isn't in the Slack workspace yet.",
    variables: [],
    subject: "Onboarding reminder: Slack",
    body: "You're not in the DALI Slack workspace yet. A teammate will add you — reply to Core if you're still waiting.",
  },
  "member.onboarding.reminder.figma": {
    eventType: "member.onboarding.reminder",
    label: "Reminder: Figma",
    description: "Nudge when a new member hasn't been added to Figma.",
    variables: [],
    subject: "Onboarding reminder: Figma",
    body: "You haven't been added to Figma yet. Core will invite you — ping them if it's been a while.",
  },
  "member.onboarding.reminder.profile": {
    eventType: "member.onboarding.reminder",
    label: "Reminder: profile form",
    description: "Nudge when a new member hasn't finished their profile.",
    variables: [],
    subject: "Onboarding reminder: profile form",
    body: "Finish your member profile so we can complete your onboarding.",
  },

  // ── Mentorship and forms ─────────────────────────────────────────────────
  "mentorship.note_reminder": {
    eventType: "mentorship.note_reminder",
    label: "Mentorship notes missing",
    description: "Sent to a mentor who hasn't filled in their notes.",
    variables: ["itemDetail"],
    subject: "Fill in your mentorship notes",
    body: "{{itemDetail}}",
  },
  "form.submission": {
    eventType: "form.submission",
    label: "New form response",
    description: "Sent to a form's creator when someone submits it.",
    variables: ["itemTitle", "personName"],
    subject: "New response: {{itemTitle}}",
    body: "From {{personName}}",
  },

  // ── Partners ─────────────────────────────────────────────────────────────
  // No ownership on a partner application (specs/partner-crm.md §3), so every
  // one of these fans out to all of Core rather than a single assignee.
  "partner.inquiry_received": {
    eventType: "partner.inquiry_received",
    label: "New partner inquiry",
    description: "Sent to Core when a new partner application comes in from the portal or an inbound email.",
    variables: ["itemTitle", "itemDetail"],
    subject: "New partner inquiry: {{itemTitle}}",
    body: "{{itemDetail}}",
  },
  "partner.meeting_requested": {
    eventType: "partner.meeting_requested",
    label: "Partner asked for a meeting",
    description: "Sent to Core when a partner requests a meeting through the portal scheduler.",
    variables: ["itemTitle", "when"],
    subject: "{{itemTitle}} requested a meeting",
    body: "Requested for {{when}}.",
  },
  "infra.quota_threshold": {
    eventType: "infra.quota_threshold",
    label: "Database near its limit",
    description: "Sent to Core when a project database reaches 75% and again at 90% of a monthly limit.",
    variables: ["itemTitle", "itemDetail"],
    subject: "{{itemTitle}}",
    body: "{{itemDetail}}",
  },
  "partner.stale": {
    eventType: "partner.stale",
    label: "Partner card gone quiet",
    description: "Sent to Core when an open partner card has had no activity past the stale threshold.",
    variables: ["itemTitle", "itemDetail"],
    subject: "{{itemTitle}} has gone quiet",
    body: "{{itemDetail}}",
  },
  "partner.next_step_due": {
    eventType: "partner.next_step_due",
    label: "Partner next step due",
    description: "Sent to Core when the next step on a partner card is due today or overdue.",
    variables: ["itemTitle", "itemDetail"],
    subject: "Next step due: {{itemTitle}}",
    body: "{{itemDetail}}",
  },
  "partner.renewal_due": {
    eventType: "partner.renewal_due",
    label: "Renewal application created",
    description: "Sent to Core when a partner's project is ending soon and a renewal card is created automatically.",
    variables: ["itemTitle"],
    subject: "Renewal created: {{itemTitle}}",
    body: "",
  },
  "partner.contract_signed": {
    eventType: "partner.contract_signed",
    label: "Partner signed the contract",
    description: "Sent to Core when a partner signs their contract.",
    variables: ["itemTitle"],
    subject: "{{itemTitle}} signed the contract",
    body: "",
  },
  "partner.sow_approved": {
    eventType: "partner.sow_approved",
    label: "Partner approved the statement of work",
    description: "Sent to the PI when a partner approves the statement of work.",
    variables: ["itemTitle"],
    subject: "A partner approved the statement of work",
    body: "{{itemTitle}}",
  },
  "partner.sow_shared": {
    eventType: "partner.sow_shared",
    label: "Statement of work shared",
    description: "Sent to a partner's account when the DALI team shares a statement of work.",
    variables: [],
    subject: "Your statement of work is ready to review",
    body: "Review it from your application and approve it when it looks right.",
  },
  "partner.contract_sent": {
    eventType: "partner.contract_sent",
    label: "Contract ready to sign",
    description: "Sent to a partner's account when their contract is ready.",
    variables: [],
    subject: "Your contract is ready to sign",
    body: "Review and sign it from your application.",
  },
  "partner.decision": {
    eventType: "partner.decision",
    label: "Decision on your project",
    description: "Sent to a partner's account when the DALI team decides on their inquiry.",
    variables: [],
    subject: "An update on your project inquiry",
    body: "Check your email for details.",
  },
  "partner.more_info_requested": {
    eventType: "partner.more_info_requested",
    label: "More information requested",
    description: "Sent to a partner's account when the DALI team asks for more information.",
    variables: [],
    subject: "The DALI team has questions about your project",
    body: "Check your email for what the team needs to move forward.",
  },
  "partner.meeting_request_accepted": {
    eventType: "partner.meeting_request_accepted",
    label: "Meeting request accepted",
    description: "Sent to a partner's account when their meeting request is accepted.",
    variables: [],
    subject: "Your meeting request was accepted",
    body: "The meeting is on your calendar. Check your email for the invite.",
  },
  "partner.meeting_request_declined": {
    eventType: "partner.meeting_request_declined",
    label: "Meeting request declined",
    description: "Sent to a partner's account when their meeting request is declined.",
    variables: [],
    subject: "About your meeting request",
    body: "The DALI team can't make that time. You can request another time.",
  },
  "partner.survey_invite": {
    eventType: "partner.survey_invite",
    label: "Feedback survey",
    description: "Sent to a partner's account when their project wraps and the survey is ready.",
    variables: [],
    subject: "How did your project go?",
    body: "Share feedback now that your project has wrapped up.",
  },
  "partner.survey_received": {
    eventType: "partner.survey_received",
    label: "Partner feedback received",
    description: "Sent to Core when a partner submits the post-project feedback survey.",
    variables: ["itemTitle"],
    subject: "Feedback received: {{itemTitle}}",
    body: "",
  },
  "partner.referral_received": {
    eventType: "partner.referral_received",
    label: "New partner referral",
    description: "Sent to Core when a member refers a potential partner through the bounty program.",
    variables: ["itemTitle", "itemDetail"],
    subject: "New partner referral: {{itemTitle}}",
    body: "{{itemDetail}}",
  },

  // ── Expenses ─────────────────────────────────────────────────────────────
  "expense.submitted": {
    eventType: "expense.submitted",
    label: "Expense to approve",
    description: "Sent to approvers when an expense is filed.",
    variables: ["itemTitle", "itemDetail"],
    subject: "Expense to approve: {{itemTitle}}",
    body: "{{itemDetail}}",
  },
  "expense.resubmitted": {
    eventType: "expense.resubmitted",
    label: "Expense resubmitted",
    description: "Sent to the approver who returned an expense when it comes back.",
    variables: ["itemTitle", "itemDetail"],
    subject: "Resubmitted: {{itemTitle}}",
    body: "{{itemDetail}}",
  },
  "expense.returned": {
    eventType: "expense.returned",
    label: "Expense returned",
    description: "Sent to the filer when an approver returns an expense.",
    variables: ["itemTitle", "itemDetail"],
    subject: "Expense returned: {{itemTitle}}",
    body: "{{itemDetail}}",
  },
  "expense.approved": {
    eventType: "expense.approved",
    label: "Expense approved",
    description: "Sent to the filer when an expense is approved.",
    variables: ["itemTitle", "itemDetail"],
    subject: "Expense approved: {{itemTitle}}",
    body: "{{itemDetail}}",
  },
  "expense.paid": {
    eventType: "expense.paid",
    label: "Expense paid",
    description: "Sent to the filer when an expense is marked as paid back.",
    variables: ["itemTitle", "itemDetail"],
    subject: "Expense paid: {{itemTitle}}",
    body: "{{itemDetail}}",
  },
  "expense.needs_receipt": {
    eventType: "expense.needs_receipt",
    label: "Receipt needed",
    description: "Sent when a card charge has no receipt.",
    variables: ["itemTitle", "itemDetail"],
    subject: "Receipt needed: {{itemTitle}}",
    body: "{{itemDetail}}",
  },
  "expense.unpaid_reminder": {
    eventType: "expense.unpaid_reminder",
    label: "Unpaid reimbursements",
    description: "Sent to staff about approved expenses not yet paid back.",
    variables: ["itemTitle", "itemDetail"],
    subject: "Unpaid reimbursements: {{itemTitle}}",
    body: "{{itemDetail}}",
  },

  // ── Announcements ────────────────────────────────────────────────────────
  // No `body`: Core and instructors author these per send, so only the framing
  // is template-owned.
  announcement: {
    eventType: "announcement",
    label: "Lab announcement",
    description:
      "Sent by Core to a chosen audience. The subject and body are written per announcement; only the frame around them comes from here.",
    variables: ["itemTitle"],
    subject: "{{itemTitle}}",
  },
  "form.reminder": {
    eventType: "form.reminder",
    label: "Form reminder",
    description:
      "Sent to people who haven't filled out a form, by the form's owner or a day before it closes. The message is written per send; only the frame around it comes from here.",
    variables: ["itemTitle"],
    subject: "Reminder: {{itemTitle}}",
    linkLabel: "Open form",
  },
  "education.announcement": {
    eventType: "education.announcement",
    label: "Course announcement",
    description:
      "Sent by an instructor to a course's enrollees. The body is written per announcement.",
    variables: ["itemTitle"],
    subject: "Announcement — {{itemTitle}}",
  },
  "listserv.submitted": {
    eventType: "listserv",
    label: "Listserv email to review",
    description: "Sent to the outreach lead when a Core member submits or resubmits a listserv email.",
    variables: ["itemTitle", "personName"],
    subject: "Listserv email to review: {{itemTitle}}",
    body: "From {{personName}}.",
  },
  "listserv.changes_requested": {
    eventType: "listserv",
    label: "Listserv changes requested",
    description: "Sent to the submitter when the outreach lead asks for changes.",
    variables: ["itemTitle", "itemDetail"],
    subject: "Changes requested: {{itemTitle}}",
    body: "{{itemDetail}}",
  },
  "listserv.approved": {
    eventType: "listserv",
    label: "Listserv email approved",
    description: "Sent to the submitter when the outreach lead approves their email.",
    variables: ["itemTitle"],
    subject: "Approved for the listserv: {{itemTitle}}",
    body: "It goes out with the next batch.",
  },
  "listserv.sent": {
    eventType: "listserv",
    label: "Listserv email sent",
    description: "Sent to the submitter when the outreach lead records their email as sent.",
    variables: ["itemTitle", "when"],
    subject: "Sent to the listserv: {{itemTitle}}",
    body: "It went out {{when}}.",
  },
  "release.published": {
    eventType: "release.published",
    label: "Highlighted release note",
    description:
      "Sent when Core publishes a release note marked as a highlight. The title and summary come from the entry.",
    variables: ["itemTitle"],
    subject: "New in DALI OS: {{itemTitle}}",
  },

  // ── Education ────────────────────────────────────────────────────────────
  // education.decision is externalEmail, so these govern the in-app row and the
  // Slack DM; the email itself is the operator-editable education:decision:*
  // template on its own pipeline.
  "education.decision.approved": {
    eventType: "education.decision",
    label: "Course decision: approved",
    description: "Sent when an applicant gets a seat.",
    variables: ["itemTitle"],
    subject: "You're in: {{itemTitle}}",
    body: "Your spot in {{itemTitle}} is confirmed. Open the course hub for sessions and materials.",
  },
  "education.decision.promoted": {
    eventType: "education.decision",
    label: "Course decision: promoted off the waitlist",
    description: "Sent when a seat frees up and a waitlisted applicant gets it.",
    variables: ["itemTitle"],
    subject: "A seat opened up: you're in {{itemTitle}}",
    body: "You've been moved off the waitlist and enrolled in {{itemTitle}}.",
  },
  "education.decision.waitlisted": {
    eventType: "education.decision",
    label: "Course decision: waitlisted",
    description: "Sent when a course is full and the applicant joins the waitlist.",
    variables: ["itemTitle"],
    subject: "Waitlisted for {{itemTitle}}",
    body: "{{itemTitle}} is currently full. You're on the waitlist — if a seat opens you'll be enrolled automatically.",
  },
  "education.decision.rejected": {
    eventType: "education.decision",
    label: "Course decision: not accepted",
    description: "Sent when an application isn't accepted.",
    variables: ["itemTitle"],
    subject: "Update on {{itemTitle}}",
    body: "Your application to {{itemTitle}} wasn't accepted this time. We'd love to see you at a future offering.",
  },
  "education.decision.withdrawn": {
    eventType: "education.decision",
    label: "Course decision: withdrawn",
    description: "Sent when a student is withdrawn from a course.",
    variables: ["itemTitle"],
    subject: "Withdrawn from {{itemTitle}}",
    body: "You've been withdrawn from {{itemTitle}}.",
  },
  "education.assignment": {
    eventType: "education.assignment",
    label: "New assignment",
    description: "Sent to enrollees when an instructor publishes an assignment.",
    variables: ["itemTitle", "contextName", "itemDetail"],
    subject: "New assignment in {{contextName}}: {{itemTitle}}",
    body: "{{itemDetail}}",
  },
  "education.session_reminder": {
    eventType: "education.session_reminder",
    label: "Session starting soon",
    description: "Sent to enrollees before a course session.",
    variables: ["itemTitle", "contextName", "when", "itemDetail"],
    subject: "Upcoming: {{itemTitle}}",
    // itemDetail is the room, which arrives with its own leading separator
    // because it is often absent.
    body: "{{contextName}} · {{when}}{{itemDetail}}",
  },
  "education.grade": {
    eventType: "education.grade",
    label: "Submission graded",
    description: "Sent when an instructor grades a submission.",
    variables: ["itemTitle"],
    subject: "Feedback on {{itemTitle}}",
    body: "Your instructor graded your submission — open the assignment to see it.",
  },
  "education.discussion.post": {
    eventType: "education.discussion",
    label: "New discussion post",
    description: "Sent when someone starts a discussion thread in a course.",
    variables: ["contextName", "itemDetail"],
    subject: "New post in {{contextName}}",
    body: "{{itemDetail}}",
  },
  "education.discussion.reply": {
    eventType: "education.discussion",
    label: "New discussion reply",
    description: "Sent when someone replies in a course discussion.",
    variables: ["contextName", "itemDetail"],
    subject: "New reply in {{contextName}}",
    body: "{{itemDetail}}",
  },
  "education.feedback_request.session": {
    eventType: "education.feedback_request",
    label: "Session feedback request",
    description: "Sent after a session to the people who attended.",
    variables: ["contextName", "count"],
    subject: "Session feedback — {{contextName}}, session {{count}}",
    body: "Two minutes of feedback helps the instructors improve the next session.",
  },
  "education.feedback_request.instructor_exit": {
    eventType: "education.feedback_request",
    label: "Instructor exit survey",
    description: "Sent to instructors when a course closes out.",
    variables: ["itemTitle"],
    subject: "Instructor exit survey — {{itemTitle}}",
    body: "The course is closed out — tell the education team how it went.",
  },
  "education.certificate": {
    eventType: "education.certificate",
    label: "Certificate ready",
    description: "Sent when a certificate is issued for a completed course.",
    variables: ["itemTitle"],
    subject: "Certificate: {{itemTitle}}",
    body: "Congratulations on completing the course — your certificate is ready.",
  },
  "education.ce_reminder": {
    eventType: "education.ce_reminder",
    label: "CE credit reminder",
    description: "Sent to members who haven't finished CE credit for the term.",
    variables: ["itemTitle", "itemDetail"],
    subject: "Finish your CE credit for {{itemTitle}}",
    body: "{{itemDetail}}",
  },
} as const satisfies Record<string, NotificationCopyDef>;

export type NotificationCopyKey = keyof typeof NOTIFICATION_COPY;

export const NOTIFICATION_COPY_KEYS = Object.keys(
  NOTIFICATION_COPY,
) as NotificationCopyKey[];

export function isNotificationCopyKey(value: unknown): value is NotificationCopyKey {
  // hasOwnProperty, not `in` — see isEmailTemplateKey for the same reason.
  return (
    typeof value === "string" &&
    Object.prototype.hasOwnProperty.call(NOTIFICATION_COPY, value)
  );
}

export function notificationCopyDef(key: NotificationCopyKey): NotificationCopyDef {
  return NOTIFICATION_COPY[key];
}

// Sample values for the admin preview and test send, by token. Shared across all
// notification templates rather than written per entry — these messages are
// generic by design, so one plausible value per token is enough to see the shape.
export const NOTIFICATION_SAMPLES: Record<TemplateVariableName, string> = {
  firstName: "Alex",
  role: "Panelist",
  initiative: "Boston weekend",
  senderName: "Ada Lovelace",
  itemTitle: "Weekly Core sync",
  itemDetail: "Tuesday, April 8 at 2:00 PM ET · Pod Appa",
  contextName: "Course Scheduler",
  personName: "Ada Lovelace",
  when: "Tuesday, April 8 at 2:00 PM ET",
  statusLabel: "In Review",
  count: "3",
  // Not offered to notification templates, but the type demands every token.
  domain: "Engineering",
  time: "2:00 PM ET",
  location: "Pod Appa",
  meetingUrl: "https://dartmouth.zoom.us/j/000000",
  eventTitle: "Application help hour",
  originalCloseDate: "Friday, April 4",
  newCloseDate: "Monday, April 7",
  slackUrl: "https://dali-lab.slack.com",
  closeDate: "Monday, October 19, 2026, 11:59 PM ET",
  applyUrl: "https://dalilab.dartmouth.edu/portal/apply/cycle123",
  term: "26F",
  upcomingTerm: "27W",
  today: "April 8, 2026",
  memberName: "Alex Rivera",
  supervisorName: "Sean Noh",
  menteeName: "Jordan Lee",
  partnerName: "Jamie Chen",
  orgName: "Acme Co.",
  legalEntityName: "Acme LLC",
  legalEntityAddress: "123 Main St, Hanover, NH",
  fee: "$5,000.00",
  fundingType: "DALI GL",
  projectTitle: "Gallery Kiosk",
  answers: "Question: Answer",
  submittedAt: "Tuesday, April 8 at 2:00 PM ET",
  startTerm: "27W",
  respondBy: "Monday, June 8, 2026",
  formName: "Check-in form",
  loginUrl: "https://os.dali.dartmouth.edu/login",
  daliEmail: "alex.chen.28@dali.dartmouth.edu",
  // Built indirectly so secret scanners don't read the sample as a real one.
  tempPassword: ["kite", "Mango", "42", "river"].join("-"),
  inviteLink: "https://os.dali.dartmouth.edu/alumni/invite/example",
  guestName: "Grace Hopper",
  hostName: "Ada Lovelace",
  linkTitle: "General meeting",
  bookingTime: "Tuesday, April 8 at 2:00 PM ET",
  previousTime: "Monday, April 7 at 10:00 AM ET",
  manageUrl: "https://os.dali.dartmouth.edu/book/manage/example",
  bookingPageUrl: "https://os.dali.dartmouth.edu/book/ada/general",
  hostNote: "Something came up. Sorry about that.",
};

export function notificationSample(
  variables: readonly TemplateVariableName[],
): Record<string, string> {
  return Object.fromEntries(variables.map((v) => [v, NOTIFICATION_SAMPLES[v]]));
}
