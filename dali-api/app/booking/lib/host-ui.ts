import { slugify, SLUG_MIN } from "~/booking/lib/slug";
import { getZonedYMD } from "~/lib/timezone";
import { DURATION_STEP, MAX_DURATION } from "~/booking/lib/types";
import type {
  BookingAudienceName,
  BookingLinkKindName,
  BookingLocationKindName,
  BookingWindow,
  HostLinkInput,
  HostLinkView,
} from "~/booking/lib/types";

export const DEFAULT_GENERAL_LINK: HostLinkInput = {
  title: "General meeting",
  kind: "OneOnOne",
  durations: [15, 30],
  locationKind: "Meet",
};

export const KIND_LABEL: Record<BookingLinkKindName, string> = {
  OneOnOne: "One on one",
  OfficeHours: "Office hours",
};

export const AUDIENCE_LABEL: Record<BookingAudienceName, string> = {
  AnyoneWithLink: "Anyone with the link",
  MembersOnly: "DALI members only",
};

export const LOCATION_LABEL: Record<BookingLocationKindName, string> = {
  Meet: "Google Meet",
  InPerson: "In person",
  Phone: "Phone",
};

export const NOTICE_OPTIONS = [
  { value: 0, label: "None" },
  { value: 60, label: "1 hour" },
  { value: 240, label: "4 hours" },
  { value: 1440, label: "1 day" },
  { value: 2880, label: "2 days" },
  { value: 10080, label: "1 week" },
];
export const AHEAD_OPTIONS = [
  { value: 7, label: "1 week" },
  { value: 14, label: "2 weeks" },
  { value: 30, label: "30 days" },
  { value: 60, label: "60 days" },
  { value: 90, label: "90 days" },
  { value: 180, label: "180 days" },
];
export const BUFFER_OPTIONS = [
  { value: 0, label: "None" },
  { value: 5, label: "5 min" },
  { value: 10, label: "10 min" },
  { value: 15, label: "15 min" },
  { value: 30, label: "30 min" },
  { value: 60, label: "1 hour" },
];
export const DAILY_CAP_OPTIONS = [
  { value: 0, label: "No limit" },
  ...Array.from({ length: 10 }, (_, i) => ({ value: i + 1, label: String(i + 1) })),
];

export function withCurrent(options: { value: number; label: string }[], current: number, label: string) {
  return options.some((o) => o.value === current) ? options : [...options, { value: current, label }].sort((a, b) => a.value - b.value);
}

export function joinList(items: string[]): string {
  if (items.length <= 1) return items.join("");
  if (items.length === 2) return `${items[0]} or ${items[1]}`;
  return `${items.slice(0, -1).join(", ")} or ${items[items.length - 1]}`;
}

const DAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];
export const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export const DAY_OPTIONS = DAY_ORDER.map((d) => ({
  value: String(d),
  label: DAY_NAMES[d],
}));

export function mergeWindows(windows: BookingWindow[]): BookingWindow[] {
  const sorted = windows
    .filter((w) => w.endMinute > w.startMinute)
    .sort((a, b) => a.dayOfWeek - b.dayOfWeek || a.startMinute - b.startMinute);
  const out: BookingWindow[] = [];
  for (const w of sorted) {
    const last = out[out.length - 1];
    if (last && last.dayOfWeek === w.dayOfWeek && w.startMinute <= last.endMinute) {
      last.endMinute = Math.max(last.endMinute, w.endMinute);
    } else {
      out.push({ ...w });
    }
  }
  return out;
}

export function nextWeekStartIso(now: Date, timezone: string): string {
  const { year, month, day } = getZonedYMD(now, timezone);
  const today = Date.UTC(year, month - 1, day);
  const daysToSunday = 7 - new Date(today).getUTCDay();
  return new Date(today + daysToSunday * 86_400_000).toISOString();
}

export function minuteLabel(minute: number): string {
  const h = Math.floor(minute / 60) % 24;
  const m = minute % 60;
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h >= 12 && minute < 1440 ? "PM" : "AM"}`;
}

export function minuteToTime(minute: number): string {
  const m = Math.min(minute, 1439);
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

export function timeToMinute(time: string, fallback: number): number {
  const p = /^(\d{1,2}):(\d{2})$/.exec(time);
  return p ? Number(p[1]) * 60 + Number(p[2]) : fallback;
}

function dayRuns(days: number[]): string {
  const idx = DAY_ORDER.map((d) => days.includes(d));
  const runs: string[] = [];
  let i = 0;
  while (i < idx.length) {
    if (!idx[i]) {
      i += 1;
      continue;
    }
    let j = i;
    while (j + 1 < idx.length && idx[j + 1]) j += 1;
    const first = DAY_SHORT[DAY_ORDER[i]];
    const last = DAY_SHORT[DAY_ORDER[j]];
    if (j - i >= 2) runs.push(`${first} to ${last}`);
    else for (let k = i; k <= j; k++) runs.push(DAY_SHORT[DAY_ORDER[k]]);
    i = j + 1;
  }
  return runs.join(", ");
}

export function summarizeWindows(
  rows: { dayOfWeek: number; startMinute: number; endMinute: number; enabled?: boolean }[],
  zone = "",
): string {
  const groups = new Map<string, number[]>();
  for (const r of rows) {
    if (r.enabled === false) continue;
    const key = `${r.startMinute}-${r.endMinute}`;
    groups.set(key, [...(groups.get(key) ?? []), r.dayOfWeek]);
  }
  if (groups.size === 0) return "No hours set";
  const parts = [...groups.entries()].map(([key, days]) => {
    const [start, end] = key.split("-").map(Number);
    return `${dayRuns(days)}, ${minuteLabel(start)} to ${minuteLabel(end)}`;
  });
  return `${parts.join("; ")}${zone ? ` ${zone}` : ""}`;
}

export function durationsLabel(durations: number[]): string {
  return `${joinList(durations.map(String))} min`;
}

export function kindSummary(
  link: Pick<HostLinkView, "kind" | "durations" | "seats" | "locationKind" | "locationText" | "useWorkingHours" | "windows">,
): string {
  const parts: string[] = [KIND_LABEL[link.kind]];
  if (link.kind === "OfficeHours") parts.push(`${link.seats} seat${link.seats === 1 ? "" : "s"}`);
  parts.push(durationsLabel(link.durations));
  parts.push(LOCATION_LABEL[link.locationKind]);
  if (link.kind === "OfficeHours" && !link.useWorkingHours && link.windows.length > 0) {
    parts.push(summarizeWindows(link.windows));
  }
  return parts.join(" · ");
}

export function upcomingLabel(count: number): string {
  return count === 0 ? "No upcoming" : `${count} upcoming`;
}

export const bookingPath = (handle: string, slug?: string) => `/book/${handle}${slug ? `/${slug}` : ""}`;

export type LinkDraft = {
  kind: BookingLinkKindName;
  title: string;
  slug: string;
  slugTouched: boolean;
  description: string;
  durations: number[];
  seats: number;
  locationKind: BookingLocationKindName;
  locationText: string;
  useWorkingHours: boolean;
  windows: BookingWindow[];
  minNoticeMin: number;
  maxDaysAhead: number;
  bufferMin: number;
  dailyCap: number;
  audience: BookingAudienceName;
  listed: boolean;
};

export const EMPTY_DRAFT: LinkDraft = {
  kind: "OneOnOne",
  title: "",
  slug: "",
  slugTouched: false,
  description: "",
  durations: [30],
  seats: 4,
  locationKind: "Meet",
  locationText: "",
  useWorkingHours: true,
  windows: [],
  minNoticeMin: 1440,
  maxDaysAhead: 60,
  bufferMin: 15,
  dailyCap: 0,
  audience: "AnyoneWithLink",
  listed: false,
};

export function draftFromLink(link: HostLinkView): LinkDraft {
  return {
    kind: link.kind,
    title: link.title,
    slug: link.slug,
    slugTouched: true,
    description: link.description ?? "",
    durations: [...link.durations].sort((a, b) => a - b),
    seats: link.seats,
    locationKind: link.locationKind,
    locationText: link.locationText ?? "",
    useWorkingHours: link.useWorkingHours,
    windows: link.windows,
    minNoticeMin: link.minNoticeMin,
    maxDaysAhead: link.maxDaysAhead,
    bufferMin: link.bufferMin,
    dailyCap: link.dailyCap ?? 0,
    audience: link.audience,
    listed: link.listed,
  };
}

export function effectiveSlug(draft: Pick<LinkDraft, "slug" | "slugTouched" | "title">): string {
  return draft.slugTouched ? draft.slug : slugify(draft.title);
}

export function draftToInput(draft: LinkDraft): HostLinkInput {
  const slug = effectiveSlug(draft);
  return {
    title: draft.title.trim(),
    ...(slug.length >= SLUG_MIN ? { slug } : {}),
    description: draft.description.trim() || null,
    kind: draft.kind,
    durations: [...draft.durations].sort((a, b) => a - b),
    seats: draft.kind === "OfficeHours" ? draft.seats : 1,
    locationKind: draft.locationKind,
    locationText: draft.locationKind === "Meet" ? null : draft.locationText.trim() || null,
    useWorkingHours: draft.useWorkingHours,
    windows: draft.windows,
    minNoticeMin: draft.minNoticeMin,
    maxDaysAhead: draft.maxDaysAhead,
    bufferMin: draft.bufferMin,
    dailyCap: draft.dailyCap > 0 ? draft.dailyCap : null,
    audience: draft.audience,
    listed: draft.listed,
  };
}

const COMPARED: (keyof LinkDraft)[] = [
  "kind",
  "title",
  "description",
  "seats",
  "locationKind",
  "locationText",
  "useWorkingHours",
  "minNoticeMin",
  "maxDaysAhead",
  "bufferMin",
  "dailyCap",
  "audience",
  "listed",
];

export function changedCount(draft: LinkDraft, base: LinkDraft): number {
  let n = COMPARED.filter((k) => draft[k] !== base[k]).length;
  if (effectiveSlug(draft) !== effectiveSlug(base)) n += 1;
  if (draft.durations.join() !== base.durations.join()) n += 1;
  if (JSON.stringify(draft.windows) !== JSON.stringify(base.windows)) n += 1;
  return n;
}

export type FieldFailure = { field: string; error: string };

export function failureMessage(failure: FieldFailure): string {
  if (failure.field === "slug") {
    switch (failure.error) {
      case "slug_taken":
        return "You already have a link with this address. Try another.";
      case "too_short":
        return "The address needs at least 2 characters.";
      case "too_long":
        return "The address can be at most 48 characters.";
      case "reserved":
        return "That word is reserved. Try another address.";
      default:
        return "The address can use lowercase letters, numbers and single hyphens.";
    }
  }
  if (failure.field === "title") return "The link needs a title.";
  if (failure.field === "windows") return "Custom hours need at least one weekly window.";
  if (failure.field === "durations") return "Pick at least one length.";
  if (failure.field === "seats") return "Seats can be from 1 to 50.";
  return "Something in this link is not valid.";
}

export function parseCustomDuration(text: string): number | null {
  if (!/^\d+$/.test(text.trim())) return null;
  const n = Number(text.trim());
  return n >= DURATION_STEP && n <= MAX_DURATION && n % DURATION_STEP === 0 ? n : null;
}

export function toggleDuration(durations: number[], value: number): number[] {
  return durations.includes(value) ? durations.filter((d) => d !== value) : [...durations, value].sort((a, b) => a - b);
}

export type BookingRow = {
  key: string;
  start: string;
  end: string;
  linkId: string;
  linkTitle: string;
  meetingId: string | null;
  guests: { name: string; email: string }[];
  seats: number | null;
};

export function groupBookings(
  bookings: {
    id: string;
    linkId: string;
    linkTitle: string;
    start: string;
    end: string;
    guestName: string;
    guestEmail: string;
    scheduledMeetingId: string | null;
  }[],
  links: Pick<HostLinkView, "id" | "kind" | "seats">[],
): BookingRow[] {
  const byLink = new Map(links.map((l) => [l.id, l]));
  const rows = new Map<string, BookingRow>();
  for (const b of bookings) {
    const link = byLink.get(b.linkId);
    const officeHours = link?.kind === "OfficeHours";
    const key = officeHours ? `${b.linkId}@${b.start}` : b.id;
    const row = rows.get(key) ?? {
      key,
      start: b.start,
      end: b.end,
      linkId: b.linkId,
      linkTitle: b.linkTitle,
      meetingId: b.scheduledMeetingId,
      guests: [],
      seats: officeHours ? (link?.seats ?? null) : null,
    };
    row.guests.push({ name: b.guestName, email: b.guestEmail });
    rows.set(key, row);
  }
  return [...rows.values()].sort((a, b) => a.start.localeCompare(b.start));
}

export type PreviewDay = { day: number; open: boolean } | null;

const dayNumber = (y: number, m: number, d: number) => Math.floor(Date.UTC(y, m, d) / 86_400_000);

export function previewMonth(args: {
  year: number;
  month: number;
  today: string;
  openWeekdays: ReadonlySet<number>;
  minNoticeMin: number;
  maxDaysAhead: number;
}): PreviewDay[][] {
  const [ty, tm, td] = args.today.split("-").map(Number);
  const todayNum = dayNumber(ty, tm - 1, td);
  const first = Math.floor(args.minNoticeMin / 1440);
  const first0 = new Date(Date.UTC(args.year, args.month, 1)).getUTCDay();
  const length = new Date(Date.UTC(args.year, args.month + 1, 0)).getUTCDate();
  const cells: PreviewDay[] = Array.from({ length: first0 }, () => null);
  for (let d = 1; d <= length; d++) {
    const n = dayNumber(args.year, args.month, d);
    const weekday = new Date(Date.UTC(args.year, args.month, d)).getUTCDay();
    cells.push({
      day: d,
      open: args.openWeekdays.has(weekday) && n >= todayNum + first && n <= todayNum + args.maxDaysAhead,
    });
  }
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks: PreviewDay[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

export function openWeekdaysOf(draft: Pick<LinkDraft, "useWorkingHours" | "windows">, workingDays: number[]): Set<number> {
  return new Set(draft.useWorkingHours ? workingDays : draft.windows.map((w) => w.dayOfWeek));
}
