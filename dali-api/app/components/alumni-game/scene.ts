// The virtual lab: a 2D canvas scene in the style of the technigala tunnel
// engine — the React shell owns HTML UI (phone, hints), this owns the loop.
// World coordinates are the 2400x1792 pixels of the lab art; the camera
// follows the avatar in cover mode so the art stays crisp and fills the view.

import {
  WORLD,
  SPAWN,
  AVATAR_WORLD_HEIGHT,
  INTERACT_RADIUS,
  INTERACTABLES,
  NPCS,
  OCCLUDERS,
  SEATS,
  isBlocked,
  nearestHotspot,
  hotspotAtPoint,
  type Hotspot,
  type Interactable,
  type Seat,
  type Npc,
  type NpcId,
} from "./lab-data";
import { hudScale } from "./hud";
import { EMOTE_MS, type GestureKey } from "./social";
import { BUBBLE_COLORS, drawPixelBubble } from "./bubble";
import { findPath } from "./path";
import { reactionFrameIndex } from "./reaction";
import { SPRITE_VIEW, danceFrameIndex, idleFrameIndex, walkFrameIndex, sitFrameIndex, type AvatarSprites, type Heading } from "./pixel-avatar";

export type LabAssets = {
  base: string;
  overlays: Record<string, string>;
  occluders?: Record<string, string>;
  npcs: Partial<Record<NpcId, string>>;
  npcSprites?: Partial<Record<NpcId, AvatarSprites>>;
  reactions?: Partial<Record<NpcId, string[]>>;
  emotes?: Partial<Record<GestureKey, string>>;
};

export type SelectTarget = { kind: "npc"; id: NpcId } | { kind: "player"; id: string; name: string } | { kind: "self" };

// Screen point at the middle of a standing person's body, for the action ring.
export function personCenter(
  x: number,
  feetY: number,
  height: number,
  view: { left: number; top: number; s: number; cx: number; cy: number },
): { x: number; y: number } {
  return {
    x: Math.round(view.left + (x - view.cx) * view.s),
    y: Math.round(view.top + (feetY - height / 2 - view.cy) * view.s),
  };
}

const TAG_HEIGHT = 20;
const EMOTE_SIZE = 44;
// A bubble's tail hangs 4 art pixels (3 screen px each, times k) below it, plus a gap.
export const BUBBLE_CLEARANCE = 18;

// Where a bubble's bottom edge goes so its tail clears the name tag, and any gesture bubble, below it.
export function bubbleBottom(tagTop: number, emoteTop: number | null, k: number): number {
  return Math.min(tagTop, emoteTop ?? Infinity) - BUBBLE_CLEARANCE * k;
}

// The dance frame for a gesture elapsedMs in, or null once the gesture is over.
export function danceFrame<T>(strip: readonly T[], elapsedMs: number, reducedMotion: boolean): T | null {
  if (strip.length === 0 || elapsedMs < 0 || elapsedMs >= EMOTE_MS || reducedMotion) return null;
  return strip[danceFrameIndex(elapsedMs)];
}

// Whether a world point lands on a standing person whose feet are at (px, py).
export function hitsPerson(wx: number, wy: number, px: number, py: number, halfWidth = 80): boolean {
  return Math.abs(wx - px) <= halfWidth && wy >= py - 260 && wy <= py + 24;
}

// The hop of an emote bubble: up fast, settle, then hold until it ends.
export function emoteLift(elapsedMs: number, reducedMotion = false): number | null {
  if (elapsedMs < 0 || elapsedMs > EMOTE_MS) return null;
  if (reducedMotion) return 0;
  return elapsedMs < 320 ? Math.round(Math.sin((elapsedMs / 320) * Math.PI) * 4) : 0;
}

export type LabSceneCallbacks = {
  onHint: (hint: string | null) => void;
  onBoards?: () => void;
  onNpc: (id: NpcId) => void;
  // The pod the player is inside, or null after stepping out.
  onPod?: (id: string | null) => void;
  // Someone else is in the pod the player tried to open.
  onPodTaken?: (pod: string, occupant: { id: string; name: string }) => void;
  // Clicking a person: Tim, Lorie, another alum or yourself. At is the click in page pixels.
  onSelect?: (target: SelectTarget, at: { x: number; y: number }) => void;
  // A one-off flavor line after opening an interactable.
  onFlavor: (text: string) => void;
};

export type RemotePlayerState = {
  id: string;
  name: string;
  sprites: AvatarSprites;
  x: number;
  y: number;
  sitting?: Heading;
  pod?: string;
};

export type LabScene = {
  destroy: () => void;
  say: (npc: NpcId, text: string) => void;
  setPaused: (paused: boolean) => void;
  // Shows or hides the quest "?" marker above an NPC's head.
  setMarker: (npc: NpcId, on: boolean) => void;
  // Other alumni on the same server; positions are lerped between updates.
  setRemotePlayers: (players: RemotePlayerState[]) => void;
  getPosition: () => { x: number; y: number; sitting?: Heading; pod?: string };
  clearHighlight: () => void;
  leavePod: () => void;
  // Goes into a pod even if another player is in it (they've been asked to leave).
  enterPod: (id: string) => void;
  // Walks up to Tim, Lorie or another alum, then runs then().
  approach: (target: { kind: "npc"; id: NpcId } | { kind: "player"; id: string }, then: () => void) => void;
  // Shows a gesture over "me", an NPC id or a player id, and over whoever it was with.
  playEmote: (actor: string, kind: GestureKey, target?: string) => void;
  // Keeps walking after another alum until null or the player moves.
  follow: (id: string | null) => void;
};

const FOLLOW_GAP = 150;
const PERSONAL_SPACE = 110;

// Pixel "?" glyph, 5 columns, drawn cell by cell above a quest giver.
const QUEST_GLYPH = [
  "01110",
  "11011",
  "00011",
  "00110",
  "00100",
  "00000",
  "00100",
];

const SPEED = 440;


export const SHADOW = { rx: 48, ry: 13, color: "rgba(70, 40, 18, 0.38)" } as const;

export function overlayVisible(it: Pick<Interactable, "overlay" | "overlayShows">, isOpen: boolean): boolean {
  if (!it.overlay) return false;
  return (it.overlayShows ?? "open") === "closed" ? !isOpen : isOpen;
}

export const DOOR_MS = 420;

// How far a sliding door has opened, 0 shut to 1 fully open.
export function doorOpenAmount(door: { opening: boolean; at: number } | undefined, now: number, ms = DOOR_MS): number {
  if (!door) return 0;
  const t = ms <= 0 ? 1 : Math.min(1, Math.max(0, (now - door.at) / ms));
  return door.opening ? t : 1 - t;
}

// A pod's chair only stands in front of the player while they're inside that pod; otherwise its door covers it.
export function occluderShown(o: { pod?: string }, insidePod: string | null): boolean {
  return !o.pod || o.pod === insidePod;
}

// The closest seat whose walk-up spot is within reach, for sitting down with C.
export function seatWithinReach(from: { x: number; y: number }, seats: Seat[] = SEATS): Seat | null {
  let best: Seat | null = null;
  let bestDist = Infinity;
  for (const s of seats) {
    const d = Math.hypot(from.x - s.at.x, from.y - s.at.y);
    if (d <= INTERACT_RADIUS && d < bestDist) {
      best = s;
      bestDist = d;
    }
  }
  return best;
}

export function withinReach(from: { x: number; y: number }, to: { x: number; y: number }): boolean {
  return Math.hypot(from.x - to.x, from.y - to.y) <= INTERACT_RADIUS;
}

export function introPanX(playerX: number, npcX: number): number {
  return (npcX - playerX) / 2;
}

export function clampPanAxis(pan: number, center: number, view: number, worldSize: number): number {
  const min = view / 2 - center;
  const max = worldSize - view / 2 - center;
  if (min >= max) return 0;
  return Math.min(Math.max(pan, min), max);
}

export function hintFor(spot: Hotspot | null): string | null {
  if (!spot) return null;
  if (spot.kind === "npc") return `Click ${spot.target.name} to talk`;
  if (spot.kind === "seat") return `Click ${spot.target.label} to sit`;
  if (spot.target.opens === "boards") return `Click ${spot.target.label} to see everyone's boards`;
  return `Click ${spot.target.label} to open it`;
}

export function createLabScene(
  canvas: HTMLCanvasElement,
  assets: LabAssets,
  avatarSprites: AvatarSprites,
  playerName: string,
  cb: LabSceneCallbacks,
): LabScene {
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return {
      destroy() {},
      say() {},
      setPaused() {},
      setMarker() {},
      setRemotePlayers() {},
      getPosition: () => ({ x: SPAWN.x, y: SPAWN.y }),
      clearHighlight() {},
      leavePod() {},
      enterPod() {},
      approach() {},
      playEmote() {},
      follow() {},
    };
  }

  const reducedMotion =
    typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

  const load = (src: string) => {
    const img = new Image();
    img.src = src;
    return img;
  };
  const baseImg = load(assets.base);
  const emoteImgs = new Map(Object.entries(assets.emotes ?? {}).map(([k, src]) => [k, load(src!)] as const));
  const overlayImgs = new Map(
    INTERACTABLES.flatMap((it) => (it.overlay && assets.overlays[it.id] ? [[it.id, load(assets.overlays[it.id])] as const] : [])),
  );
  const occluderImgs = new Map(
    OCCLUDERS.flatMap((o) => (assets.occluders?.[o.id] ? [[o.id, load(assets.occluders[o.id])] as const] : [])),
  );
  const npcImgs = new Map<string, HTMLImageElement>(
    Object.entries(assets.npcs).flatMap(([id, src]) => (src ? [[id, load(src)] as const] : [])),
  );
  const reactionFrames = new Map<string, number>();
  for (const [id, frames] of Object.entries(assets.reactions ?? {})) {
    if (!frames?.length) continue;
    reactionFrames.set(id, frames.length);
    frames.forEach((src, i) => npcImgs.set(`${id}:reaction:${i}`, load(src)));
  }
  const reacting = new Map<NpcId, number>();
  // Animated GIFs re-decode on every drawImage in some webviews; snapshot
  // each NPC to a static canvas once and draw that instead.
  const npcSnaps = new Map<string, HTMLCanvasElement>();
  function snapshot(key: string): HTMLCanvasElement | null {
    const cached = npcSnaps.get(key);
    if (cached) return cached;
    const img = npcImgs.get(key);
    if (!img || !img.complete || img.naturalWidth === 0) return null;
    const snap = document.createElement("canvas");
    snap.width = img.naturalWidth;
    snap.height = img.naturalHeight;
    snap.getContext("2d")!.drawImage(img, 0, 0);
    npcSnaps.set(key, snap);
    return snap;
  }
  function npcSnapshot(id: NpcId, now: number): HTMLCanvasElement | null {
    const reactedAt = reacting.get(id);
    const count = reactionFrames.get(id) ?? 0;
    if (reactedAt === undefined || count === 0) return snapshot(id);
    const frame = reducedMotion ? count - 1 : reactionFrameIndex(now - reactedAt, count);
    return snapshot(`${id}:reaction:${frame}`) ?? snapshot(id);
  }

  // White outline for the selected character: the figure is drawn into a
  // scratch canvas, dilated into a silhouette, and stamped behind the art.
  const OUTLINE_PAD = 8;
  const outlineScratch = document.createElement("canvas");
  const outlineSilhouette = document.createElement("canvas");
  function drawWithOutline(
    x0: number,
    y0: number,
    w: number,
    h: number,
    paint: (c: CanvasRenderingContext2D) => void,
  ) {
    const cw = Math.ceil(w + OUTLINE_PAD * 2);
    const ch = Math.ceil(h + OUTLINE_PAD * 2);
    if (outlineScratch.width < cw || outlineScratch.height < ch) {
      outlineScratch.width = cw;
      outlineScratch.height = ch;
      outlineSilhouette.width = cw;
      outlineSilhouette.height = ch;
    }
    const sc = outlineScratch.getContext("2d")!;
    sc.setTransform(1, 0, 0, 1, 0, 0);
    sc.clearRect(0, 0, cw, ch);
    sc.imageSmoothingEnabled = false;
    sc.translate(OUTLINE_PAD - x0, OUTLINE_PAD - y0);
    paint(sc);
    const oc = outlineSilhouette.getContext("2d")!;
    oc.setTransform(1, 0, 0, 1, 0, 0);
    oc.globalCompositeOperation = "source-over";
    oc.clearRect(0, 0, cw, ch);
    for (const [dx, dy] of [[-3, 0], [3, 0], [0, -3], [0, 3], [-2, -2], [2, -2], [-2, 2], [2, 2]] as const) {
      oc.drawImage(outlineScratch, dx, dy);
    }
    oc.globalCompositeOperation = "source-in";
    oc.fillStyle = "#ffffff";
    oc.fillRect(0, 0, cw, ch);
    ctx!.drawImage(outlineSilhouette, 0, 0, cw, ch, x0 - OUTLINE_PAD, y0 - OUTLINE_PAD, cw, ch);
    paint(ctx!);
  }

  const pos: { x: number; y: number } = { x: SPAWN.x, y: SPAWN.y };
  let dir: "down" | "left" | "right" | "up" = "down";
  let clickTarget: {
    x: number;
    y: number;
    spot: Hotspot | null;
    path?: { x: number; y: number }[];
    // Stop this close to the point and run onArrive (walking up to a person).
    reach?: number;
    onArrive?: () => void;
  } | null = null;
  // Emotes over heads, keyed by "me", an NPC id or a remote player id.
  const emotes = new Map<string, { kind: GestureKey; at: number }>();
  let following: string | null = null;
  let paused = false;
  let destroyed = false;
  const open = new Set<string>();
  const markers = new Set<NpcId>();
  const speech = new Map<NpcId, { text: string; until: number }>();
  type Remote = RemotePlayerState & { rx: number; ry: number; satAt: number };
  const remotes = new Map<string, Remote>();
  let highlighted: { kind: "npc" | "remote"; id: string } | null = null;
  const keys = new Set<string>();
  let walkMs = 0;
  let satAt: number | null = null;
  // Set while on a seat: the floor spot to stand back up on, since seats are
  // inside furniture the avatar can't walk through.
  let onSeat: { id: string; from: { x: number; y: number } } | null = null;

  const doors = new Map<string, { opening: boolean; at: number }>();
  const doorMs = reducedMotion ? 0 : DOOR_MS;
  let insidePod: string | null = null;
  let pendingEnter: { it: Interactable; at: number } | null = null;

  function standUp() {
    satAt = null;
    if (!onSeat) return;
    pos.x = onSeat.from.x;
    pos.y = onSeat.from.y;
    onSeat = null;
    if (insidePod) {
      doors.set(insidePod, { opening: false, at: performance.now() });
      insidePod = null;
      cb.onPod?.(null);
    }
  }

  function openDoorAndEnter(it: Interactable) {
    if (pendingEnter) return;
    const now = performance.now();
    doors.set(it.id, { opening: true, at: now });
    pendingEnter = { it, at: now + doorMs };
    clickTarget = null;
    keys.clear();
  }

  function enterPod(it: Interactable) {
    if (!it.inside) return;
    onSeat = { id: it.id, from: { x: it.at.x, y: it.at.y } };
    pos.x = it.inside.x;
    pos.y = it.inside.y;
    dir = it.inside.facing;
    satAt = performance.now();
    walkMs = 0;
    clickTarget = null;
    keys.clear();
    insidePod = it.id;
    cb.onFlavor(it.flavor);
    cb.onPod?.(it.id);
  }

  function sitOn(seat: Seat) {
    if (onSeat?.id === seat.id) {
      standUp();
      return;
    }
    onSeat = { id: seat.id, from: onSeat?.from ?? { x: pos.x, y: pos.y } };
    pos.x = seat.sit.x;
    pos.y = seat.sit.y;
    dir = seat.facing;
    satAt = performance.now();
    walkMs = 0;
    keys.clear();
  }
  let lastHint: string | null = null;
  let last = performance.now();

  // Mouse wheel zooms between cover-fit (1x) and 2.5x, centered on the avatar.
  let zoom = 1;
  const viewScale = () =>
    Math.max(canvas.clientWidth / WORLD.width, canvas.clientHeight / WORLD.height) * zoom;

  function onWheel(e: WheelEvent) {
    e.preventDefault();
    zoom = Math.min(2.5, Math.max(1, zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1)));
  }

  // Middle-button drag pans the camera away from the avatar; walking eases it back.
  const introNpc = NPCS.find((n) => n.id === "tim");
  let panX = introNpc ? introPanX(pos.x, introNpc.at.x) : 0;
  let panY = 0;
  let dragging: { x: number; y: number } | null = null;

  function camera() {
    const s = viewScale();
    const vw = canvas.clientWidth / s;
    const vh = canvas.clientHeight / s;
    const cx = Math.min(Math.max(pos.x + panX - vw / 2, 0), WORLD.width - vw);
    const cy = Math.min(
      Math.max(pos.y - AVATAR_WORLD_HEIGHT / 2 + panY - vh / 2, 0),
      WORLD.height - vh,
    );
    return { s, cx, cy, vw, vh };
  }

  function onMouseDown(e: MouseEvent) {
    if (e.button !== 1) return;
    e.preventDefault();
    dragging = { x: e.clientX, y: e.clientY };
    canvas.style.cursor = "grabbing";
    lastCursor = "grabbing";
  }

  function onDragMove(e: MouseEvent) {
    if (!dragging) return;
    const { s, vw, vh } = camera();
    panX = clampPanAxis(panX - (e.clientX - dragging.x) / s, pos.x, vw, WORLD.width);
    panY = clampPanAxis(
      panY - (e.clientY - dragging.y) / s,
      pos.y - AVATAR_WORLD_HEIGHT / 2,
      vh,
      WORLD.height,
    );
    dragging = { x: e.clientX, y: e.clientY };
  }

  function onDragEnd(e: MouseEvent) {
    if (e.button !== 1 || !dragging) return;
    dragging = null;
    canvas.style.cursor = "default";
    lastCursor = "default";
  }

  function interact(spot: Hotspot | null) {
    if (!spot) return;
    if (spot.kind === "interactable") {
      const id = spot.target.id;
      if (spot.target.opens === "boards") {
        cb.onBoards?.();
        return;
      }
      if (spot.target.inside) {
        if (insidePod === id) standUp();
        else if (!insidePod) {
          const occupant = [...remotes.values()].find((r) => r.pod === id);
          if (occupant && cb.onPodTaken) cb.onPodTaken(id, { id: occupant.id, name: occupant.name });
          else openDoorAndEnter(spot.target);
        }
        return;
      }
      if (open.has(id)) {
        open.delete(id);
      } else {
        open.add(id);
        cb.onFlavor(spot.target.flavor);
      }
    } else if (spot.kind === "seat") {
      sitOn(spot.target);
    } else {
      if (!reacting.has(spot.target.id)) reacting.set(spot.target.id, performance.now());
      cb.onNpc(spot.target.id);
    }
  }

  function onKeyDown(e: KeyboardEvent) {
    if (paused) return;
    const k = e.key.toLowerCase();
    if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(k)) e.preventDefault();
    if (k === "e" || k === "enter" || k === " ") {
      if (onSeat) standUp();
      else interact(nearestHotspot(pos.x, pos.y));
      return;
    }
    if (k === "c" && !e.metaKey && !e.ctrlKey && !e.altKey) {
      if (satAt !== null) standUp();
      else {
        const seat = seatWithinReach(pos);
        if (seat) sitOn(seat);
        else satAt = performance.now();
      }
      clickTarget = null;
      keys.clear();
      return;
    }
    keys.add(k);
  }
  function onKeyUp(e: KeyboardEvent) {
    keys.delete(e.key.toLowerCase());
  }
  function onBlur() {
    keys.clear();
  }

  function onClick(e: MouseEvent) {
    if (paused) return;
    const rect = canvas.getBoundingClientRect();
    const { s, cx, cy } = camera();
    const wx = (e.clientX - rect.left) / s + cx;
    const wy = (e.clientY - rect.top) / s + cy;
    // The ring opens on the middle of the person clicked, not the cursor.
    const centerOf = (x: number, feetY: number, height = AVATAR_WORLD_HEIGHT) =>
      personCenter(x, feetY, height, { left: rect.left, top: rect.top, s, cx, cy });
    // Clicking another alumni selects them.
    for (const r of remotes.values()) {
      if (hitsPerson(wx, wy, r.rx, r.ry)) {
        highlighted = { kind: "remote", id: r.id };
        cb.onSelect?.({ kind: "player", id: r.id, name: r.name }, centerOf(r.rx, r.ry));
        return;
      }
    }
    if (cb.onSelect && !onSeat && hitsPerson(wx, wy, pos.x, pos.y, 60)) {
      clickTarget = null;
      cb.onSelect({ kind: "self" }, centerOf(pos.x, pos.y));
      return;
    }
    const spot = hotspotAtPoint(wx, wy);
    if (spot?.kind === "npc" && cb.onSelect) {
      highlighted = { kind: "npc", id: spot.target.id };
      clickTarget = null;
      cb.onSelect({ kind: "npc", id: spot.target.id }, centerOf(spot.target.at.x, spot.target.at.y, spot.target.height));
      return;
    }
    highlighted = spot?.kind === "npc" ? { kind: "npc", id: spot.target.id } : null;
    if (spot) {
      const from = onSeat?.from ?? pos;
      const reach = Math.hypot(from.x - spot.target.at.x, from.y - spot.target.at.y);
      if (reach <= INTERACT_RADIUS || (spot.kind === "seat" && onSeat?.id === spot.target.id)) {
        interact(spot);
        clickTarget = null;
        return;
      }
      clickTarget = { x: spot.target.at.x, y: spot.target.at.y, spot };
      return;
    }
    if (!isBlocked(wx, wy)) clickTarget = { x: wx, y: wy, spot: null };
  }

  let lastCursor = "";
  function onMouseMove(e: MouseEvent) {
    if (dragging) return;
    const rect = canvas.getBoundingClientRect();
    const { s, cx, cy } = camera();
    const wx = (e.clientX - rect.left) / s + cx;
    const wy = (e.clientY - rect.top) / s + cy;
    const overPerson =
      [...remotes.values()].some((r) => hitsPerson(wx, wy, r.rx, r.ry)) || (cb.onSelect && hitsPerson(wx, wy, pos.x, pos.y, 60));
    const cursor = hotspotAtPoint(wx, wy) || overPerson ? "pointer" : "default";
    if (cursor !== lastCursor) {
      lastCursor = cursor;
      canvas.style.cursor = cursor;
    }
  }

  function dropReactionsOutOfReach() {
    const from = onSeat?.from ?? pos;
    for (const id of [...reacting.keys()]) {
      const npc = NPCS.find((n) => n.id === id);
      if (!npc || !withinReach(from, npc.at)) reacting.delete(id);
    }
  }

  function move(dt: number) {
    dropReactionsOutOfReach();
    let dx = 0;
    let dy = 0;
    if (keys.has("w") || keys.has("arrowup")) dy -= 1;
    if (keys.has("s") || keys.has("arrowdown")) dy += 1;
    if (keys.has("a") || keys.has("arrowleft")) dx -= 1;
    if (keys.has("d") || keys.has("arrowright")) dx += 1;
    if (dx !== 0 || dy !== 0) {
      clickTarget = null;
      following = null;
    }
    if (following && dx === 0 && dy === 0 && !clickTarget) {
      const r = remotes.get(following);
      if (!r) following = null;
      else if (Math.hypot(pos.x - r.x, pos.y - r.y) > FOLLOW_GAP) clickTarget = { x: r.x, y: r.y, spot: null, reach: FOLLOW_GAP * 0.7 };
    }
    // Click-to-walk: steer toward the clicked point, interact on arrival.
    if (dx === 0 && dy === 0 && clickTarget) {
      const spot = clickTarget.spot;
      if (clickTarget.reach !== undefined && Math.hypot(pos.x - clickTarget.x, pos.y - clickTarget.y) <= clickTarget.reach) {
        const { onArrive, x } = clickTarget;
        clickTarget = null;
        walkMs = 0;
        if (x !== pos.x) dir = x > pos.x ? "right" : "left";
        onArrive?.();
        return;
      }
      if (spot && Math.hypot(pos.x - spot.target.at.x, pos.y - spot.target.at.y) <= INTERACT_RADIUS - 20) {
        interact(spot);
        clickTarget = null;
      } else if (Math.hypot(pos.x - clickTarget.x, pos.y - clickTarget.y) < 10) {
        clickTarget = null;
      } else if (satAt !== null) {
        standUp();
        return;
      } else {
        clickTarget.path ??= findPath(pos, clickTarget) ?? [{ x: clickTarget.x, y: clickTarget.y }];
        while (clickTarget.path.length > 1 && Math.hypot(pos.x - clickTarget.path[0].x, pos.y - clickTarget.path[0].y) < 10) {
          clickTarget.path.shift();
        }
        dx = clickTarget.path[0].x - pos.x;
        dy = clickTarget.path[0].y - pos.y;
      }
    }
    const moving = dx !== 0 || dy !== 0;
    if (!moving) {
      walkMs = 0;
      return;
    }
    if (satAt !== null) {
      standUp();
      return;
    }
    if (dx !== 0) dir = dx > 0 ? "right" : "left";
    if (dy !== 0 && dx === 0) dir = dy > 0 ? "down" : "up";
    const len = Math.hypot(dx, dy);
    const nx = pos.x + (dx / len) * SPEED * dt;
    const ny = pos.y + (dy / len) * SPEED * dt;
    // Standing inside a blocked rect (e.g. just stood up from an armchair)
    // moves freely so the player can always walk out.
    const stuck = isBlocked(pos.x, pos.y);
    const beforeX = pos.x;
    const beforeY = pos.y;
    if (stuck || !isBlocked(nx, pos.y)) pos.x = nx;
    if (stuck || !isBlocked(pos.x, ny)) pos.y = ny;
    // A click-walk that can't make progress (furniture in the way) gives up,
    // though a walk-up that got close enough still goes ahead.
    if (clickTarget && pos.x === beforeX && pos.y === beforeY) {
      const { onArrive, reach, x, y } = clickTarget;
      clickTarget = null;
      if (onArrive && reach !== undefined && Math.hypot(pos.x - x, pos.y - y) <= reach * 1.6) onArrive();
    }
    walkMs += dt * 1000;
  }

  // Two panels part from the middle seam and slide into the frame posts.
  function drawSlidingDoor(img: HTMLImageElement, at: { x: number; y: number }, amount: number) {
    if (amount >= 1) return;
    const w = img.naturalWidth;
    const h = img.naturalHeight;
    const half = Math.floor(w / 2);
    const shift = Math.round((amount * half) / 4) * 4;
    ctx!.save();
    ctx!.beginPath();
    ctx!.rect(at.x, at.y, w, h);
    ctx!.clip();
    ctx!.drawImage(img, 0, 0, half, h, at.x - shift, at.y, half, h);
    ctx!.drawImage(img, half, 0, w - half, h, at.x + half + shift, at.y, w - half, h);
    ctx!.restore();
  }

  function drawShadow(x: number, y: number) {
    ctx!.fillStyle = SHADOW.color;
    ctx!.beginPath();
    ctx!.ellipse(x, y + 3, SHADOW.rx, SHADOW.ry, 0, 0, Math.PI * 2);
    ctx!.fill();
  }

  function drawNpc(npc: Npc, now: number) {
    const sprites = assets.npcSprites?.[npc.id];
    if (sprites) {
      drawShadow(npc.at.x, npc.at.y);
      const pose = { img: standingFrame(sprites, npc.id, now), mirrored: false };
      const s = AVATAR_WORLD_HEIGHT / (SPRITE_VIEW.feetY - SPRITE_VIEW.bodyTop);
      const w = SPRITE_VIEW.w * s;
      const h = SPRITE_VIEW.h * s;
      const x0 = npc.at.x - w / 2;
      const y0 = npc.at.y - (SPRITE_VIEW.feetY - SPRITE_VIEW.y) * s;
      if (highlighted?.kind === "npc" && highlighted.id === npc.id) {
        drawWithOutline(x0, y0, w, h, (c) => drawPlayerSpriteTo(c, pose, npc.at.x, npc.at.y));
      } else {
        drawPlayerSprite(pose, npc.at.x, npc.at.y);
      }
      if (markers.has(npc.id)) drawQuestMark(npc, now);
      return;
    }
    const snap = npcSnapshot(npc.id, now);
    if (!snap) return;
    drawShadow(npc.at.x, npc.at.y);
    const h = npc.height;
    const w = (snap.width / snap.height) * h;
    const bob = reducedMotion ? 0 : Math.sin(now / 600 + (npc.id === "tim" ? 0 : 2)) * 3;
    const x0 = npc.at.x - w / 2;
    const y0 = npc.at.y - h + bob;
    if (highlighted?.kind === "npc" && highlighted.id === npc.id) {
      drawWithOutline(x0, y0, w, h, (c) => c.drawImage(snap, x0, y0, w, h));
    } else {
      ctx!.drawImage(snap, x0, y0, w, h);
    }
    if (markers.has(npc.id)) drawQuestMark(npc, now);
  }

  function drawQuestMark(npc: Npc, now: number) {
    const cell = 8;
    const gw = QUEST_GLYPH[0].length * cell;
    const gh = QUEST_GLYPH.length * cell;
    const bob = reducedMotion ? 0 : Math.sin(now / 350) * 5;
    const x0 = npc.at.x - gw / 2;
    // Sits above the NPC's name tag.
    const y0 = npc.at.y - npc.height - gh - 46 + bob;
    const paint = (color: string, ox: number, oy: number) => {
      ctx!.fillStyle = color;
      for (let r = 0; r < QUEST_GLYPH.length; r++) {
        for (let c = 0; c < QUEST_GLYPH[r].length; c++) {
          if (QUEST_GLYPH[r][c] === "1") {
            ctx!.fillRect(x0 + c * cell + ox, y0 + r * cell + oy, cell, cell);
          }
        }
      }
    };
    // Full dark outline so the gold pops against the tan floor.
    for (const [ox, oy] of [[-3, 0], [3, 0], [0, -3], [0, 3], [3, 4]] as const) {
      paint("#083858", ox, oy);
    }
    paint("#FFD24A", 0, 0);
  }

  // While someone's dance gesture is showing, they play the dance strip instead of idling.
  function standingFrame(sprites: AvatarSprites, key: string, now: number): HTMLCanvasElement {
    const e = emotes.get(key);
    const frame = e?.kind === "dance" && sprites.dance ? danceFrame(sprites.dance, now - e.at, reducedMotion) : null;
    return frame ?? idleFrame(sprites, now);
  }

  function idleFrame(sprites: AvatarSprites, now: number): HTMLCanvasElement {
    return sprites.frames[reducedMotion ? 0 : idleFrameIndex(now)];
  }

  type Pose = { img: HTMLCanvasElement; mirrored: boolean };

  function walkPose(sprites: AvatarSprites, heading: typeof dir, ms: number): Pose | null {
    if (reducedMotion) return null;
    const strips = { up: sprites.walkUp, down: sprites.walkDown, left: sprites.walkSide, right: sprites.walkSide };
    const strip = strips[heading];
    return { img: strip[walkFrameIndex(ms, strip.length)], mirrored: heading === "left" };
  }

  // Remote players only send positions, so their heading comes from the glide.
  function remotePose(r: Remote, now: number): Pose {
    if (r.sitting) {
      const strip = r.sprites.sit[r.sitting];
      const frame = reducedMotion ? strip.length - 1 : sitFrameIndex(now - r.satAt);
      return { img: strip[frame], mirrored: false };
    }
    const dx = r.x - r.rx;
    const dy = r.y - r.ry;
    let pose: Pose | null = null;
    if (Math.abs(dx) > 4 && Math.abs(dx) >= Math.abs(dy)) {
      pose = walkPose(r.sprites, dx > 0 ? "right" : "left", now);
    } else if (Math.abs(dy) > 4) {
      pose = walkPose(r.sprites, dy > 0 ? "down" : "up", now);
    }
    return pose ?? { img: standingFrame(r.sprites, r.id, now), mirrored: false };
  }

  function avatarTopY(): number {
    const s = AVATAR_WORLD_HEIGHT / (SPRITE_VIEW.feetY - SPRITE_VIEW.bodyTop);
    return pos.y - (SPRITE_VIEW.feetY - SPRITE_VIEW.y) * s;
  }

  function labelScale(): number {
    return hudScale(canvas.clientWidth, canvas.clientHeight);
  }

  function drawTag(text: string, worldX: number, worldTopY: number) {
    const { s, cx, cy } = camera();
    const sx = (worldX - cx) * s;
    const sy = (worldTopY - cy) * s;
    const k = labelScale();
    ctx!.save();
    ctx!.font = `700 ${12 * k}px ui-monospace, monospace`;
    const padding = 7 * k;
    const width = ctx!.measureText(text).width + padding * 2;
    const x = sx - width / 2;
    ctx!.fillStyle = "rgba(20, 18, 28, 0.72)";
    ctx!.beginPath();
    ctx!.roundRect(x, sy - TAG_HEIGHT * k, width, TAG_HEIGHT * k, 5 * k);
    ctx!.fill();
    ctx!.fillStyle = "#fff";
    ctx!.textBaseline = "middle";
    ctx!.fillText(text, x + padding, sy - (TAG_HEIGHT / 2) * k);
    ctx!.restore();
  }

  // Draws a player sprite (remote or local base pose) with feet at (x, y).
  function drawPlayerSpriteTo(c: CanvasRenderingContext2D, pose: Pose, x: number, y: number) {
    const s = AVATAR_WORLD_HEIGHT / (SPRITE_VIEW.feetY - SPRITE_VIEW.bodyTop);
    const dw = SPRITE_VIEW.w * s;
    const dh = SPRITE_VIEW.h * s;
    c.save();
    c.translate(x, y);
    if (pose.mirrored) c.scale(-1, 1);
    c.drawImage(pose.img, SPRITE_VIEW.x, SPRITE_VIEW.y, SPRITE_VIEW.w, SPRITE_VIEW.h, -dw / 2, -(SPRITE_VIEW.feetY - SPRITE_VIEW.y) * s, dw, dh);
    c.restore();
  }

  function drawPlayerSprite(pose: Pose, x: number, y: number) {
    drawPlayerSpriteTo(ctx!, pose, x, y);
  }

  function remoteTopY(r: Remote): number {
    const s = AVATAR_WORLD_HEIGHT / (SPRITE_VIEW.feetY - SPRITE_VIEW.bodyTop);
    return r.ry - (SPRITE_VIEW.feetY - SPRITE_VIEW.y) * s;
  }

  function drawNameTags() {
    if (playerName) drawTag(playerName, pos.x, avatarTopY() - 6);
    for (const npc of NPCS) {
      drawTag(npc.name, npc.at.x, npc.at.y - npc.height - 8);
    }
    for (const r of remotes.values()) {
      if (r.name) drawTag(r.name, r.rx, remoteTopY(r) - 6);
    }
  }

  function emoteAnchor(key: string): { x: number; y: number } | null {
    if (key === "me") return { x: pos.x, y: avatarTopY() - 6 };
    const npc = NPCS.find((n) => n.id === key);
    if (npc) return { x: npc.at.x, y: npc.at.y - npc.height - 8 };
    const r = remotes.get(key);
    return r ? { x: r.rx, y: remoteTopY(r) - 6 } : null;
  }

  function drawEmotes(now: number) {
    const { s, cx, cy } = camera();
    const k = labelScale();
    for (const [key, e] of emotes) {
      const lift = emoteLift(now - e.at, reducedMotion);
      const anchor = emoteAnchor(key);
      if (lift === null || !anchor) {
        if (lift === null) emotes.delete(key);
        continue;
      }
      const img = emoteImgs.get(e.kind);
      const size = EMOTE_SIZE * k;
      const x = (anchor.x - cx) * s - size / 2;
      const y = bubbleBottom((anchor.y - cy) * s - TAG_HEIGHT * k, null, k) - size - lift * k;
      ctx!.save();
      drawPixelBubble(ctx!, { x, y, w: size, h: size }, 3 * k);
      if (img?.complete && img.naturalWidth > 0) {
        ctx!.imageSmoothingEnabled = false;
        ctx!.drawImage(img, x + 6 * k, y + 6 * k, size - 12 * k, size - 12 * k);
      }
      ctx!.restore();
    }
  }

  function drawSpeech(now: number) {
    const { s, cx, cy } = camera();
    for (const [id, bubble] of speech) {
      if (bubble.until < now) {
        speech.delete(id);
        continue;
      }
      const npc = NPCS.find((n) => n.id === id)!;
      const sx = (npc.at.x - cx) * s;
      const k = labelScale();
      const e = emotes.get(npc.id);
      const lift = e ? emoteLift(now - e.at, reducedMotion) : null;
      const tagTop = (npc.at.y - npc.height - 8 - cy) * s - TAG_HEIGHT * k;
      const emoteTop = lift === null ? null : bubbleBottom(tagTop, null, k) - EMOTE_SIZE * k - lift * k;
      const top = bubbleBottom(tagTop, emoteTop, k) - 32 * k;
      ctx!.save();
      ctx!.font = `600 ${14 * k}px ui-monospace, monospace`;
      const padding = 13 * k;
      const width = Math.min(ctx!.measureText(bubble.text).width + padding * 2, 320 * k);
      const x = Math.min(Math.max(sx - width / 2, 8), canvas.clientWidth - width - 8);
      drawPixelBubble(ctx!, { x, y: top, w: width, h: 32 * k }, 3 * k, Math.min(Math.max(sx + 6 * k, x + 18 * k), x + width - 12 * k));
      ctx!.fillStyle = BUBBLE_COLORS.outline;
      ctx!.textBaseline = "middle";
      ctx!.fillText(bubble.text, x + padding, top + 15 * k, width - padding * 2);
      ctx!.restore();
    }
  }

  function draw(now: number) {
    // 1.5x is indistinguishable for chunky pixel art and much cheaper to fill.
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx!.imageSmoothingEnabled = false;
    ctx!.fillStyle = "#17141f";
    ctx!.fillRect(0, 0, w, h);
    if (!baseImg.complete || baseImg.naturalWidth === 0) return;

    const { s, cx, cy } = camera();
    ctx!.save();
    ctx!.scale(s, s);
    ctx!.translate(-cx, -cy);
    ctx!.drawImage(baseImg, 0, 0);
    for (const it of INTERACTABLES) {
      const img = overlayImgs.get(it.id);
      if (!it.overlay || !img?.complete || img.naturalWidth === 0) continue;
      if (it.inside) {
        drawSlidingDoor(img, it.overlay, doorOpenAmount(doors.get(it.id), now, doorMs));
        continue;
      }
      if (it.overlayBaseY === undefined && overlayVisible(it, open.has(it.id))) ctx!.drawImage(img, it.overlay.x, it.overlay.y);
    }

    const entities: { y: number; draw: () => void }[] = NPCS.map((npc) => ({
      y: npc.at.y,
      draw: () => drawNpc(npc, now),
    }));
    for (const it of INTERACTABLES) {
      if (it.overlayBaseY === undefined || !it.overlay || !overlayVisible(it, open.has(it.id))) continue;
      const img = overlayImgs.get(it.id);
      const at = it.overlay;
      if (img?.complete && img.naturalWidth > 0) entities.push({ y: it.overlayBaseY, draw: () => ctx!.drawImage(img, at.x, at.y) });
    }
    for (const o of OCCLUDERS) {
      if (!occluderShown(o, insidePod)) continue;
      const img = occluderImgs.get(o.id);
      if (img?.complete && img.naturalWidth > 0) entities.push({ y: o.baseY, draw: () => ctx!.drawImage(img, o.x, o.y) });
    }
    for (const r of remotes.values()) {
      entities.push({
        y: r.ry,
        draw: () => {
          if (!r.sitting) drawShadow(r.rx, r.ry);
          if (highlighted?.kind === "remote" && highlighted.id === r.id) {
            const s = AVATAR_WORLD_HEIGHT / (SPRITE_VIEW.feetY - SPRITE_VIEW.bodyTop);
            const dw = SPRITE_VIEW.w * s;
            const dh = SPRITE_VIEW.h * s;
            drawWithOutline(r.rx - dw / 2, r.ry - (SPRITE_VIEW.feetY - SPRITE_VIEW.y) * s, dw, dh, (c) =>
              drawPlayerSpriteTo(c, remotePose(r, now), r.rx, r.ry),
            );
          } else {
            drawPlayerSprite(remotePose(r, now), r.rx, r.ry);
          }
        },
      });
    }
    entities.push({
      y: pos.y,
      draw: () => {
        // Scale by body height (crop bottom = feet) so the avatar matches the
        // NPC sprites instead of carrying the sheet's empty margins.
        const s = AVATAR_WORLD_HEIGHT / (SPRITE_VIEW.feetY - SPRITE_VIEW.bodyTop);
        const dw = SPRITE_VIEW.w * s;
        const dh = SPRITE_VIEW.h * s;
        const moving = walkMs > 0;
        if (satAt === null) drawShadow(pos.x, pos.y);
        const step = moving ? walkPose(avatarSprites, dir, walkMs) : null;
        const seated =
          satAt === null
            ? null
            : avatarSprites.sit[dir][reducedMotion ? avatarSprites.sit[dir].length - 1 : sitFrameIndex(now - satAt)];
        const img = seated ?? step?.img ?? standingFrame(avatarSprites, "me", now);
        ctx!.save();
        if (dir === "left" && !seated) {
          ctx!.translate(pos.x, 0);
          ctx!.scale(-1, 1);
          ctx!.translate(-pos.x, 0);
        }
        // Without drawn steps, walking is a waddle (tilt around the feet) plus a bob.
        const waddling = moving && !step && !reducedMotion;
        const bob = waddling ? Math.abs(Math.sin(walkMs / 110)) * 6 : 0;
        const tilt = waddling ? Math.sin(walkMs / 110) * 0.055 : 0;
        ctx!.translate(pos.x, pos.y);
        ctx!.rotate(tilt);
        ctx!.drawImage(
          img,
          SPRITE_VIEW.x,
          SPRITE_VIEW.y,
          SPRITE_VIEW.w,
          SPRITE_VIEW.h,
          -dw / 2,
          -(SPRITE_VIEW.feetY - SPRITE_VIEW.y) * s + bob,
          dw,
          dh,
        );
        ctx!.restore();
      },
    });
    entities.sort((a, b) => a.y - b.y);
    for (const e of entities) e.draw();
    ctx!.restore();

    drawNameTags();
    drawEmotes(now);
    drawSpeech(now);
  }

  let raf = 0;
  function tick(now: number) {
    if (destroyed) return;
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    if (pendingEnter && performance.now() >= pendingEnter.at) {
      const { it } = pendingEnter;
      pendingEnter = null;
      enterPod(it);
    }
    if (!paused) {
      move(dt);
      if (!dragging && walkMs > 0 && (panX !== 0 || panY !== 0)) {
        const k = Math.min(1, dt * 5);
        panX -= panX * k;
        panY -= panY * k;
        if (Math.abs(panX) < 0.5) panX = 0;
        if (Math.abs(panY) < 0.5) panY = 0;
      }
      const hint = hintFor(nearestHotspot(pos.x, pos.y));
      if (hint !== lastHint) {
        lastHint = hint;
        cb.onHint(hint);
      }
    }
    // Remote players glide toward their last reported position.
    for (const r of remotes.values()) {
      const k = Math.min(1, dt * 7);
      r.rx += (r.x - r.rx) * k;
      r.ry += (r.y - r.ry) * k;
    }
    draw(now);
    raf = requestAnimationFrame(tick);
  }
  raf = requestAnimationFrame(tick);

  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", onBlur);
  canvas.addEventListener("click", onClick);
  canvas.addEventListener("mousemove", onMouseMove);
  canvas.addEventListener("wheel", onWheel, { passive: false });
  canvas.addEventListener("mousedown", onMouseDown);
  window.addEventListener("mousemove", onDragMove);
  window.addEventListener("mouseup", onDragEnd);

  return {
    destroy() {
      destroyed = true;
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      canvas.removeEventListener("click", onClick);
      canvas.removeEventListener("mousemove", onMouseMove);
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("mousemove", onDragMove);
      window.removeEventListener("mouseup", onDragEnd);
    },
    say(npc, text) {
      speech.set(npc, { text, until: performance.now() + 4200 });
    },
    setPaused(p) {
      paused = p;
      if (p) keys.clear();
    },
    setMarker(npc, on) {
      if (on) markers.add(npc);
      else markers.delete(npc);
    },
    setRemotePlayers(players) {
      const ids = new Set(players.map((p) => p.id));
      if (highlighted?.kind === "remote" && !ids.has(highlighted.id)) highlighted = null;
      for (const id of [...remotes.keys()]) {
        if (!ids.has(id)) remotes.delete(id);
      }
      for (const p of players) {
        const existing = remotes.get(p.id);
        if (existing) {
          if (p.sitting !== existing.sitting) {
            // Sitting down or getting up jumps to the seat rather than gliding through furniture.
            existing.rx = p.x;
            existing.ry = p.y;
            existing.satAt = performance.now();
            existing.sitting = p.sitting;
          }
          existing.x = p.x;
          existing.y = p.y;
          existing.sprites = p.sprites;
          existing.name = p.name;
          existing.pod = p.pod;
        } else {
          remotes.set(p.id, { ...p, rx: p.x, ry: p.y, satAt: 0 });
        }
      }
    },
    getPosition: () => ({
      x: pos.x,
      y: pos.y,
      ...(satAt === null ? {} : { sitting: dir }),
      ...(insidePod ? { pod: insidePod } : {}),
    }),
    clearHighlight() {
      highlighted = null;
    },
    leavePod() {
      if (insidePod) standUp();
    },
    enterPod(id) {
      const it = INTERACTABLES.find((i) => i.id === id && i.inside);
      if (!it || insidePod) return;
      if (onSeat) standUp();
      openDoorAndEnter(it);
    },
    approach(target, then) {
      const npc = target.kind === "npc" ? NPCS.find((n) => n.id === target.id) : undefined;
      const r = target.kind === "player" ? remotes.get(target.id) : undefined;
      const at = npc?.at ?? (r ? { x: r.x, y: r.y } : null);
      if (!at) return;
      const reach = npc ? INTERACT_RADIUS - 20 : PERSONAL_SPACE;
      if (Math.hypot(pos.x - at.x, pos.y - at.y) <= reach) {
        if (at.x !== pos.x) dir = at.x > pos.x ? "right" : "left";
        then();
        return;
      }
      if (onSeat || satAt !== null) standUp();
      following = null;
      clickTarget = { x: at.x, y: at.y, spot: null, reach, onArrive: then };
    },
    playEmote(actor, kind, target) {
      const at = performance.now();
      emotes.set(actor, { kind, at });
      if (target) emotes.set(target, { kind, at });
    },
    follow(id) {
      following = id;
      if (id === null) clickTarget = null;
    },
  };
}
