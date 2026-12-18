import React from "react";
import { getZonedYMD, zonedWallTimeUtc } from "~/lib/timezone";
import type { EventAttendeeDTO, EventBlock, TimeEntryDTO } from "~/calendar/lib/types";

// Hard-coded dark text that doesn't flip in dark mode (the dark-blue token does).
export const EVENT_TEXT = "text-[hsl(203_38%_18%)]";
export const EVENT_CORAL = `bg-accent-coral-light ${EVENT_TEXT}`;

// The "Add event" capsule. Light mode fills it
// with the shell accent, the same teal as the sidebar's notification count.
// Dark keeps the mockup's pill, a shade *darker* than the page: a black plate
// with light ink.
export const ADD_EVENT_BTN =
  "inline-flex items-center gap-2 rounded-full border border-transparent px-4 py-2 text-sm font-extrabold " +
  "bg-os-accent text-os-bg transition-[transform,background-color] hover:bg-os-accent-hover active:scale-[0.97] " +
  "dark:border-border dark:bg-black/40 dark:text-foreground dark:hover:bg-black/25";

// Classes-this-term blocks use the brand navy (every accent token is already
// claimed by blocks/meetings/roles). Dark enough to carry white ink, distinct
// from the coral/teal/green/pink/yellow the other layers use. Applied via the
// EventBlock.bgColor escape hatch, so text flips to a readable on-colour shade.
export const CLASS_BG = "#1E5779";

// Schedule-preview availability tint: interpolate from white (no one free) to a
// deep sage (everyone free) by `frac` (0..1). Lerping the color itself — not
// just opacity over a fixed light green — gives real contrast between the
// "few free" and "all free" ends. Deep end is a darkened accent-green
// (#A2D483) so it matches the brand palette while still reading clearly.
export const AVAIL_DEEP_GREEN: [number, number, number] = [92, 145, 72]; // #5C9148
export function availabilityTint(frac: number): string {
  const f = Math.max(0, Math.min(1, frac));
  const r = Math.round(255 + (AVAIL_DEEP_GREEN[0] - 255) * f);
  const g = Math.round(255 + (AVAIL_DEEP_GREEN[1] - 255) * f);
  const b = Math.round(255 + (AVAIL_DEEP_GREEN[2] - 255) * f);
  return `rgb(${r}, ${g}, ${b})`;
}

// Visible hour rows: the full day, midnight through 11pm (grid bottom edge is
// midnight). Every downstream bound derives from HOURS[0] / last+1.
export const HOURS = Array.from({ length: 24 }, (_, i) => i);
export const HOUR_PX = 54;
// When the grid scrolls internally it opens centred on this hour rather than
// pinned to a start hour: on a short window only a slice of the day is visible,
// and midday in the middle of it keeps morning and evening equally close. The
// rest of the 24h day stays reachable by scrolling up/down.
export const INITIAL_SCROLL_CENTER_HOUR = 12;
// Grid is snapped/subdivided into 15-minute cells.
export const SUBDIVISIONS_PER_HOUR = 4; // 60 / 15
export const SNAP_HOURS = 1 / SUBDIVISIONS_PER_HOUR; // 15 minutes as a fraction of an hour

export const DAY_KEYS = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];

export const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

// Dot colour per response, so the guest list scans by status without needing a
// badge on every row. Pending is a hollow ring — nothing to report yet.
export const ATTENDEE_DOT: Record<EventAttendeeDTO["status"], string> = {
  Accepted: "bg-os-green",
  Declined: "bg-os-red",
  Tentative: "bg-os-amber",
  Pending: "border border-muted-foreground/60",
};

// Long invite lists (a whole-lab event) would push the rest of the card out of
// reach, so collapse past this many and let the user expand.
export const GUESTS_COLLAPSED = 6;

// Hours outside your working hours get a calm, low-contrast solid tint (like
// Google/Outlook/Notion Calendar) rather than a heavy diagonal hatch — working
// hours read as clean white, off-hours are gently de-emphasized. Slate at ~6%
// so it sits subtly on both the light card and the dark os-shell.
export const OFFHOURS_STYLE: React.CSSProperties = {
  backgroundColor: "rgba(100,116,139,0.06)",
};

// datetime-local strings: "YYYY-MM-DDTHH:mm" in the user's local timezone.
export function durationMinutesBetween(startLocal: string, endLocal: string): number {
  if (!startLocal || !endLocal) return 30;
  const s = new Date(startLocal).getTime();
  const e = new Date(endLocal).getTime();
  if (isNaN(s) || isNaN(e) || e <= s) return 30;
  return Math.round((e - s) / 60_000);
}

// Format a Date as the "YYYY-MM-DDTHH:mm" string a datetime-local input expects,
// in the browser's local timezone (no UTC offset suffix).
export function toDatetimeLocal(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `T${pad(d.getHours())}:${pad(d.getMinutes())}`
  );
}

// Map a grid day column (UTC-midnight anchored, as the WeekGrid stores its days)
// + a fractional hour into the "YYYY-MM-DDTHH:mm" datetime-local string. Shared
// by the schedule grid and the availability drag-to-create handler.
export function dayHourToLocal(dayDateUtc: Date, hour: number): string {
  const y = dayDateUtc.getUTCFullYear();
  const m = dayDateUtc.getUTCMonth();
  const d = dayDateUtc.getUTCDate();
  const h = Math.floor(hour);
  const mins = Math.round((hour - h) * 60);
  return toDatetimeLocal(new Date(y, m, d, h, mins));
}

// Small fixed palette for coloring Timesheet blocks by role — accent-coral is
// reserved for "other calendars" context blocks, so it's excluded here.
// All four fills are light brand accents, so they take the same dark ink every
// other event block uses — white washed out on the green and pink, and
// `text-foreground` inverted to near-white on the yellow in dark mode.
export const ROLE_COLOR_PALETTE: { className: string; borderClassName: string; dot: string; hex: string }[] = [
  { className: `bg-accent-teal ${EVENT_TEXT}`, borderClassName: "border-accent-teal", dot: "var(--color-accent-teal)", hex: "#00ADAB" },
  { className: `bg-accent-green ${EVENT_TEXT}`, borderClassName: "border-accent-green", dot: "var(--color-accent-green)", hex: "#A2D483" },
  { className: `bg-accent-pink ${EVENT_TEXT}`, borderClassName: "border-accent-pink", dot: "var(--color-accent-pink)", hex: "#E68FBE" },
  { className: `bg-accent-yellow ${EVENT_TEXT}`, borderClassName: "border-accent-yellow", dot: "var(--color-accent-yellow)", hex: "#FFD461" },
];

// Deterministic hash of a role bucket key into the palette — stable across
// reloads/re-renders without needing to persist a color assignment anywhere.
export function roleColor(key: string): (typeof ROLE_COLOR_PALETTE)[number] {
  let hash = 0;
  for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) | 0;
  return ROLE_COLOR_PALETTE[Math.abs(hash) % ROLE_COLOR_PALETTE.length]!;
}

export const UNASSIGNED_ROLE_KEY = "unassigned";

export function timeEntryRoleKey(t: TimeEntryDTO): string {
  return t.assignmentType && t.roleRefId ? `${t.assignmentType}:${t.roleRefId}` : UNASSIGNED_ROLE_KEY;
}

// Payroll can't process an entry that doesn't say which role the hours go
// against or what the work was, and both are easy to end up without: a
// meeting-sourced entry is written with neither, and the drag-out form can be
// abandoned mid-fill. Returns the reason such an entry is incomplete (for the
// warning icon on its Timesheet block), or null when it's fine.
export function timeEntryIssue(t: TimeEntryDTO): string | null {
  const noRole = timeEntryRoleKey(t) === UNASSIGNED_ROLE_KEY;
  const noNote = !t.note || t.note.trim() === "";
  if (noRole && noNote) return "Missing a role and a note";
  if (noRole) return "Missing a role";
  if (noNote) return "Missing a note";
  return null;
}

// Pick dark or light ink for a solid fill by its perceived luminance, so
// custom event colors (which arrive as arbitrary hex — light Google "Banana"
// through dark "Blueberry") stay readable instead of always getting white text.
// Falls back to white for anything we can't parse as a hex color.
export function readableTextColor(bg: string): string {
  const rgb = parseHexRgb(bg);
  if (!rgb) return "#ffffff";
  // Rec. 601 luma; above ~0.6 the fill reads as light → switch to dark ink.
  const luma = (0.299 * rgb.r + 0.587 * rgb.g + 0.114 * rgb.b) / 255;
  return luma > 0.6 ? "#1e2733" : "#ffffff";
}

type Rgb = { r: number; g: number; b: number };

function parseHexRgb(bg: string): Rgb | null {
  const hex = bg.trim().replace(/^#/, "");
  const full = hex.length === 3 ? hex.replace(/(.)/g, "$1$1") : hex;
  if (full.length !== 6 || /[^0-9a-f]/i.test(full)) return null;
  return {
    r: parseInt(full.slice(0, 2), 16),
    g: parseInt(full.slice(2, 4), 16),
    b: parseInt(full.slice(4, 6), 16),
  };
}

function mixRgb(c: Rgb, toward: Rgb, t: number): string {
  const ch = (a: number, b: number) => Math.round(a + (b - a) * t);
  return `rgb(${ch(c.r, toward.r)} ${ch(c.g, toward.g)} ${ch(c.b, toward.b)})`;
}

// The dark ink solid blocks use, the light page, and the dark shell's plane —
// the three poles the pastel mixes toward (see .event-pastel in app.css).
const PASTEL_INK: Rgb = { r: 30, g: 39, b: 51 };
const PASTEL_PAGE: Rgb = { r: 255, g: 255, b: 255 };
const PASTEL_PLANE_DARK: Rgb = { r: 32, g: 33, b: 42 };

/** How to paint an event's coloured surface, in whichever view is drawing it.
 *  An invitation the viewer hasn't answered draws hollow — the event's colour
 *  moves to the border and the body goes transparent — instead of as a
 *  solid block. That's Google Calendar's convention, and it's what keeps a pile
 *  of unanswered holds distinguishable at a glance from the meetings you've
 *  actually committed to.
 *  The caller supplies the border *width* (a hairline on grid blocks and chips,
 *  Google-thin; a heavier ring on the agenda's tiny dot) because only the colour varies here — and because Tailwind
 *  can't generate a class name that was assembled at runtime, which is also why
 *  a non-hex event has to carry its outline colour as `borderClassName` rather
 *  than have one derived from its fill. */
export function eventSkin(block: EventBlock): {
  outlined: boolean;
  /** True when the block wears the pastel wash + left strip, which replaces
   *  the week grid's own inset left bar. */
  pastel: boolean;
  className: string;
  style: React.CSSProperties;
} {
  if (!block.unanswered) {
    const rgb = block.bgColor ? parseHexRgb(block.bgColor) : null;
    if (block.bgColor && rgb) {
      // Pastel body, full-strength left strip, colour-tinted ink. The values
      // ride CSS custom properties so the dark shell can flip the wash toward
      // its own plane (.event-pastel in app.css).
      return {
        outlined: false,
        pastel: true,
        className: `${block.className} event-pastel`,
        style: {
          "--event-pastel-edge": block.bgColor,
          "--event-pastel-bg": mixRgb(rgb, PASTEL_PAGE, 0.84),
          "--event-pastel-ink": mixRgb(rgb, PASTEL_INK, 0.62),
          "--event-pastel-bg-dark": mixRgb(rgb, PASTEL_PLANE_DARK, 0.72),
          "--event-pastel-ink-dark": mixRgb(rgb, PASTEL_PAGE, 0.72),
        } as React.CSSProperties,
      };
    }
    return {
      outlined: false,
      pastel: false,
      className: block.className,
      style: block.bgColor
        ? { backgroundColor: block.bgColor, color: readableTextColor(block.bgColor) }
        : {},
    };
  }
  return {
    outlined: true,
    pastel: false,
    // Ink comes from the theme rather than the event colour: the light end of
    // the palette (a Google "Banana", our own -light accents) is unreadable as
    // text on the page behind it, and the border carries the colour anyway.
    className: `bg-transparent text-foreground ${
      block.bgColor ? "" : (block.borderClassName ?? "border-border")
    }`,
    style: block.bgColor ? { borderColor: block.bgColor } : {},
  };
}

// Given a calendar day (any value whose UTC Y/M/D is the intended day — a
// plain "YYYY-MM-DD" input value, or a TimeEntry.date, both of which encode
// the picked day as UTC midnight) and a duration, returns a nominal
// [startHour, startHour+hours) range on that day in `timezone`. Used so a
// quick-add entry (no time-of-day picked) still places as a real block on
// the Timesheet week grid.
export function nominalDayRange(
  dateLike: string,
  hours: number,
  timezone: string,
  startHour = 9,
): { startIso: string; endIso: string } {
  const d = new Date(dateLike);
  const start = zonedWallTimeUtc(
    d.getUTCFullYear(),
    d.getUTCMonth() + 1,
    d.getUTCDate(),
    0,
    startHour * 60,
    timezone,
  );
  const end = new Date(start.getTime() + Math.max(hours, 0.25) * 3_600_000);
  return { startIso: start.toISOString(), endIso: end.toISOString() };
}

// Combine a "YYYY-MM-DD" day and a "HH:MM" wall-clock time into the real UTC
// instant for that moment in `timezone`, so a typed entry lands on the grid
// exactly where a dragged one would.
export function localDayTimeToIso(date: string, time: string, timezone: string): string | null {
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  if (!y || !m || !d || hh === undefined || mm === undefined) return null;
  if (!Number.isFinite(hh) || !Number.isFinite(mm)) return null;
  return zonedWallTimeUtc(y, m, d, hh, mm, timezone).toISOString();
}

export function todayDateInputValue(timezone: string): string {
  const { year, month, day } = getZonedYMD(new Date(), timezone);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function formatHour(h: number) {
  if (h === 12) return "12 PM";
  if (h === 0) return "12 AM";
  return h > 12 ? `${h - 12} PM` : `${h} AM`;
}

// Fractional hour → "9:15 AM" / "12:00 PM" style label for drag tooltips.
export function formatHourMinute(h: number) {
  const totalMin = Math.round(h * 60);
  const hour24 = Math.floor(totalMin / 60) % 24;
  const minute = totalMin % 60;
  const suffix = hour24 >= 12 ? "PM" : "AM";
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${hour12}:${String(minute).padStart(2, "0")} ${suffix}`;
}

export function formatBlockRange(startIso: string, endIso: string, timezone: string): string {
  const start = new Date(startIso);
  const end = new Date(endIso);
  const date = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(start);
  const t = (d: Date) =>
    new Intl.DateTimeFormat("en-US", { timeZone: timezone, hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
  return `${date} · ${t(start)} – ${t(end)}`;
}

// ── Overlap layout ─────────────────────────────────────────────────────────
// Without this, every block is positioned left-0/right-0 and overlapping events
// stack on top of each other (the later one hides the earlier). This packs a
// day's events into side-by-side columns, Google-Calendar style.

/** The minimal geometry the packer needs — a block's vertical extent in hours,
 *  including its buffer frame so a buffered meeting doesn't visually collide. */
export type LaneInput = { startHour: number; duration: number; bufferBefore?: number; bufferAfter?: number };

/** Horizontal placement as fractions of the column width (0..1). */
export type EventLane = { left: number; width: number };

const laneSpan = (e: LaneInput) => ({
  top: e.startHour - (e.bufferBefore ?? 0),
  bottom: e.startHour + e.duration + (e.bufferAfter ?? 0),
});

/** Column-pack a day's events so overlapping ones sit side by side instead of
 *  stacking. Events are grouped into collision clusters (a run of transitively
 *  overlapping blocks), greedily assigned to the first column they fit, then
 *  each expands rightward across columns no later event needs. Returns
 *  {left,width} fractions index-aligned to the input; a block with no overlap
 *  gets the full width ({0,1}). Touching edges (back-to-back) don't count as
 *  overlap, so consecutive meetings stay full width. */
export function computeEventLanes(events: LaneInput[]): EventLane[] {
  const n = events.length;
  const lanes: EventLane[] = new Array(n);
  if (n === 0) return lanes;

  const spans = events.map(laneSpan);
  const overlaps = (a: number, b: number) => spans[a].top < spans[b].bottom && spans[b].top < spans[a].bottom;

  // Pack in start order (longer first on ties) so a column's last-added event is
  // always its latest — checking only that last event is enough to place.
  const order = [...Array(n).keys()].sort((i, j) => spans[i].top - spans[j].top || spans[j].bottom - spans[i].bottom);

  let columns: number[][] = [];
  let clusterBottom = -Infinity;

  const flush = () => {
    const numCols = columns.length;
    for (let c = 0; c < numCols; c++) {
      for (const idx of columns[c]) {
        let colSpan = 1;
        for (let c2 = c + 1; c2 < numCols; c2++) {
          if (columns[c2].some((o) => overlaps(idx, o))) break;
          colSpan++;
        }
        lanes[idx] = { left: c / numCols, width: colSpan / numCols };
      }
    }
    columns = [];
  };

  for (const idx of order) {
    if (spans[idx].top >= clusterBottom) {
      flush();
      clusterBottom = -Infinity;
    }
    const col = columns.find((c) => !overlaps(idx, c[c.length - 1]));
    if (col) col.push(idx);
    else columns.push([idx]);
    clusterBottom = Math.max(clusterBottom, spans[idx].bottom);
  }
  flush();
  return lanes;
}

export function shiftWeekParam(weekStartIso: string, weeks: number): string {
  const d = new Date(weekStartIso);
  d.setUTCDate(d.getUTCDate() + weeks * 7);
  // YYYY-MM-DD is enough — the loader snaps to the Sunday of that week.
  return d.toISOString().slice(0, 10);
}
