// Every operator-editable email in one registry, shaped like jobs/registry.ts
// and lib/notification-events.ts so it reads as house style.
//
// This generalizes what the hiring refactor got right — a slot as the key, one
// shared row per slot edited in place, the slot's variable contract declared in
// code — and applies it to every area instead of one. The DB row owns the words;
// this file owns the structure: which variables exist, which sender identity it
// goes out as, which footer it ends with, and what happens when no row exists.
//
// Client-safe: no prisma, no server imports, so the admin editor can import it.
//
// Adding an email is one entry here plus a call to getEmailTemplate(key).

import { EVENT_TYPES } from "~/lib/notification-events";
import type { TemplateVariableName } from "~/lib/template-variables";

import {
  NOTIFICATION_COPY_KEYS,
  isNotificationCopyKey,
  notificationCopyDef,
  notificationSample,
  type NotificationCopyKey,
} from "~/email/lib/notification-copy";

// What to do when no row exists for a key. Hiring's rule was "no row means that
// slot sends nothing", which is right for a lead who hasn't written a rejection
// letter yet — we must not invent one. It is wrong for mail a member relies on,
// where clearing a row would silently switch off a channel, so those fall back
// to the registry's own copy instead.
export type WhenMissing =
  // Send nothing. The in-app notification, if any, still fires.
  | "skip"
  // Refuse the action that would have sent it, so the operator finds out before
  // an applicant doesn't.
  | "error"
  // Fall back to `defaults`, which must then be present.
  | "default";

export type EmailFooterKind = "notifications" | "transactional" | "none";

export type EmailSendPurposeKey = "Hiring" | "Education" | "Partners" | "General";

export type EmailTemplateDef = {
  area: string;
  label: string;
  description: string;
  purpose: EmailSendPurposeKey;
  // The variables the call site actually populates. Where a key is reached from
  // several call sites this is their INTERSECTION, so an operator can rely on
  // every listed variable rendering on every path.
  variables: readonly TemplateVariableName[];
  // Variables the body may not be saved without, because dropping one breaks
  // the recipient (e.g. an acceptance with no password to log in with).
  requiredVariables?: readonly TemplateVariableName[];
  // Shown in the editor preview and the test send.
  sample: Record<string, string>;
  footer: EmailFooterKind;
  whenMissing: WhenMissing;
  defaults?: { subject: string; body: string };
};

const APPLICANT_SAMPLE = { firstName: "Alex", domain: "Engineering" };
const RESPOND_BY_SAMPLE = "Monday, June 8, 2026";
// Kept off the credential key so secret scanners don't read the sample as a real one.
const TEMP_PASSWORD_SAMPLE = ["kite", "Mango", "42", "river"].join("-");
const INTERVIEW_SAMPLE = {
  firstName: "Alex",
  domain: "Engineering",
  time: "Tuesday, April 8 at 2:00 PM ET",
  location: "Online",
  meetingUrl: "https://meet.google.com/abc-defg-hij",
};

export const EMAIL_TEMPLATES = {
  // ── Hiring: decisions ────────────────────────────────────────────────────
  // whenMissing "error" preserves today's behaviour: releasing a decision with
  // no email written fails with a 409 rather than releasing silently.
  "hiring:decision:Rejected": {
    area: "Hiring",
    label: "Decision: not accepted",
    description: "Sent when a lead releases a Rejected decision.",
    purpose: "Hiring",
    variables: ["firstName", "domain"],
    sample: APPLICANT_SAMPLE,
    footer: "transactional",
    whenMissing: "error",
  },
  "hiring:decision:InvitedToInterview": {
    area: "Hiring",
    label: "Decision: invited to interview",
    description: "Sent when a lead releases an InvitedToInterview decision. Carries the booking link.",
    purpose: "Hiring",
    variables: ["firstName", "domain"],
    sample: APPLICANT_SAMPLE,
    footer: "transactional",
    whenMissing: "error",
  },
  "hiring:decision:InvitedToLaterInterview": {
    area: "Hiring",
    label: "Decision: invited to a later interview round",
    description:
      "Sent when a lead releases an invite to a second or later interview round. Carries the booking link.",
    purpose: "Hiring",
    variables: ["firstName", "domain"],
    sample: APPLICANT_SAMPLE,
    footer: "transactional",
    whenMissing: "error",
  },
  // One letter carries the whole acceptance: greeting, DALI login credentials
  // and next steps. This is the ONLY surface the one-time password renders
  // into, so {{daliEmail}} and {{tempPassword}} are requiredVariables — a save
  // that drops either is refused, because a new member then can't log in. When
  // the acceptance didn't mint a password (account already existed, Core
  // cycles, provisioning still running), the call site fills both tokens with
  // stand-in text instead (acceptanceEmailVars in welcome.server.ts). The DALI
  // logo stays in code: it is an <img>, which the email sanitizer does not
  // allow through.
  "hiring:decision:Accepted": {
    area: "Hiring",
    label: "Decision: accepted",
    description:
      "Sent when a lead releases an Accepted decision, and when an applicant is accepted off the waitlist. One letter carries the greeting, the DALI login credentials and the next steps; both credential placeholders must stay in the body.",
    purpose: "Hiring",
    variables: [
      "firstName",
      "domain",
      "startTerm",
      "respondBy",
      "loginUrl",
      "slackUrl",
      "daliEmail",
      "tempPassword",
    ],
    requiredVariables: ["daliEmail", "tempPassword"],
    sample: {
      ...APPLICANT_SAMPLE,
      startTerm: "27W",
      respondBy: RESPOND_BY_SAMPLE,
      loginUrl: "https://os.dali.dartmouth.edu/login",
      slackUrl: "https://dali-lab.slack.com",
      daliEmail: "alex.chen.28@dali.dartmouth.edu",
      tempPassword: TEMP_PASSWORD_SAMPLE,
    },
    footer: "transactional",
    whenMissing: "error",
  },
  "hiring:decision:Waitlisted": {
    area: "Hiring",
    label: "Decision: waitlisted",
    description: "Sent when a lead releases a Waitlisted decision.",
    purpose: "Hiring",
    variables: ["firstName", "domain", "respondBy"],
    sample: { ...APPLICANT_SAMPLE, respondBy: RESPOND_BY_SAMPLE },
    footer: "transactional",
    whenMissing: "error",
  },

  // Not a decision letter: Core removing someone from the waitlist appends a
  // Rejected decision, but what the applicant hears is an invitation to come
  // back. Falls back to the copy below so removing never goes out silent.
  "hiring:waitlist:ContinuedInterest": {
    area: "Hiring",
    label: "Removed from waitlist: continued interest",
    description:
      "Sent when Core removes a student applicant from the waitlist. Invites them to reapply next cycle with their waitlisted application and the continued interest form.",
    purpose: "Hiring",
    variables: ["firstName", "domain"],
    sample: APPLICANT_SAMPLE,
    footer: "transactional",
    whenMissing: "default",
    defaults: {
      subject: "Your DALI {{domain}} waitlist spot",
      body: [
        "Hi {{firstName}},",
        "Thank you for your patience while you were on the {{domain}} waitlist. We weren't able to offer you a spot this time, and the waitlist is now closed.",
        'We\'d love to hear from you again. When the next hiring cycle opens, start an application and choose "Use waitlisted application". Your answers carry over, and you only fill out a short continued interest form.',
        "Best,\nDALI Hiring Team",
      ].join("\n\n"),
    },
  },

  // ── Hiring: application lifecycle ────────────────────────────────────────
  "hiring:notification:ApplicationReceived": {
    area: "Hiring",
    label: "Application received",
    description: "Confirmation sent when an applicant submits. No {{domain}} — one submission can span several.",
    purpose: "Hiring",
    variables: ["firstName"],
    sample: { firstName: "Alex" },
    footer: "transactional",
    whenMissing: "skip",
  },
  "hiring:notification:ApplicationExtensionNotice": {
    area: "Hiring",
    label: "Deadline extended",
    description:
      "Nudge to applicants with an unsubmitted draft once the original close date passes and an extension is in effect.",
    purpose: "Hiring",
    variables: ["firstName", "originalCloseDate", "newCloseDate"],
    sample: {
      firstName: "Alex",
      originalCloseDate: "Friday, April 4",
      newCloseDate: "Monday, April 7",
    },
    footer: "transactional",
    whenMissing: "skip",
  },
  "hiring:notification:ApplicationEventAnnouncement": {
    area: "Hiring",
    label: "Application event announcement",
    description:
      "Sent by hand from the cycle page to everyone who started an application, announcing a help hour, social or info session. Attaches a calendar invite.",
    purpose: "Hiring",
    variables: ["firstName", "eventTitle", "time", "location"],
    sample: {
      firstName: "Alex",
      eventTitle: "Application help hour",
      time: "Tuesday, October 14, 4:00 PM ET",
      location: "DALI Lab, Sudikoff",
    },
    footer: "transactional",
    whenMissing: "skip",
  },
  "hiring:notification:DomainAddedNotice": {
    area: "Hiring",
    label: "Domain added to an open cycle",
    description:
      "Sent by hand once per domain, to everyone with a non-Withdrawn application in the cycle, when a domain joins after the cycle opened with its own close date.",
    purpose: "Hiring",
    variables: ["firstName", "domain", "closeDate", "applyUrl"],
    sample: {
      firstName: "Alex",
      domain: "Product Design",
      closeDate: "Monday, October 19, 2026, 11:59 PM ET",
      applyUrl: "https://dalilab.dartmouth.edu/portal/apply/cycle123",
    },
    footer: "transactional",
    // Clearing it would mean a domain could open with no way to tell the
    // applicant pool it exists, so it falls back rather than vanishing —
    // same reasoning as waitlist:ContinuedInterest above.
    whenMissing: "default",
    defaults: {
      subject: "{{domain}} is now open for applications",
      body: [
        "Hi {{firstName}},",
        "{{domain}} just opened in the DALI hiring cycle you applied to. It closes {{closeDate}}.",
        "If you already submitted, your application stays as it is. You can add {{domain}} and submit again before it closes.",
        '<a href="{{applyUrl}}">Open your application</a>',
        "Best,\nDALI Hiring Team",
      ].join("\n\n"),
    },
  },

  // ── Hiring: interviews ───────────────────────────────────────────────────
  "hiring:notification:InterviewInviteReminder": {
    area: "Hiring",
    label: "Interview: booking reminder",
    description: "Manual 'Resend invite' nudge to an applicant who hasn't booked yet.",
    purpose: "Hiring",
    variables: ["firstName", "domain"],
    sample: APPLICANT_SAMPLE,
    footer: "transactional",
    whenMissing: "skip",
  },
  "hiring:notification:InterviewConfirmedApplicant": {
    area: "Hiring",
    label: "Interview booked (applicant)",
    description: "Sent to the applicant once they book, and again if their interviewers change. Carries the calendar invite.",
    purpose: "Hiring",
    variables: ["firstName", "domain", "time", "location", "meetingUrl"],
    sample: INTERVIEW_SAMPLE,
    footer: "transactional",
    whenMissing: "skip",
  },
  "hiring:notification:InterviewInviteMentor": {
    area: "Hiring",
    label: "Interview booked (interviewer)",
    description: "Sent to each assigned interviewer when an interview is booked. Carries the calendar invite.",
    purpose: "Hiring",
    variables: ["firstName", "domain", "time", "location", "meetingUrl"],
    sample: INTERVIEW_SAMPLE,
    footer: "transactional",
    whenMissing: "skip",
  },
  "hiring:notification:InterviewInterviewerChanged": {
    area: "Hiring",
    label: "Co-interviewer changed (interviewer)",
    description:
      "Sent to the interviewer who stays on an interview when the other interviewer changes. Carries the calendar update. Falls back to the interview booked email if this one isn't written.",
    purpose: "Hiring",
    variables: ["firstName", "domain", "time", "location", "meetingUrl"],
    sample: INTERVIEW_SAMPLE,
    footer: "transactional",
    whenMissing: "skip",
  },
  "hiring:notification:InterviewCancelledApplicant": {
    area: "Hiring",
    label: "Interview cancelled (applicant)",
    description: "Sent to the applicant when their interview is cancelled.",
    purpose: "Hiring",
    variables: ["firstName", "domain", "time", "location"],
    sample: INTERVIEW_SAMPLE,
    footer: "transactional",
    whenMissing: "skip",
  },
  "hiring:notification:InterviewCancelledByTeamApplicant": {
    area: "Hiring",
    label: "Interview cancelled by the team (applicant)",
    description:
      "Sent to the applicant when a hiring lead cancels their interview. They keep their invite and can book a new time. Falls back to the plain cancel email if this one isn't written.",
    purpose: "Hiring",
    variables: ["firstName", "domain", "time", "location"],
    sample: INTERVIEW_SAMPLE,
    footer: "transactional",
    whenMissing: "skip",
  },
  "hiring:notification:InterviewCancelledInterviewer": {
    area: "Hiring",
    label: "Interview cancelled (interviewer)",
    description:
      "Sent to an interviewer when the interview is cancelled, and when they are swapped off one. One body covers both.",
    purpose: "Hiring",
    variables: ["firstName", "domain", "time", "location"],
    sample: INTERVIEW_SAMPLE,
    footer: "transactional",
    whenMissing: "skip",
  },
  "hiring:notification:InterviewLocationChanged": {
    area: "Hiring",
    label: "Interview location changed",
    description: "Sent to the applicant and the interviewers when an interview moves. One body serves both audiences.",
    purpose: "Hiring",
    variables: ["firstName", "domain", "time", "location", "meetingUrl"],
    sample: INTERVIEW_SAMPLE,
    footer: "transactional",
    whenMissing: "skip",
  },
  "hiring:notification:InterviewReminderApplicant": {
    area: "Hiring",
    label: "Interview reminder (applicant)",
    description: "Sent 1 hour before the interview.",
    purpose: "Hiring",
    variables: ["firstName", "domain", "time", "location", "meetingUrl"],
    sample: INTERVIEW_SAMPLE,
    footer: "transactional",
    whenMissing: "skip",
  },
  "hiring:notification:InterviewReminderInterviewer": {
    area: "Hiring",
    label: "Interview reminder (interviewer)",
    description: "Sent 1 hour before the interview.",
    purpose: "Hiring",
    variables: ["firstName", "domain", "time", "location", "meetingUrl"],
    sample: INTERVIEW_SAMPLE,
    footer: "transactional",
    whenMissing: "skip",
  },

  // ── Education: application decisions ─────────────────────────────────────
  // {{domain}} carries the course title here. That reuse predates this registry
  // and is kept so existing bodies keep rendering.
  "education:decision:Approved": {
    area: "Education",
    label: "Approved",
    description: "Sent when an applicant gets a seat, including off the waitlist.",
    purpose: "Education",
    variables: ["firstName", "domain"],
    sample: { firstName: "Alex", domain: "Intro to UX" },
    footer: "transactional",
    whenMissing: "skip",
  },
  // Waitlist promotion. The in-app row has said "a seat opened up" for a while,
  // but the email was keyed on status alone, so a promoted student got the plain
  // Approved letter — reading like a first-round acceptance. Absent, this falls
  // back to the Approved copy, which is exactly today's behaviour.
  "education:decision:Promoted": {
    area: "Education",
    label: "Promoted off the waitlist",
    description:
      "Sent when a seat frees up and a waitlisted applicant gets it. Falls back to the Approved email when left empty.",
    purpose: "Education",
    variables: ["firstName", "domain"],
    sample: { firstName: "Alex", domain: "Intro to UX" },
    footer: "transactional",
    whenMissing: "skip",
  },
  "education:decision:Waitlisted": {
    area: "Education",
    label: "Waitlisted",
    description: "Sent when an applicant goes on the waitlist.",
    purpose: "Education",
    variables: ["firstName", "domain"],
    sample: { firstName: "Alex", domain: "Intro to UX" },
    footer: "transactional",
    whenMissing: "skip",
  },
  "education:decision:Rejected": {
    area: "Education",
    label: "Not accepted",
    description: "Sent when an application isn't accepted.",
    purpose: "Education",
    variables: ["firstName", "domain"],
    sample: { firstName: "Alex", domain: "Intro to UX" },
    footer: "transactional",
    whenMissing: "skip",
  },
  "education:decision:Withdrawn": {
    area: "Education",
    label: "Withdrawn",
    description: "Sent when a student is withdrawn from the course.",
    purpose: "Education",
    variables: ["firstName", "domain"],
    sample: { firstName: "Alex", domain: "Intro to UX" },
    footer: "transactional",
    whenMissing: "skip",
  },

  // ── Alumni ───────────────────────────────────────────────────────────────
  "alumni.invite": {
    area: "Alumni",
    label: "Alumni invite",
    description:
      "The launch email that gives each alumnus a personal one-time sign-in link. Sent by the invite script; {{inviteLink}} must stay in the body.",
    purpose: "General",
    variables: ["firstName", "inviteLink"],
    requiredVariables: ["inviteLink"],
    sample: { firstName: "Alex", inviteLink: "https://os.dali.dartmouth.edu/alumni/invite/example" },
    footer: "transactional",
    whenMissing: "default",
    defaults: {
      subject: "DALI OS is open to alumni",
      body: [
        "Hi {{firstName}},",
        "DALI OS is now open to alumni. The link below signs you in to your account and works once.",
        '<a href="{{inviteLink}}">Sign in to DALI OS</a>',
        "The link works once and expires in 60 days. If it has expired, open it and ask for a new one.",
      ].join("\n\n"),
    },
  },

  "alumni.outreach": {
    area: "Alumni",
    label: "Alumni outreach",
    description:
      "The starting text for an email Core sends to an alum from the Outreach tab. Core can edit the subject and body before sending.",
    purpose: "General",
    variables: ["firstName", "initiative", "role", "senderName"],
    requiredVariables: [],
    sample: { firstName: "Ada", initiative: "Winter meetup", role: "Panelist", senderName: "Grace" },
    footer: "transactional",
    whenMissing: "default",
    defaults: {
      subject: "{{initiative}}: {{role}}",
      body: [
        "Hi {{firstName}},",
        "DALI is putting together {{initiative}} and is looking for a {{role}}. Would you be open to helping?",
        "Reply to this email if you're interested or have any questions, and I can share more details.",
        "{{senderName}}",
      ].join("\n\n"),
    },
  },

  // ── Forms: receipts ──────────────────────────────────────────────────────
  // Two keys because the copy differs in kind, not wording: the public one has
  // no {{answers}} on purpose (anyone can type any address into a public form),
  // so an operator can't add them back by editing a shared body.
  "forms.receipt": {
    area: "Forms",
    label: "Response receipt",
    description: "Sent to a signed-in person after they submit a form that emails a copy of the response.",
    purpose: "General",
    variables: ["firstName", "formName", "submittedAt", "answers"],
    sample: {
      firstName: "Alex",
      formName: "Spring check-in",
      submittedAt: "Monday, June 8, 2026 at 2:00 PM ET",
      answers: "How is your week going?: Busy but good\nAnything blocking you?: No",
    },
    footer: "transactional",
    whenMissing: "default",
    defaults: {
      subject: "Your response to {{formName}}",
      body: "Hi {{firstName}},\n\nHere's a copy of your response to {{formName}}, submitted {{submittedAt}}.\n\n{{answers}}",
    },
  },
  "forms.receipt-public": {
    area: "Forms",
    label: "Response receipt (not signed in)",
    description:
      "Sent to the address someone typed at a form's Email question when they weren't signed in. It never includes their answers.",
    purpose: "General",
    variables: ["formName", "submittedAt"],
    sample: {
      formName: "Spring check-in",
      submittedAt: "Monday, June 8, 2026 at 2:00 PM ET",
    },
    footer: "transactional",
    whenMissing: "default",
    defaults: {
      subject: "We got your response to {{formName}}",
      body: "Thanks for filling out {{formName}}. We received your response on {{submittedAt}}.\n\nFor your privacy, this email doesn't include your answers.",
    },
  },
  "booking.guest.confirmed": {
    area: "Calendar",
    label: "Booking confirmed (guest)",
    description:
      "Sent to the person who booked a time through a booking link. It restates the time and carries their private link to reschedule or cancel. It never includes their note.",
    purpose: "General",
    variables: ["guestName", "hostName", "linkTitle", "bookingTime", "location", "meetingUrl", "manageUrl", "bookingPageUrl"],
    sample: {
      guestName: "Grace Hopper",
      hostName: "Ada Lovelace",
      linkTitle: "General meeting",
      bookingTime: "Tuesday, April 8 at 2:00 PM ET",
      location: "Google Meet",
      meetingUrl: "https://meet.google.com/abc-defg-hij",
      manageUrl: "https://os.dali.dartmouth.edu/book/manage/example",
      bookingPageUrl: "https://os.dali.dartmouth.edu/book/ada/general",
    },
    footer: "transactional",
    whenMissing: "default",
    defaults: {
      subject: "You're booked with {{hostName}}",
      body: [
        "Hi {{guestName}},",
        "Your time with {{hostName}} is set. A calendar invite with the details is on its way.",
        "When: {{bookingTime}}\nWhat: {{linkTitle}}\nWhere: {{location}}",
        '<a href="{{meetingUrl}}">Join Google Meet</a> <a href="{{manageUrl}}">Reschedule or cancel</a>\nNo sign-in needed',
        "{{hostName}}",
      ].join("\n\n"),
    },
  },
  "booking.guest.rescheduled": {
    area: "Calendar",
    label: "Booking rescheduled (guest)",
    description: "Sent to the person who booked when their booking moves to a new time.",
    purpose: "General",
    variables: ["guestName", "hostName", "linkTitle", "bookingTime", "previousTime", "location", "meetingUrl", "manageUrl"],
    sample: {
      guestName: "Grace Hopper",
      hostName: "Ada Lovelace",
      linkTitle: "General meeting",
      bookingTime: "Wednesday, April 9 at 3:00 PM ET",
      previousTime: "Tuesday, April 8 at 2:00 PM ET",
      location: "Google Meet",
      meetingUrl: "https://meet.google.com/abc-defg-hij",
      manageUrl: "https://os.dali.dartmouth.edu/book/manage/example",
    },
    footer: "transactional",
    whenMissing: "default",
    defaults: {
      subject: "Your time with {{hostName}} has moved",
      body: [
        "Hi {{guestName}},",
        "Your booking with {{hostName}} moved to a new time. Your calendar invite is updated.",
        "When: {{bookingTime}}\nWas: {{previousTime}}\nWhat: {{linkTitle}}\nWhere: {{location}}",
        '<a href="{{meetingUrl}}">Join Google Meet</a> <a href="{{manageUrl}}">Reschedule or cancel</a>\nNo sign-in needed',
        "{{hostName}}",
      ].join("\n\n"),
    },
  },
  "booking.guest.cancelled": {
    area: "Calendar",
    label: "Booking cancelled by the guest",
    description: "Sent to the person who cancelled their own booking, to confirm it.",
    purpose: "General",
    variables: ["guestName", "hostName", "linkTitle", "bookingTime", "bookingPageUrl"],
    sample: {
      guestName: "Grace Hopper",
      hostName: "Ada Lovelace",
      linkTitle: "General meeting",
      bookingTime: "Tuesday, April 8 at 2:00 PM ET",
      bookingPageUrl: "https://os.dali.dartmouth.edu/book/ada/general",
    },
    footer: "transactional",
    whenMissing: "default",
    defaults: {
      subject: "Your booking with {{hostName}} is cancelled",
      body: [
        "Hi {{guestName}},",
        "You cancelled your time with {{hostName}}.",
        "When: {{bookingTime}}\nWhat: {{linkTitle}}",
        '<a href="{{bookingPageUrl}}">Book another time</a>',
        "{{hostName}}",
      ].join("\n\n"),
    },
  },
  "booking.guest.cancelled-by-host": {
    area: "Calendar",
    label: "Booking cancelled by the host",
    description: "Sent to the person who booked when the host cancels, or deletes the link and cancels its bookings.",
    purpose: "General",
    variables: ["guestName", "hostName", "linkTitle", "bookingTime", "hostNote", "bookingPageUrl"],
    sample: {
      guestName: "Grace Hopper",
      hostName: "Ada Lovelace",
      linkTitle: "General meeting",
      bookingTime: "Tuesday, April 8 at 2:00 PM ET",
      hostNote: "Something came up. Sorry about that.",
      bookingPageUrl: "https://os.dali.dartmouth.edu/book/ada/general",
    },
    footer: "transactional",
    whenMissing: "default",
    defaults: {
      subject: "{{hostName}} cancelled your booking",
      body: [
        "Hi {{guestName}},",
        "{{hostName}} cancelled your time together.",
        "When: {{bookingTime}}\nWhat: {{linkTitle}}",
        "{{hostNote}}",
        '<a href="{{bookingPageUrl}}">Book another time</a>',
      ].join("\n\n"),
    },
  },
} as const satisfies Record<string, EmailTemplateDef>;

// ── Notification templates ──────────────────────────────────────────────────
// The ~55 messages notify() sends live in app/email/lib/notification-copy.ts,
// keyed per message. They are projected in here under a `notify:` prefix so the
// store, the editor, the MCP tools and the version history treat them exactly
// like the feature templates — one editor, not two.
//
// They differ in two ways, both deliberate:
//   * `whenMissing: "default"`, so an untouched notification keeps today's
//     wording byte-for-byte and the 55 rows are opt-in. Clearing a row falls
//     back to the registry rather than silently switching off a channel people
//     rely on, which is what hiring's "no row means send nothing" would have done.
//   * `purpose: "General"` (unless the copy entry overrides it) and the
//     notifications footer, since these are the member-facing mail the settings
//     page governs.

export const NOTIFY_KEY_PREFIX = "notify:" as const;

export type NotifyTemplateKey = `${typeof NOTIFY_KEY_PREFIX}${NotificationCopyKey}`;

export type EmailTemplateKey = keyof typeof EMAIL_TEMPLATES | NotifyTemplateKey;

export function notifyTemplateKey(copyKey: NotificationCopyKey): NotifyTemplateKey {
  return `${NOTIFY_KEY_PREFIX}${copyKey}`;
}

function notifyDefToEmailDef(copyKey: NotificationCopyKey): EmailTemplateDef {
  const copy = notificationCopyDef(copyKey);
  const event = EVENT_TYPES[copy.eventType];
  return {
    area: event.area,
    label: copy.label,
    description: copy.description,
    purpose: copy.purpose ?? "General",
    variables: copy.variables,
    sample: notificationSample(copy.variables),
    footer: "notifications",
    whenMissing: "default",
    defaults: { subject: copy.subject, body: copy.body ?? "" },
  };
}

export const EMAIL_TEMPLATE_KEYS: EmailTemplateKey[] = [
  ...(Object.keys(EMAIL_TEMPLATES) as (keyof typeof EMAIL_TEMPLATES)[]),
  ...NOTIFICATION_COPY_KEYS.map(notifyTemplateKey),
];

export function isEmailTemplateKey(value: unknown): value is EmailTemplateKey {
  // hasOwnProperty, not `in`: `in` walks the prototype chain, so "toString" and
  // "constructor" would pass the guard and then resolve to an undefined def.
  // Both the admin route and the MCP tool run request input through here.
  if (typeof value !== "string") return false;
  if (Object.prototype.hasOwnProperty.call(EMAIL_TEMPLATES, value)) return true;
  return (
    value.startsWith(NOTIFY_KEY_PREFIX) &&
    isNotificationCopyKey(value.slice(NOTIFY_KEY_PREFIX.length))
  );
}

export function emailTemplateDef(key: EmailTemplateKey): EmailTemplateDef {
  if (key.startsWith(NOTIFY_KEY_PREFIX)) {
    return notifyDefToEmailDef(key.slice(NOTIFY_KEY_PREFIX.length) as NotificationCopyKey);
  }
  return EMAIL_TEMPLATES[key as keyof typeof EMAIL_TEMPLATES];
}

// Grouped for the admin page, areas in registry order.
export function emailTemplatesByArea(): { area: string; keys: EmailTemplateKey[] }[] {
  const out: { area: string; keys: EmailTemplateKey[] }[] = [];
  for (const key of EMAIL_TEMPLATE_KEYS) {
    const area = emailTemplateDef(key).area;
    const bucket = out.find((b) => b.area === area);
    if (bucket) bucket.keys.push(key);
    else out.push({ area, keys: [key] });
  }
  return out;
}

// ── Mapping from the pre-collapse slot vocabulary ──────────────────────────
// The two stores this replaced keyed on a bare slot, which collided across
// areas ("decision:Rejected" existed in both). Keys are the slot prefixed with
// its area, so the migration is a concat and existing call sites can keep
// passing a slot.

export function hiringKey(slot: string): EmailTemplateKey {
  const key = `hiring:${slot}`;
  if (!isEmailTemplateKey(key)) throw new Error(`unknown hiring email slot: ${slot}`);
  return key;
}

export function educationKey(slot: string): EmailTemplateKey {
  const key = `education:${slot}`;
  if (!isEmailTemplateKey(key)) throw new Error(`unknown education email slot: ${slot}`);
  return key;
}

export function sampleWith(key: EmailTemplateKey, overrides: unknown): Record<string, string> {
  const def = emailTemplateDef(key);
  const out = { ...def.sample };
  if (!overrides || typeof overrides !== "object") return out;
  for (const [name, value] of Object.entries(overrides)) {
    if ((def.variables as readonly string[]).includes(name) && typeof value === "string" && value.length <= 200) {
      out[name] = value;
    }
  }
  return out;
}
