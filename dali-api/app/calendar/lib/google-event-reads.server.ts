import { GoogleLinkRevokedError, getValidAccessTokenForLink } from "~/calendar/lib/google-calendar.server";

export type GoogleReadErrorKind = "not_found" | "rate_limited" | "revoked" | "truncated" | "forbidden" | "failed";

export class GoogleReadError extends Error {
  constructor(
    readonly kind: GoogleReadErrorKind,
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "GoogleReadError";
  }
}

export type GoogleEventView = {
  id: string;
  iCalUID: string | null;
  etag: string | null;
  status: "confirmed" | "tentative" | "cancelled";
  updated: string | null;
  summary: string | null;
  location: string | null;
  description: string | null;
  recurrence: string[];
  recurringEventId: string | null;
  start: Date | null;
  end: Date | null;
  allDay: boolean;
  timeZone: string | null;
  originalStart: Date | null;
  organizerEmail: string | null;
  organizerSelf: boolean;
  creatorEmail: string | null;
  guestsCanModify: boolean;
  continuation: { parentEventId: string; cut: Date } | null;
  attendeeEmails: string[] | null;
  optionalAttendeeEmails: string[] | null;
};

type RawEvent = {
  id?: string;
  iCalUID?: string;
  etag?: string;
  status?: string;
  updated?: string;
  summary?: string;
  location?: string;
  description?: string;
  recurrence?: string[];
  recurringEventId?: string;
  originalStartTime?: { dateTime?: string; date?: string };
  start?: { dateTime?: string; date?: string; timeZone?: string };
  end?: { dateTime?: string; date?: string; timeZone?: string };
  organizer?: { email?: string; self?: boolean };
  creator?: { email?: string };
  guestsCanModify?: boolean;
  extendedProperties?: { private?: Record<string, string> };
  attendees?: { email?: string; optional?: boolean }[];
  attendeesOmitted?: boolean;
};

const EVENT_FIELDS =
  "id,iCalUID,etag,status,updated,summary,location,description,recurrence,recurringEventId,originalStartTime(dateTime,date),start(dateTime,date,timeZone),end(dateTime,date,timeZone),organizer(email,self),creator(email),guestsCanModify,extendedProperties(private),attendees(email,optional),attendeesOmitted";

function parseWhen(w?: { dateTime?: string; date?: string }): { at: Date | null; allDay: boolean } {
  if (w?.dateTime) {
    const d = new Date(w.dateTime);
    return { at: Number.isNaN(d.getTime()) ? null : d, allDay: false };
  }
  if (w?.date) {
    const d = new Date(`${w.date}T00:00:00Z`);
    return { at: Number.isNaN(d.getTime()) ? null : d, allDay: true };
  }
  return { at: null, allDay: false };
}

export const CONTINUES_FROM_KEY = "daliContinuesFrom";
export const CONTINUATION_CUT_KEY = "daliCut";

function continuationOf(props: Record<string, string> | undefined): GoogleEventView["continuation"] {
  const parentEventId = props?.[CONTINUES_FROM_KEY];
  const cut = props?.[CONTINUATION_CUT_KEY] ? new Date(props[CONTINUATION_CUT_KEY]!) : null;
  return parentEventId && cut && !Number.isNaN(cut.getTime()) ? { parentEventId, cut } : null;
}

export function toGoogleEventView(raw: RawEvent): GoogleEventView {
  const start = parseWhen(raw.start);
  const end = parseWhen(raw.end);
  const status = raw.status === "cancelled" ? "cancelled" : raw.status === "tentative" ? "tentative" : "confirmed";
  const emails = (raw.attendees ?? [])
    .map((a) => a.email?.trim().toLowerCase())
    .filter((e): e is string => !!e);
  return {
    id: raw.id ?? "",
    iCalUID: raw.iCalUID ?? null,
    etag: raw.etag ?? null,
    status,
    updated: raw.updated ?? null,
    summary: raw.summary ?? null,
    location: raw.location ?? null,
    description: raw.description ?? null,
    recurrence: raw.recurrence ?? [],
    recurringEventId: raw.recurringEventId ?? null,
    start: start.at,
    end: end.at,
    allDay: start.allDay,
    timeZone: raw.start?.timeZone ?? null,
    originalStart: parseWhen(raw.originalStartTime).at,
    organizerEmail: raw.organizer?.email?.trim().toLowerCase() || null,
    organizerSelf: raw.organizer?.self === true,
    creatorEmail: raw.creator?.email?.trim().toLowerCase() || null,
    guestsCanModify: raw.guestsCanModify === true,
    continuation: continuationOf(raw.extendedProperties?.private),
    attendeeEmails: raw.attendeesOmitted || raw.attendees === undefined ? null : emails,
    optionalAttendeeEmails:
      raw.attendeesOmitted || raw.attendees === undefined
        ? null
        : (raw.attendees ?? [])
            .filter((a) => a.optional === true)
            .map((a) => a.email?.trim().toLowerCase())
            .filter((e): e is string => !!e),
  };
}

export async function classifyGoogleFailure(res: Response): Promise<GoogleReadError> {
  let reason = "";
  try {
    const body = (await res.clone().json()) as { error?: { errors?: { reason?: string }[] } };
    reason = body.error?.errors?.[0]?.reason ?? "";
  } catch {
    reason = "";
  }
  const message = `Google read failed (${res.status}${reason ? `: ${reason}` : ""})`;
  if (res.status === 404 || res.status === 410) return new GoogleReadError("not_found", message, res.status);
  if (res.status === 429 || /rateLimit|quotaExceeded|userRateLimit/i.test(reason)) {
    return new GoogleReadError("rate_limited", message, res.status);
  }
  if (res.status === 403) return new GoogleReadError("forbidden", message, res.status);
  return new GoogleReadError("failed", message, res.status);
}

async function tokenFor(linkId: string): Promise<string> {
  try {
    return await getValidAccessTokenForLink(linkId);
  } catch (err) {
    if (err instanceof GoogleLinkRevokedError) throw new GoogleReadError("revoked", err.message);
    throw new GoogleReadError("failed", err instanceof Error ? err.message : "token error");
  }
}

async function getJson<T>(url: string, token: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  } catch (err) {
    throw new GoogleReadError("failed", err instanceof Error ? err.message : "network error");
  }
  if (!res.ok) throw await classifyGoogleFailure(res);
  return (await res.json()) as T;
}

const API = "https://www.googleapis.com/calendar/v3/calendars";
const MAX_PAGES = 4;

type ListPage = { items?: RawEvent[]; nextPageToken?: string };

async function pagedEvents(url: URL, token: string): Promise<GoogleEventView[]> {
  const out: GoogleEventView[] = [];
  let pageToken: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    if (pageToken) url.searchParams.set("pageToken", pageToken);
    const data = await getJson<ListPage>(url.toString(), token);
    out.push(...(data.items ?? []).map(toGoogleEventView));
    pageToken = data.nextPageToken;
    if (!pageToken) return out;
  }
  throw new GoogleReadError("truncated", "Google returned more events than one read covers");
}

export async function readEventForLink(opts: {
  linkId: string;
  calendarId: string;
  eventId: string | null;
  iCalUID: string | null;
}): Promise<GoogleEventView> {
  const token = await tokenFor(opts.linkId);
  const cal = encodeURIComponent(opts.calendarId);
  if (opts.eventId) {
    try {
      const raw = await getJson<RawEvent>(
        `${API}/${cal}/events/${encodeURIComponent(opts.eventId)}?fields=${encodeURIComponent(EVENT_FIELDS)}`,
        token,
      );
      return toGoogleEventView(raw);
    } catch (err) {
      if (!(err instanceof GoogleReadError) || err.kind !== "not_found" || !opts.iCalUID) throw err;
    }
  }
  if (!opts.iCalUID) throw new GoogleReadError("not_found", "No event id to read");
  const url = new URL(`${API}/${cal}/events`);
  url.searchParams.set("iCalUID", opts.iCalUID);
  url.searchParams.set("showDeleted", "true");
  url.searchParams.set("fields", `items(${EVENT_FIELDS}),nextPageToken`);
  const found = await pagedEvents(url, token);
  const master = found.find((e) => !e.recurringEventId) ?? found[0];
  if (!master) throw new GoogleReadError("not_found", "No event with that iCalUID");
  return master;
}

export async function readInstancesForLink(opts: {
  linkId: string;
  calendarId: string;
  eventId: string;
  timeMin: Date;
  timeMax: Date;
}): Promise<GoogleEventView[]> {
  const token = await tokenFor(opts.linkId);
  const url = new URL(`${API}/${encodeURIComponent(opts.calendarId)}/events/${encodeURIComponent(opts.eventId)}/instances`);
  url.searchParams.set("timeMin", opts.timeMin.toISOString());
  url.searchParams.set("timeMax", opts.timeMax.toISOString());
  url.searchParams.set("showDeleted", "true");
  url.searchParams.set("maxResults", "250");
  url.searchParams.set("fields", `items(${EVENT_FIELDS}),nextPageToken`);
  return pagedEvents(url, token);
}

export async function readCalendarChanges(opts: {
  linkId: string;
  calendarId: string;
  updatedMin: Date;
}): Promise<GoogleEventView[]> {
  const token = await tokenFor(opts.linkId);
  const url = new URL(`${API}/${encodeURIComponent(opts.calendarId)}/events`);
  url.searchParams.set("updatedMin", opts.updatedMin.toISOString());
  url.searchParams.set("showDeleted", "true");
  url.searchParams.set("singleEvents", "false");
  url.searchParams.set("maxResults", "250");
  url.searchParams.set("fields", `items(${EVENT_FIELDS}),nextPageToken`);
  return pagedEvents(url, token);
}

export async function readCalendarAccessRole(opts: { linkId: string; calendarId: string }): Promise<string | null> {
  const token = await tokenFor(opts.linkId);
  const data = await getJson<{ accessRole?: string }>(
    `https://www.googleapis.com/calendar/v3/users/me/calendarList/${encodeURIComponent(opts.calendarId)}?fields=accessRole`,
    token,
  );
  return data.accessRole ?? null;
}
