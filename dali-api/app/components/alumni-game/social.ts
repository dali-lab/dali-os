import type { NpcId } from "./lab-data";
export type GestureKey = "handshake" | "highfive" | "hug" | "dance";

export type Gesture = {
  key: GestureKey;
  label: string;
  // Needs another person: the actor walks up to them first.
  together: boolean;
  // What the other person sees in the lab, with {name} for the actor.
  received: string;
  // Lines Tim or Lorie answer with.
  npcReplies: string[];
};

export const GESTURES: readonly Gesture[] = [
  {
    key: "handshake",
    label: "Shake hands",
    together: true,
    received: "{name} shook your hand",
    npcReplies: ["firm handshake. respect", "pleasure as always"],
  },
  {
    key: "highfive",
    label: "High five",
    together: true,
    received: "{name} high-fived you",
    npcReplies: ["up top!", "nailed it"],
  },
  {
    key: "hug",
    label: "Hug",
    together: true,
    received: "{name} hugged you",
    npcReplies: ["aww, missed you too", "group hug next time"],
  },
  {
    key: "dance",
    label: "Dance",
    together: false,
    received: "{name} is dancing with you",
    npcReplies: ["i only know one move", "this is my jam"],
  },
];

export const EMOTE_MS = 2600;
// How long a gesture rides along in heartbeats so everyone polling sees it once.
export const EMOTE_BROADCAST_MS = 3000;

export function gesture(key: unknown): Gesture | undefined {
  return GESTURES.find((g) => g.key === key);
}

export type Emote = { id: string; kind: GestureKey; target?: string };

export function parseEmote(raw: unknown): Emote | null {
  if (!raw || typeof raw !== "object") return null;
  const { id, kind, target } = raw as Record<string, unknown>;
  if (typeof id !== "string" || id.length === 0 || id.length > 40 || !gesture(kind)) return null;
  if (target !== undefined && (typeof target !== "string" || target.length === 0 || target.length > 64)) return null;
  return { id, kind: kind as GestureKey, ...(typeof target === "string" ? { target } : {}) };
}

export function receivedLine(g: Gesture, name: string): string {
  return g.received.replace("{name}", name || "Someone");
}

export type SocialTarget =
  | { kind: "npc"; id: NpcId; name: string }
  | { kind: "player"; id: string; name: string }
  | { kind: "self"; id: string; name: string };

export type SocialAction =
  | { key: "talk" }
  | { key: "gesture"; gesture: GestureKey }
  | { key: "board" }
  | { key: "follow" };

export function actionLabel(a: SocialAction, target: SocialTarget): string {
  if (a.key === "talk") return "Talk";
  if (a.key === "follow") return "Follow";
  if (a.key === "board") return target.kind === "self" ? "My board" : "Leave a note";
  return gesture(a.gesture)!.label;
}

// Who a board belongs to: an alum's user id, or "npc:<id>" for a lab character.
export function boardKeyFor(target: SocialTarget, userId: string): string {
  if (target.kind === "self") return userId;
  return target.kind === "npc" ? `npc:${target.id}` : target.id;
}

export function actionsFor(target: SocialTarget): SocialAction[] {
  const gestures = (keys: GestureKey[]): SocialAction[] => keys.map((g) => ({ key: "gesture", gesture: g }));
  if (target.kind === "self") return [{ key: "board" }, ...gestures(["dance"])];
  if (target.kind === "npc") return [{ key: "talk" }, ...gestures(["handshake", "highfive", "hug"]), { key: "board" }];
  return [
    { key: "talk" },
    ...gestures(["handshake", "highfive", "hug", "dance"]),
    { key: "board" },
    { key: "follow" },
  ];
}

// What an alum says when talked to, until they set their own lab greeting.
export const DEFAULT_GREETING = "Hey! Good to see you in the lab.";

export const STICKERS = ["star", "heart", "smile", "flower", "coffee", "thumbs", "sparkle", "pizza"] as const;
export type StickerKey = (typeof STICKERS)[number];

export const NOTE_COLORS = ["yellow", "pink", "mint", "blue"] as const;
export type NoteColor = (typeof NOTE_COLORS)[number];

export const NOTE_MAX = 140;
// One person's notes and stickers on one board, so nobody papers over a board.
export const BOARD_PER_AUTHOR = 12;
export const BOARD_MAX = 80;

export function isSticker(v: unknown): v is StickerKey {
  return (STICKERS as readonly unknown[]).includes(v);
}

export function isNoteColor(v: unknown): v is NoteColor {
  return (NOTE_COLORS as readonly unknown[]).includes(v);
}

export function noteText(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const text = v.replace(/\s+/g, " ").trim();
  return text.length > 0 && text.length <= NOTE_MAX ? text : null;
}

// Board positions are fractions of the board so they hold at any size.
export function boardSpot(v: unknown): number | null {
  if (typeof v !== "number" || !Number.isFinite(v)) return null;
  return Math.min(0.95, Math.max(0.05, v));
}
