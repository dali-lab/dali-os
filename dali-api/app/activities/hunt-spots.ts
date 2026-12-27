// Places on the site where a scavenger-hunt code can live. A code tied to a
// "hidden" spot always shows there; a "task" spot shows its code only once the
// server sees the member did the task (hunt-spots.server.ts). Client-safe.

export type HuntSpotKind = "hidden" | "task";

export const HUNT_SPOTS = [
  { key: "gallery-albums", kind: "hidden", label: "Gallery: albums view" },
  { key: "gallery-react", kind: "task", label: "Gallery: after reacting to a photo" },
  { key: "community-legend", kind: "hidden", label: "Community map: map key" },
  { key: "pixel-fridge", kind: "hidden", label: "Pixel lab: inspect the fridge" },
  { key: "pixel-lorie-note", kind: "task", label: "Pixel lab: after leaving Lorie a note" },
  {
    key: "calendar-checkin",
    kind: "task",
    label: "Calendar: after checking in to a meeting",
    target: "Meeting (id or link). Anyone marked here for it gets the code, whenever they checked in.",
  },
  { key: "calendar-classes", kind: "task", label: "Calendar settings: after adding a class" },
  { key: "timesheet-entry", kind: "task", label: "Timesheet: after logging hours with a role and note" },
  { key: "jobx-extension", kind: "task", label: "Timesheet: after connecting the JobX Chrome extension" },
  { key: "ask-dali", kind: "task", label: "Ask DALI: after asking a question" },
  { key: "profile-complete", kind: "task", label: "Profile: once their profile is 100% complete" },
  { key: "resources-hub", kind: "hidden", label: "Resources: inside a hub's header" },
  { key: "drive-star", kind: "task", label: "Drive: after starring something" },
  { key: "recording-start", kind: "task", label: "Meeting notes: after starting a recording" },
  { key: "email-inbox", kind: "task", label: "Email: after joining a shared inbox" },
  { key: "journeys-module", kind: "task", label: "Journeys: after finishing a module" },
] as const satisfies readonly { key: string; kind: HuntSpotKind; label: string; target?: string }[];

export type HuntSpotKey = (typeof HUNT_SPOTS)[number]["key"];

export function isHuntSpotKey(k: string): k is HuntSpotKey {
  return HUNT_SPOTS.some((s) => s.key === k);
}

export function huntSpotKind(k: HuntSpotKey): HuntSpotKind {
  return HUNT_SPOTS.find((s) => s.key === k)!.kind;
}

/** What a code on this spot can point at (a meeting), or null when it can't. */
export function huntSpotTarget(k: HuntSpotKey): string | null {
  const spot = HUNT_SPOTS.find((s) => s.key === k);
  return spot && "target" in spot ? spot.target : null;
}

/** Accepts a bare id or any link ending in one, e.g. /calendar/meeting/<id>. */
export function parseTargetId(input: string): string {
  const trimmed = input.trim();
  const last = trimmed.split(/[?#]/)[0].split("/").filter(Boolean).pop() ?? "";
  return /^[\w-]{6,64}$/.test(last) ? last : trimmed;
}

/** What the layout sends every page: which spots hold a code, never the codes. */
export type HuntOverlay = { spots: HuntSpotKey[] };

export function readHuntOverlay(overlay: unknown): HuntOverlay | null {
  if (!overlay || typeof overlay !== "object") return null;
  const spots = (overlay as { spots?: unknown }).spots;
  if (!Array.isArray(spots)) return null;
  return { spots: spots.filter((s): s is HuntSpotKey => typeof s === "string" && isHuntSpotKey(s)) };
}
