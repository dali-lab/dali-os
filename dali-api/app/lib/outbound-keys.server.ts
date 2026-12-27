// Dedup-key construction for the outbox. A leaf module (no prisma, no imports
// from outbound.server) so callers and tests can use it without the server
// module graph.
//
// Why this exists rather than interpolating a key inline: a dedupKey outlives
// the message it guards. The retention janitor strips bodyHtml/bodyText at 24h
// but never touches dedupKey, and Sent rows survive until retentionMonths
// (default 6). So a key that embeds a credential — a one-time URL, an OTP, a
// token — keeps that credential readable in Postgres, in every Neon branch cut
// from it, and in every backup, long after the email itself is unusable.
//
// Sends that need "always deliver, never coalesce" want freshness, not the
// secret. freshKey() gives freshness from a nonce.

import { randomUUID } from "node:crypto";

// A key that is unique per call, so the (channel, dedupKey) claim never
// collides and the send always goes out. Use for credential-bearing mail
// (sign-in links, OTPs) and anything else where a resend must deliver.
//
// `scope` is for human legibility in Admin → Communications only — it is not
// what makes the key unique, so it must never carry a secret either.
export function freshKey(prefix: string, scope: string): string {
  return `${prefix}:${scope}:${randomUUID()}`;
}

export const CREDENTIAL_EVENT_TYPES = [
  "auth.email_otp",
  "auth.magic_link",
  "auth.verify_email",
  "account.contact_email_code",
  "booking.code",
];

export function isCredentialEvent(eventType: string | null): boolean {
  return eventType !== null && CREDENTIAL_EVENT_TYPES.includes(eventType);
}

export function subjectForViewer(
  row: { subject: string | null; eventType: string | null },
  viewerIsAdmin: boolean,
): string | null {
  return !viewerIsAdmin && isCredentialEvent(row.eventType) ? null : row.subject;
}

export function outboxSearchWhere(q: string, viewerIsAdmin: boolean) {
  if (!q) return {};
  const contains = { contains: q, mode: "insensitive" as const };
  const subject = viewerIsAdmin
    ? { subject: contains }
    : { subject: contains, OR: [{ eventType: null }, { eventType: { notIn: CREDENTIAL_EVENT_TYPES } }] };
  return {
    OR: [{ target: contains }, { recipientUserId: contains }, { eventType: contains }, subject],
  };
}

// notify() appends the recipient id, so one key per event is one alert per person.
export function classAddReminderKey(termId: string, step: "7d" | "3d" | "start"): string {
  return `class-add-reminder:${termId}:${step}`;
}

export function classChangeKey(classId: string, offeringFingerprint: string): string {
  return `class-change:${classId}:${offeringFingerprint}`;
}

export function communityEventNearbyKey(eventId: string): string {
  return `community.event_nearby:${eventId}`;
}

export function staffingFinalizeWelcomeKey(cycleId: string, projectId: string): string {
  return `staffing.finalize_welcome:${cycleId}:${projectId}`;
}

// A later welcome for the same project: a repost or an edit of the last post.
export function staffingFinalizeWelcomeFollowUpKey(
  cycleId: string,
  projectId: string,
  kind: "repost" | "edit",
  nonce: string,
): string {
  return `${staffingFinalizeWelcomeKey(cycleId, projectId)}:${kind}:${nonce}`;
}

// notify() appends the recipient id, so one key per offer is one intro per person.
export function opportunityChatIntroKey(responseId: string): string {
  return `opportunities.chat_intro:${responseId}`;
}

export function opportunityReferralShippedKey(referralId: string): string {
  return `opportunities.referral_shipped:${referralId}`;
}

export type BookingEmailKind =
  | "guest.confirmed"
  | "guest.rescheduled"
  | "guest.cancelled"
  | "guest.cancelled-by-host"
  | "host.created"
  | "host.rescheduled"
  | "host.cancelled";

export function bookingKey(bookingId: string, kind: BookingEmailKind, revision?: string): string {
  return revision ? `booking:${bookingId}:${kind}:${revision}` : `booking:${bookingId}:${kind}`;
}

// notify() appends the recipient id.
export function meetingReminderKey(kind: string, scheduledMeetingId: string, occurrenceStart: Date): string {
  return `meeting.${kind}:${scheduledMeetingId}:${occurrenceStart.toISOString()}`;
}

export function interviewReminderKey(interviewId: string, kind: string, email: string): string {
  return `hiring.interview.reminder:${interviewId}:${kind}:${email.toLowerCase()}`;
}

export function alumniInviteLaunchKey(batch: string, userId: string): string {
  return `alumni.invite.launch:${batch}:${userId}`;
}

export function alumniInviteFreshKey(inviteId: string): string {
  return `alumni.invite.fresh:${inviteId}`;
}

export function alumniOutreachEmailKey(taskId: string, composeId: string): string {
  return `alumni.outreach.email:${taskId}:${composeId}`;
}

export function applyConfirmationKey(cycleId: string, userId: string): string {
  return `hiring.apply.confirmation:${cycleId}:${userId}`;
}
