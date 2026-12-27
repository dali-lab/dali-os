// Dev-only fake Google Calendar data, so the calendar UI has events to draw
// when no real Google account is linked (local/test databases). Gated off in
// production regardless of the env flag.

export const FAKE_GCAL_TOKEN = "fake-gcal-token";

export function fakeGcalEnabled(): boolean {
  return process.env.FAKE_GCAL === "1" && process.env.NODE_ENV !== "production";
}

export interface FakeCalendarListEntry {
  id: string;
  summary: string;
  primary?: boolean;
  backgroundColor?: string;
  accessRole?: string;
}

interface FakeGoogleEvent {
  id: string;
  iCalUID: string;
  summary: string;
  description?: string;
  location?: string;
  status: string;
  transparency?: string;
  start: { dateTime?: string; date?: string };
  end: { dateTime?: string; date?: string };
  htmlLink: string;
  hangoutLink?: string;
  organizer?: { email?: string; displayName?: string; self?: boolean };
  attendees?: {
    email?: string;
    displayName?: string;
    self?: boolean;
    organizer?: boolean;
    optional?: boolean;
    responseStatus?: string;
  }[];
}

function fnv1a(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function makeRng(seed: number): () => number {
  let s = seed || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

// Survives Vite dev-server module reloads; FAKE_GCAL data is per-process anyway.
const colorOverrides: Map<string, string> = ((globalThis as Record<string, unknown>).__fakeGcalColorOverrides ??=
  new Map<string, string>()) as Map<string, string>;

export function setFakeCalendarColor(calendarId: string, color: string): void {
  colorOverrides.set(calendarId, color);
}

const GOOGLE_CALENDAR_COLORS = [
  "#7986cb",
  "#33b679",
  "#8e24aa",
  "#e67c73",
  "#f6bf26",
  "#f4511e",
  "#039be5",
  "#616161",
  "#3f51b5",
  "#0b8043",
];

export function fakeCalendarList(externalEmail: string): FakeCalendarListEntry[] {
  const h = fnv1a(externalEmail);
  return [
    {
      id: externalEmail,
      summary: externalEmail,
      primary: true,
      backgroundColor:
        colorOverrides.get(externalEmail) ?? GOOGLE_CALENDAR_COLORS[h % GOOGLE_CALENDAR_COLORS.length],
      accessRole: "owner",
    },
    {
      id: `projects.${externalEmail}`,
      summary: "Projects",
      backgroundColor:
        colorOverrides.get(`projects.${externalEmail}`) ??
        GOOGLE_CALENDAR_COLORS[(h + 3) % GOOGLE_CALENDAR_COLORS.length],
      accessRole: "writer",
    },
  ];
}

const TEAMMATES = [
  { displayName: "Avery Chen", email: "avery.chen.fake@example.com" },
  { displayName: "Jordan Reyes", email: "jordan.reyes.fake@example.com" },
  { displayName: "Sam Okafor", email: "sam.okafor.fake@example.com" },
  { displayName: "Priya Natarajan", email: "priya.natarajan.fake@example.com" },
  { displayName: "Leo Martinez", email: "leo.martinez.fake@example.com" },
];

const TITLES = [
  "Project standup",
  "Design crit",
  "Partner sync",
  "Sprint planning",
  "User testing session",
  "1:1 with mentor",
  "Core check-in",
  "Dev pairing",
  "Research review",
  "Office hours",
];

const LOCATIONS = ["DALI Lab", "ECSC 005", "Baker-Berry 178", "Zoom", "Sudikoff 115", ""];

const RESPONSES = ["accepted", "accepted", "tentative", "needsAction"];

// All times are built in US Eastern winter time (UTC-5): good enough for a
// test calendar that only needs plausible working-hours events.
const ET_OFFSET_H = 5;

function primaryEmailFor(calendarId: string): string | null {
  const id = calendarId.startsWith("projects.") ? calendarId.slice("projects.".length) : calendarId;
  return id.includes("@") ? id : null;
}

function timed(dayUtcMidnight: number, hourEt: number, minutes: number, durationMin: number) {
  const start = new Date(dayUtcMidnight + (hourEt + ET_OFFSET_H) * 3_600_000 + minutes * 60_000);
  const end = new Date(start.getTime() + durationMin * 60_000);
  return { start, end };
}

function eventsForDay(calendarId: string, dayUtcMidnight: number): FakeGoogleEvent[] {
  const day = new Date(dayUtcMidnight);
  const ymd = day.toISOString().slice(0, 10);
  const rng = makeRng(fnv1a(`${calendarId}:${ymd}`));
  const dow = day.getUTCDay();
  const selfEmail = primaryEmailFor(calendarId);
  const isProjects = calendarId.startsWith("projects.");
  const out: FakeGoogleEvent[] = [];
  let n = 0;

  const make = (
    title: string,
    hourEt: number,
    minutes: number,
    durationMin: number,
    opts: Partial<FakeGoogleEvent> = {},
  ): FakeGoogleEvent => {
    const { start, end } = timed(dayUtcMidnight, hourEt, minutes, durationMin);
    const id = `fake-${fnv1a(calendarId)}-${ymd}-${n++}`;
    return {
      id,
      iCalUID: `${id}@fake.example.com`,
      summary: title,
      status: "confirmed",
      start: { dateTime: start.toISOString() },
      end: { dateTime: end.toISOString() },
      htmlLink: `https://calendar.example.com/event/${id}`,
      ...opts,
    };
  };

  const withPeople = (ev: FakeGoogleEvent, organizedBySelf: boolean): FakeGoogleEvent => {
    if (!selfEmail) return ev;
    const count = 1 + Math.floor(rng() * 3);
    const offset = Math.floor(rng() * TEAMMATES.length);
    const others = Array.from({ length: count }, (_, i) => TEAMMATES[(offset + i) % TEAMMATES.length]);
    const organizer = organizedBySelf ? { email: selfEmail, self: true } : { ...others[0], self: false };
    return {
      ...ev,
      organizer,
      attendees: [
        {
          email: selfEmail,
          self: true,
          organizer: organizedBySelf,
          responseStatus: organizedBySelf ? "accepted" : RESPONSES[Math.floor(rng() * RESPONSES.length)],
        },
        ...others.map((t) => ({
          ...t,
          responseStatus: RESPONSES[Math.floor(rng() * RESPONSES.length)],
        })),
      ],
    };
  };

  if (dow === 0 || dow === 6) {
    if (rng() < 0.25) {
      out.push(make("Weekend hack session", 13, 0, 120, { location: "DALI Lab" }));
    }
    return out;
  }

  if (!isProjects) {
    const standupHour = 9 + (fnv1a(calendarId) % 2);
    out.push(withPeople(make("Team standup", standupHour, 15, 15, { location: "DALI Lab" }), false));
  }

  const extra = 1 + Math.floor(rng() * 3);
  const hours = [10, 11, 13, 14, 15, 16, 17];
  const used = new Set<number>();
  for (let i = 0; i < extra; i++) {
    const hour = hours[Math.floor(rng() * hours.length)];
    if (used.has(hour)) continue;
    used.add(hour);
    const title = TITLES[Math.floor(rng() * TITLES.length)];
    const location = LOCATIONS[Math.floor(rng() * LOCATIONS.length)] || undefined;
    const durationMin = [30, 45, 60, 90][Math.floor(rng() * 4)];
    let ev = make(title, hour, rng() < 0.5 ? 0 : 30, durationMin, { location });
    if (rng() < 0.4) ev = { ...ev, hangoutLink: `https://meet.example.com/${ev.id}` };
    if (rng() < 0.15) ev = { ...ev, description: "Agenda: review progress, decide next steps." };
    ev = withPeople(ev, rng() < 0.5);
    out.push(ev);
  }

  if (!isProjects && rng() < 0.2) {
    out.push(make("Focus time", 8, 0, 60, { transparency: "transparent" }));
  }

  if (!isProjects && dow === 1 && rng() < 0.3) {
    const next = new Date(dayUtcMidnight + 86_400_000).toISOString().slice(0, 10);
    const id = `fake-${fnv1a(calendarId)}-${ymd}-allday`;
    out.push({
      id,
      iCalUID: `${id}@fake.example.com`,
      summary: "Sprint demo week",
      status: "confirmed",
      start: { date: ymd },
      end: { date: next },
      htmlLink: `https://calendar.example.com/event/${id}`,
    });
  }

  return out;
}

export function fakeEventPages(calendarId: string, params: URLSearchParams): FakeGoogleEvent[] {
  const timeMin = params.get("timeMin");
  const timeMax = params.get("timeMax");
  if (!timeMin || !timeMax) return [];
  const min = Date.parse(timeMin);
  const max = Date.parse(timeMax);
  if (isNaN(min) || isNaN(max) || max <= min) return [];

  const firstDay = Math.floor(min / 86_400_000) * 86_400_000;
  const events: FakeGoogleEvent[] = [];
  for (let day = firstDay; day < max; day += 86_400_000) {
    events.push(...eventsForDay(calendarId, day));
  }

  const q = params.get("q")?.trim().toLowerCase();
  const startMs = (e: FakeGoogleEvent) =>
    Date.parse(e.start.dateTime ?? `${e.start.date}T00:00:00.000Z`);
  const endMs = (e: FakeGoogleEvent) => Date.parse(e.end.dateTime ?? `${e.end.date}T00:00:00.000Z`);
  return events
    .filter((e) => endMs(e) > min && startMs(e) < max)
    .filter(
      (e) =>
        !q ||
        [e.summary, e.description, e.location].some((t) => t?.toLowerCase().includes(q)),
    )
    .sort((a, b) => startMs(a) - startMs(b));
}

/** One fake event by its id, for the single-event reads (events.get) the
 *  track-event path makes. The date inside the id names its generation day. */
export function fakeEventById(calendarId: string, eventId: string): FakeGoogleEvent | null {
  const m = eventId.match(/^fake-\d+-(\d{4})-(\d{2})-(\d{2})-/);
  if (!m) return null;
  const day = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return eventsForDay(calendarId, day).find((e) => e.id === eventId) ?? null;
}
