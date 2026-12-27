// Client-safe term-filter vocabulary. Kept separate from ~/lib/terms (which
// imports Prisma via resolveTermFilter) so client components like TermPicker
// can use the sentinel/type without dragging the Prisma client — and its
// node:url dependency — into the browser bundle.

// Sentinel used by the term-filter dropdown for the "All terms" choice. Kept
// here so loaders and the TermPicker component agree on the wire value.
export const ALL_TERMS = "all" as const;

// Sentinel for the "Current & upcoming" scope: the current term plus every
// future term (history hidden). The default view for forward-planning surfaces
// (partner applications, education management) where current-only would hide
// terms people are actively planning and "all" would bury them in history.
// resolveTermFilter expands it to the matching term-id set.
export const UPCOMING = "upcoming" as const;

// `isCurrent` marks the term currentTerm() resolves to. `hint` is a grey word at
// the end of the row, like "12 of 20".
export type TermOption = { id: string; code: string; isCurrent?: boolean; hint?: string };

export type TermChoice = { value: string; label: string; code?: string; detail?: string; hint?: string };

/**
 * The rows of every term list: "26S Spring 2026 Current", newest first. `label`
 * is what a trigger or a filter chip shows: "26S (current)". People outside the
 * lab get `fullNames`.
 */
export function termChoices(
  terms: TermOption[],
  {
    includeAll = true,
    includeUpcoming = false,
    fullNames = false,
  }: { includeAll?: boolean; includeUpcoming?: boolean; fullNames?: boolean } = {},
): TermChoice[] {
  return [
    ...(includeUpcoming ? [{ value: UPCOMING, label: "Current & upcoming" }] : []),
    ...(includeAll ? [{ value: ALL_TERMS, label: "All terms" }] : []),
    ...[...terms]
      .sort((a, b) => termRank(b.code) - termRank(a.code))
      .map((t) => {
        const hint = t.isCurrent ? "Current" : t.hint;
        if (fullNames) return { value: t.id, label: termName(t.code), ...(hint && { hint }) };
        return {
          value: t.id,
          label: t.isCurrent ? `${t.code} (current)` : t.code,
          code: t.code,
          detail: termName(t.code),
          ...(hint && { hint }),
        };
      }),
  ];
}

export type CycleOption = { id: string; name: string; hint?: string };

/** "Fall 2026" -> "26F". A cycle with a name of its own keeps it. */
export function cycleLabel(name: string): string {
  const m = /^(Winter|Spring|Summer|Fall) 20(\d{2})$/.exec(name.trim());
  if (!m) return name;
  return `${m[2]}${Object.keys(SEASON_NAMES).find((k) => SEASON_NAMES[k] === m[1])}`;
}

/** The rows of a hiring cycle list, "26F Fall 2026", newest first. An "All cycles" row leads and cycles with names of their own follow. */
export function cycleChoices(cycles: CycleOption[]): TermChoice[] {
  const rank = (c: CycleOption) => (c.id === ALL_TERMS ? Infinity : termRank(cycleLabel(c.name)));
  return [...cycles].sort((a, b) => (rank(a) < rank(b) ? 1 : rank(a) > rank(b) ? -1 : 0)).map((c) => {
    const label = cycleLabel(c.name);
    return { value: c.id, label, ...(label !== c.name && { code: label, detail: c.name }), ...(c.hint && { hint: c.hint }) };
  });
}

export const SEASON_NAMES: Record<string, string> = {
  W: "Winter",
  S: "Spring",
  X: "Summer",
  F: "Fall",
};

const TERM_CODE = /^(\d{2})([WSXF])$/;

/** "26S" -> "Spring 2026". */
export function termName(code: string): string {
  const m = TERM_CODE.exec(code);
  return m ? `${SEASON_NAMES[m[2]!]} 20${m[1]}` : code;
}

function termRank(code: string): number {
  const m = TERM_CODE.exec(code);
  return m ? Number(m[1]) * 4 + Object.keys(SEASON_NAMES).indexOf(m[2]!) : -1;
}

// Dartmouth term seasons in academic order within a year: Winter, Spring,
// Summer (X), Fall. The term after Fall rolls into the next year's Winter.
const TERM_SEASON_ORDER = ["W", "S", "X", "F"] as const;

// The term code immediately following `code` — e.g. "26S" → "26X", "26F" → "27W".
// Pure string arithmetic: it does NOT require the next Term row to exist, so the
// {{upcomingTerm}} signing variable resolves even before that term is seeded.
// Returns "" for an unrecognized code so callers fall back to a blank value.
export function nextTermCode(code: string): string {
  const match = /^(\d{2})([WSXF])$/.exec(code.trim().toUpperCase());
  if (!match) return "";
  const [, yy, season] = match;
  const idx = TERM_SEASON_ORDER.indexOf(season as (typeof TERM_SEASON_ORDER)[number]);
  if (idx === TERM_SEASON_ORDER.length - 1) {
    return `${String((Number(yy) + 1) % 100).padStart(2, "0")}W`;
  }
  return `${yy}${TERM_SEASON_ORDER[idx + 1]}`;
}

// Dartmouth registrar term codes are YYYYMM, where MM is the term's start month:
// Winter=01, Spring=03, Summer(X)=06, Fall=09. Winter shares the calendar year
// (26W ↔ 202601), so there is no academic-year off-by-one.
type Season = (typeof TERM_SEASON_ORDER)[number];
const DARTMOUTH_SEASON_MONTH: Record<Season, string> = { W: "01", S: "03", X: "06", F: "09" };
const DARTMOUTH_MONTH_SEASON: Record<string, Season> = { "01": "W", "03": "S", "06": "X", "09": "F" };

// "26F" -> "202609". Returns "" for an unrecognized DALI term code.
export function dartmouthTermCode(code: string): string {
  const match = /^(\d{2})([WSXF])$/.exec(code.trim().toUpperCase());
  if (!match) return "";
  const [, yy, season] = match;
  return `20${yy}${DARTMOUTH_SEASON_MONTH[season as Season]}`;
}

// Map a calendar date to the DALI term code (YYS) whose season it falls in.
// Season by month: Winter (Dec-Feb), Spring (Mar-May), Summer/X (Jun-Aug),
// Fall (Sep-Nov). December rolls into the next year's Winter (Dec 2023 -> "24W").
// UTC-based so a server in any zone derives the same term. Used for the wallet
// pass "member since" term from a member's onboarding date.
export function dateToTermCode(date: Date): string {
  const month = date.getUTCMonth(); // 0-11
  let year = date.getUTCFullYear();
  let season: Season;
  if (month === 11) {
    season = "W";
    year += 1;
  } else if (month <= 1) {
    season = "W";
  } else if (month <= 4) {
    season = "S";
  } else if (month <= 7) {
    season = "X";
  } else {
    season = "F";
  }
  return `${String(year % 100).padStart(2, "0")}${season}`;
}

// "202609" -> "26F". Returns "" if the code isn't a 20YY Dartmouth term month.
export function daliTermCodeFromDartmouth(code: string): string {
  const match = /^20(\d{2})(\d{2})$/.exec(code.trim());
  if (!match) return "";
  const [, yy, month] = match;
  const season = DARTMOUTH_MONTH_SEASON[month];
  return season ? `${yy}${season}` : "";
}

// The Dartmouth break/interim leading INTO a term of the given season — how the
// mentorship hub names "now" when the lab is between terms. Written to read
// mid-sentence ("It's currently Winterim." / "It's currently spring break.").
// Keyed by the upcoming term's season because that's the break's destination:
// the long December gap before Winter is Winterim, the March gap before Spring
// is spring break, and so on.
export function interimLabel(upcomingSeason: Season): string {
  switch (upcomingSeason) {
    case "W":
      return "Winterim";
    case "S":
      return "spring break";
    case "X":
      return "summer interim";
    case "F":
      return "fall interim";
  }
}
