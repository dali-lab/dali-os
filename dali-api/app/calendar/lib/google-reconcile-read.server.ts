import { prisma } from "~/lib/db.server";
import { fakeGcalEnabled } from "~/calendar/lib/fake-gcal.server";
import { generalCalendarId, isGeneralCalendarEvent } from "~/calendar/lib/general-calendar";
import {
  GoogleReadError,
  readCalendarChanges,
  readEventForLink,
  readInstancesForLink,
  type GoogleEventView,
} from "~/calendar/lib/google-event-reads.server";
import { tagRevokedLinks } from "~/calendar/lib/google-read-error";
import { rruleLine, type CopyRead, type DiscoveredSplit, type GoogleReadResult } from "~/calendar/lib/google-reconcile-plan";

export const WINDOW_BEFORE_MS = 24 * 3_600_000;
export const WINDOW_AFTER_MS = 21 * 24 * 3_600_000;
const MAX_CANDIDATES = 5;
const GENERAL_FALLBACK_LINKS = 4;

export type ReaderMeeting = {
  id: string;
  organizerId: string;
  participantUserIds: string[];
  externalEventId: string | null;
  iCalUID: string | null;
  organizerCalendarLinkId: string | null;
  organizerCalendarId: string | null;
  googleOrganizerEmail: string | null;
  googleEventOrigin: "Created" | "Tracked" | null;
};

export type ReaderCandidate = {
  linkId: string;
  email: string;
  calendarId: string;
  stored: boolean;
  organizerLikely: boolean;
};

export type LinkRow = { id: string; userId: string; externalEmail: string };

export function orderReaderCandidates(
  meeting: ReaderMeeting,
  links: LinkRow[],
  generalLinks: LinkRow[],
  general: string | null,
): ReaderCandidate[] {
  const storedCalendar = meeting.organizerCalendarId ?? "primary";
  const onGeneral = general !== null && storedCalendar === general;
  const email = meeting.googleOrganizerEmail?.toLowerCase() ?? null;
  const out: ReaderCandidate[] = [];
  const seen = new Set<string>();
  const push = (l: LinkRow, stored: boolean, organizerLikely: boolean) => {
    if (seen.has(l.id)) return;
    seen.add(l.id);
    out.push({
      linkId: l.id,
      email: l.externalEmail.toLowerCase(),
      calendarId: stored || onGeneral ? storedCalendar : "primary",
      stored,
      organizerLikely,
    });
  };
  const storedLink = links.find((l) => l.id === meeting.organizerCalendarLinkId);
  const byEmail = email ? links.filter((l) => l.externalEmail.toLowerCase() === email) : [];
  const createdByStoredLink = meeting.googleEventOrigin !== "Tracked" || onGeneral;
  for (const l of byEmail) push(l, l.id === storedLink?.id, true);
  if (storedLink) push(storedLink, true, createdByStoredLink);
  if (onGeneral) for (const l of generalLinks) push(l, false, true);
  for (const l of links) push(l, false, false);
  return out.slice(0, MAX_CANDIDATES);
}

export function isOrganizerCopy(master: GoogleEventView, cand: ReaderCandidate, general: string | null): boolean {
  if (master.organizerSelf) return true;
  if (master.organizerEmail && master.organizerEmail === cand.email) return true;
  if (general && cand.calendarId === general) return true;
  return false;
}

export type ReadOutcome = {
  result: GoogleReadResult;
  error: string | null;
  revokedLinks: string[];
};

async function loadLinks(meeting: ReaderMeeting): Promise<LinkRow[]> {
  const userIds = [...new Set([meeting.organizerId, ...meeting.participantUserIds])];
  return prisma.userCalendarLink.findMany({
    where: {
      provider: "Google",
      enabled: true,
      OR: [{ userId: { in: userIds } }, ...(meeting.organizerCalendarLinkId ? [{ id: meeting.organizerCalendarLinkId }] : [])],
    },
    select: { id: true, userId: true, externalEmail: true },
    take: 50,
  });
}

async function loadGeneralLinks(general: string): Promise<LinkRow[]> {
  return prisma.userCalendarLink.findMany({
    where: { provider: "Google", enabled: true, subCalendarIds: { has: general } },
    select: { id: true, userId: true, externalEmail: true },
    take: GENERAL_FALLBACK_LINKS,
  });
}

export async function readGoogleForMeeting(
  meeting: ReaderMeeting,
  opts: { now: Date; splits: DiscoveredSplit[]; revoked: Set<string> },
): Promise<ReadOutcome> {
  const windowStart = new Date(opts.now.getTime() - WINDOW_BEFORE_MS);
  const windowEnd = new Date(opts.now.getTime() + WINDOW_AFTER_MS);
  const revokedLinks: string[] = [];
  let skippedRevoked: string[] = [];
  const tagged = (error: string) => tagRevokedLinks(error, [...revokedLinks, ...skippedRevoked]);
  const fail = (error: string): ReadOutcome => ({ result: { ok: false, error }, error: tagged(error), revokedLinks });
  if (fakeGcalEnabled()) return fail("fake calendar");
  if (!meeting.externalEventId) return fail("no Google event");

  const general = generalCalendarId();
  const links = await loadLinks(meeting);
  const generalLinks = isGeneralCalendarEvent(meeting.organizerCalendarId) && general ? await loadGeneralLinks(general) : [];
  const ordered = orderReaderCandidates(meeting, links, generalLinks, general);
  skippedRevoked = ordered.filter((c) => opts.revoked.has(c.linkId)).map((c) => c.linkId);
  const candidates = ordered.filter((c) => !opts.revoked.has(c.linkId));
  if (candidates.length === 0) return fail("No calendar link can read this event");

  let organizerCopy: CopyRead | null = null;
  const otherCopies: CopyRead[] = [];
  let organizerState: "read" | "not_found" | "unreadable" = "unreadable";
  let lastError: string | null = null;

  for (const cand of candidates) {
    try {
      const master = await readEventForLink({
        linkId: cand.linkId,
        calendarId: cand.calendarId,
        eventId: cand.stored ? meeting.externalEventId : null,
        iCalUID: meeting.iCalUID,
      });
      const recurring = rruleLine(master.recurrence) !== null && master.status !== "cancelled";
      const instances = recurring
        ? await readInstancesForLink({ linkId: cand.linkId, calendarId: cand.calendarId, eventId: master.id, timeMin: windowStart, timeMax: windowEnd })
        : [];
      const copy: CopyRead = { linkId: cand.linkId, master, instances };
      if (isOrganizerCopy(master, cand, general)) {
        organizerCopy = copy;
        organizerState = "read";
        break;
      }
      otherCopies.push(copy);
      if (otherCopies.length >= 2) break;
    } catch (err) {
      if (!(err instanceof GoogleReadError)) throw err;
      lastError = err.message;
      if (err.kind === "revoked") {
        revokedLinks.push(cand.linkId);
        continue;
      }
      if (err.kind === "not_found" && cand.organizerLikely && organizerState !== "read") organizerState = "not_found";
      if (err.kind === "rate_limited") break;
    }
  }

  if (!organizerCopy && otherCopies.length === 0 && organizerState !== "not_found") {
    return fail(lastError ?? "unreadable");
  }
  return {
    result: { ok: true, organizerCopy, otherCopies, organizerState, splits: opts.splits, windowStart, windowEnd },
    error: organizerCopy ? null : tagged(lastError ?? "Only a guest's copy could be read"),
    revokedLinks,
  };
}

export type DiscoveryReadError = { linkId: string; calendarId: string; error: GoogleReadError };

export type Discovery = {
  dirtyKeys: Set<string>;
  splits: DiscoveredSplit[];
  errors: DiscoveryReadError[];
  commit: () => Promise<void>;
};

export async function discoverCalendarChanges(now: Date, revoked: Set<string>): Promise<Discovery> {
  const rows = await prisma.scheduledMeeting.findMany({
    where: { externalEventId: { not: null }, organizerCalendarLinkId: { not: null }, status: { not: "Cancelled" } },
    select: { organizerCalendarLinkId: true, organizerCalendarId: true },
    distinct: ["organizerCalendarLinkId", "organizerCalendarId"],
    take: 100,
  });
  const dirtyKeys = new Set<string>();
  const splits: DiscoveredSplit[] = [];
  const done: { linkId: string; calendarId: string }[] = [];
  const errors: DiscoveryReadError[] = [];
  if (fakeGcalEnabled()) return { dirtyKeys, splits, errors, commit: async () => {} };

  for (const row of rows) {
    const linkId = row.organizerCalendarLinkId!;
    const calendarId = row.organizerCalendarId ?? "primary";
    if (revoked.has(linkId)) continue;
    const cursor = await prisma.googleSyncCursor.findUnique({ where: { linkId_calendarId: { linkId, calendarId } } });
    const updatedMin = new Date((cursor?.discoveredAt ?? new Date(now.getTime() - 2 * 24 * 3_600_000)).getTime() - 2 * 60_000);
    try {
      const events = await readCalendarChanges({ linkId, calendarId, updatedMin });
      for (const e of events) {
        for (const id of [e.id, e.recurringEventId, e.iCalUID]) if (id) dirtyKeys.add(id);
        if ((/_R\d{8}(?:T\d{6}Z?)?$/.test(e.id) || e.continuation) && e.status !== "cancelled") {
          splits.push({ ...e, source: { linkId, calendarId } });
        }
      }
      done.push({ linkId, calendarId });
    } catch (err) {
      if (!(err instanceof GoogleReadError)) throw err;
      if (err.kind === "revoked") revoked.add(linkId);
      errors.push({ linkId, calendarId, error: err });
    }
  }

  return {
    dirtyKeys,
    splits,
    errors,
    commit: async () => {
      for (const d of done) {
        await prisma.googleSyncCursor.upsert({
          where: { linkId_calendarId: d },
          create: { ...d, discoveredAt: now },
          update: { discoveredAt: now },
        });
      }
    },
  };
}
