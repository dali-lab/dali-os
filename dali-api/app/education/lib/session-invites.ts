import { sessionEnd } from "./session-time";

export type InviteSession = {
  sequence: number;
  title: string | null;
  datetime: Date;
  endsAt: Date;
  location: string | null;
  notes: string | null;
  inviteEventId: string | null;
  inviteSignature: string | null;
};

export type InviteEvent = {
  summary: string;
  description: string;
  location: string;
  startIso: string;
  endIso: string;
  attendees: string[];
};

export type InvitePlan =
  | { kind: "skip" }
  | { kind: "create"; event: InviteEvent; signature: string }
  | { kind: "patch"; eventId: string; event: InviteEvent; signature: string }
  | { kind: "delete"; eventId: string };

export function inviteEvent(
  offering: { title: string; url: string },
  session: InviteSession,
  attendees: string[],
): InviteEvent {
  const name = session.title ? `${session.sequence}. ${session.title}` : `Session ${session.sequence}`;
  return {
    summary: `${offering.title}: ${name}`,
    description: [session.notes?.trim(), `Course page: ${offering.url}`].filter(Boolean).join("\n\n"),
    location: session.location?.trim() ?? "",
    startIso: session.datetime.toISOString(),
    endIso: sessionEnd(session).toISOString(),
    attendees: [...new Set(attendees.map((a) => a.trim().toLowerCase()).filter(Boolean))].sort(),
  };
}

export function inviteSignature(event: InviteEvent): string {
  return JSON.stringify(event);
}

export function planSessionInvite(args: {
  session: InviteSession;
  live: boolean;
  offering: { title: string; url: string };
  attendees: string[];
  now: Date;
}): InvitePlan {
  const { session, live, now } = args;
  if (sessionEnd(session) <= now) return { kind: "skip" };
  const event = inviteEvent(args.offering, session, args.attendees);
  if (!live || event.attendees.length === 0) {
    return session.inviteEventId ? { kind: "delete", eventId: session.inviteEventId } : { kind: "skip" };
  }
  const signature = inviteSignature(event);
  if (!session.inviteEventId) return { kind: "create", event, signature };
  if (signature === session.inviteSignature) return { kind: "skip" };
  return { kind: "patch", eventId: session.inviteEventId, event, signature };
}

function invitedEmails(signature: string | null): Set<string> {
  if (!signature) return new Set();
  try {
    const attendees = (JSON.parse(signature) as Partial<InviteEvent>).attendees;
    return new Set(Array.isArray(attendees) ? attendees : []);
  } catch {
    return new Set();
  }
}

export function inviteStatus(
  sessions: { datetime: Date; endsAt: Date; inviteSignature: string | null }[],
  students: string[],
  now: Date,
): { upcoming: number; students: number; notInvited: number } {
  const emails = [...new Set(students.map((e) => e.trim().toLowerCase()).filter(Boolean))];
  const upcoming = sessions.filter((s) => sessionEnd(s) > now);
  const lists = upcoming.map((s) => invitedEmails(s.inviteSignature));
  return {
    upcoming: upcoming.length,
    students: emails.length,
    notInvited: emails.filter((e) => lists.some((invited) => !invited.has(e))).length,
  };
}
