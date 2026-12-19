import type { AvatarConfig } from "./pixel-avatar";
// The virtual lab's map data, in world pixels of the 2400x1792 scene art.
// Collision is tested against the avatar's feet point only, so the character
// can stand "in front of" furniture naturally.

export const WORLD = { width: 2400, height: 1792 } as const;

export const AVATAR_WORLD_HEIGHT = 200;
export const SPAWN = { x: 1200, y: 1220 } as const;
export const INTERACT_RADIUS = 150;

export type Interactable = {
  id: string;
  label: string;
  // Where the open-state art draws (none until the art has an open version),
  // its on-screen extent (the clickable art), the point the player walks to,
  // and the line shown after opening it.
  overlay?: { x: number; y: number };
  // "closed" art (a door) shows until the player opens it; "open" art shows once opened.
  overlayShows?: "open" | "closed";
  overlayBaseY?: number;
  // A room the player steps into once the door is open, seated here.
  inside?: { x: number; y: number; facing: "down" | "up" | "left" | "right" };
  rect: { x: number; y: number; w: number; h: number };
  at: { x: number; y: number };
  flavor: string;
  // Opens a game screen instead of toggling open art.
  opens?: "boards";
};

export const INTERACTABLES: Interactable[] = [
  { id: "whiteboard", label: "the whiteboard", rect: { x: 470, y: 720, w: 180, h: 230 }, at: { x: 705, y: 930 }, flavor: "", opens: "boards" },
  { id: "fridge", label: "the fridge", rect: { x: 800, y: 40, w: 95, h: 240 }, at: { x: 845, y: 320 }, flavor: "For some reason, we have a lot of tangerines." },
  { id: "black-fridge", label: "the black fridge", overlay: { x: 776, y: 160 }, rect: { x: 685, y: 155, w: 115, h: 125 }, at: { x: 830, y: 300 }, flavor: "Something smells a bit funky in here." },
  { id: "ottoman-1", label: "the ottoman", overlay: { x: 907, y: 398 }, overlayBaseY: 595, rect: { x: 935, y: 450, w: 90, h: 145 }, at: { x: 900, y: 520 }, flavor: "Someone is hiding tangerines in here." },
  { id: "ottoman-2", label: "the ottoman", overlay: { x: 1324, y: 353 }, overlayBaseY: 510, rect: { x: 1335, y: 370, w: 110, h: 140 }, at: { x: 1390, y: 540 }, flavor: "This ottoman is completely empty." },
  { id: "cabinet-2", label: "the cabinet", rect: { x: 1440, y: 30, w: 135, h: 160 }, at: { x: 1400, y: 320 }, flavor: "This cabinet is completely empty." },
  { id: "pizza", label: "the pizza box", overlay: { x: 1825, y: 492 }, rect: { x: 1830, y: 525, w: 105, h: 95 }, at: { x: 1715, y: 580 }, flavor: "There are only a few vegetable pizzas left." },
  { id: "pod-appa", label: "pod APPA", overlay: { x: 696, y: 1380 }, overlayShows: "closed", inside: { x: 987, y: 1700, facing: "up" }, rect: { x: 670, y: 1360, w: 410, h: 432 }, at: { x: 875, y: 1300 }, flavor: "Someone left a blanket in here. Cozy." },
  { id: "pod-momo", label: "pod MOMO", overlay: { x: 1932, y: 1384 }, overlayShows: "closed", inside: { x: 2001, y: 1700, facing: "up" }, rect: { x: 1905, y: 1360, w: 415, h: 432 }, at: { x: 2110, y: 1300 }, flavor: "The best nap spot in the lab, no contest." },
];

// Somewhere to sit: the clickable furniture, the floor point the player walks
// to, and where (and which way) the avatar ends up sitting.
export type Seat = {
  id: string;
  label: string;
  rect: { x: number; y: number; w: number; h: number };
  at: { x: number; y: number };
  sit: { x: number; y: number };
  facing: "down" | "up" | "left" | "right";
};

const greenChair = (n: number, cx: number): Seat => ({
  id: `chair-green-${n}`,
  label: "the chair",
  rect: { x: cx - 48, y: 840, w: 96, h: 180 },
  at: { x: cx, y: 1090 },
  sit: { x: cx, y: 948 },
  facing: "up",
});

export const SEATS: Seat[] = [
  { id: "couch-red-1", label: "the red couch", rect: { x: 45, y: 900, w: 190, h: 260 }, at: { x: 300, y: 1050 }, sit: { x: 150, y: 1080 }, facing: "right" },
  { id: "couch-red-2", label: "the red couch", rect: { x: 45, y: 1160, w: 190, h: 270 }, at: { x: 300, y: 1300 }, sit: { x: 150, y: 1320 }, facing: "right" },
  { id: "armchair-red-1", label: "the armchair", rect: { x: 495, y: 950, w: 140, h: 225 }, at: { x: 720, y: 1080 }, sit: { x: 545, y: 1090 }, facing: "left" },
  { id: "armchair-red-2", label: "the armchair", rect: { x: 490, y: 1245, w: 145, h: 165 }, at: { x: 720, y: 1300 }, sit: { x: 540, y: 1320 }, facing: "left" },
  { id: "beanbag", label: "the beanbag", rect: { x: 215, y: 1420, w: 260, h: 345 }, at: { x: 350, y: 1390 }, sit: { x: 345, y: 1600 }, facing: "down" },
  greenChair(1, 902),
  greenChair(2, 1092),
  greenChair(3, 1332),
  greenChair(4, 1512),
  { id: "couch-teal-1", label: "the teal couch", rect: { x: 700, y: 300, w: 100, h: 290 }, at: { x: 880, y: 450 }, sit: { x: 750, y: 450 }, facing: "right" },
  { id: "couch-teal-2", label: "the teal couch", rect: { x: 820, y: 610, w: 180, h: 110 }, at: { x: 905, y: 560 }, sit: { x: 905, y: 690 }, facing: "up" },
  { id: "couch-teal-3", label: "the teal couch", rect: { x: 1010, y: 610, w: 150, h: 70 }, at: { x: 1045, y: 560 }, sit: { x: 1085, y: 690 }, facing: "up" },
  // The ottomans open on click; C next to one sits on it.
  { id: "ottoman-1", label: "the ottoman", rect: { x: 935, y: 450, w: 90, h: 145 }, at: { x: 900, y: 520 }, sit: { x: 978, y: 520 }, facing: "right" },
  { id: "ottoman-2", label: "the ottoman", rect: { x: 1335, y: 370, w: 110, h: 140 }, at: { x: 1390, y: 540 }, sit: { x: 1378, y: 455 }, facing: "left" },
  { id: "armchair-green", label: "the green armchair", rect: { x: 1465, y: 190, w: 110, h: 265 }, at: { x: 1500, y: 530 }, sit: { x: 1525, y: 400 }, facing: "left" },
  { id: "stool-1", label: "the white chair", rect: { x: 500, y: 200, w: 95, h: 150 }, at: { x: 430, y: 330 }, sit: { x: 548, y: 265 }, facing: "down" },
  { id: "stool-2", label: "the white chair", rect: { x: 500, y: 365, w: 95, h: 180 }, at: { x: 430, y: 500 }, sit: { x: 548, y: 440 }, facing: "down" },
  { id: "office-chair", label: "the desk chair", rect: { x: 90, y: 280, w: 110, h: 270 }, at: { x: 280, y: 430 }, sit: { x: 135, y: 420 }, facing: "left" },
  { id: "booth-1", label: "the booth", rect: { x: 1110, y: 1480, w: 90, h: 290 }, at: { x: 1155, y: 1390 }, sit: { x: 1170, y: 1650 }, facing: "right" },
  { id: "booth-2", label: "the booth", rect: { x: 1395, y: 1480, w: 70, h: 290 }, at: { x: 1430, y: 1390 }, sit: { x: 1415, y: 1650 }, facing: "left" },
  { id: "booth-3", label: "the booth", rect: { x: 1530, y: 1480, w: 70, h: 290 }, at: { x: 1565, y: 1390 }, sit: { x: 1580, y: 1650 }, facing: "right" },
  { id: "booth-4", label: "the booth", rect: { x: 1810, y: 1480, w: 75, h: 290 }, at: { x: 1845, y: 1390 }, sit: { x: 1830, y: 1650 }, facing: "left" },
];

export type NpcId = "tim" | "lorie" | "jules";

export type Npc = {
  id: NpcId;
  name: string;
  // Feet center on the lab floor.
  at: { x: number; y: number };
  height: number;
  // Drawn from avatar parts like a player instead of a fixed image.
  avatar?: AvatarConfig;
};

export const NPCS: Npc[] = [
  { id: "lorie", name: "Lorie", at: { x: 380, y: 700 }, height: 200 },
  { id: "tim", name: "Tim", at: { x: 2140, y: 1100 }, height: 220 },
  {
    id: "jules",
    name: "Jules",
    at: { x: 1760, y: 1230 },
    height: 200,
    avatar: { skinTone: "olive", eyeColor: "brown", hairColor: "chestnut", hairstyle: "curls", outfit: "dali", item: "glasses" },
  },
];

// Pieces of the lab art cut out to draw in front of anyone whose feet are
// above baseY: things people walk behind, and the front edge of seats.
export type Occluder = { id: string; x: number; y: number; baseY: number; pod?: string };

export const OCCLUDERS: Occluder[] = [
  { id: "whiteboard", x: 472, y: 720, baseY: 1005 },
  { id: "tree", x: 2204, y: 752, baseY: 1120 },
  { id: "plant", x: 148, y: 744, baseY: 880 },
  { id: "armchair-1", x: 490, y: 946, baseY: 1170 },
  { id: "armchair-2", x: 484, y: 1170, baseY: 1410 },
  { id: "armchair-green-back", x: 1546, y: 186, baseY: 460 },
  { id: "couch-teal-back", x: 682, y: 240, baseY: 600 },
  { id: "office-chair-arm", x: 102, y: 394, baseY: 430 },
  { id: "booth-1-back", x: 1080, y: 1400, baseY: 1790 },
  { id: "booth-2-back", x: 1464, y: 1400, baseY: 1790 },
  { id: "booth-3-back", x: 1500, y: 1400, baseY: 1790 },
  { id: "booth-4-back", x: 1882, y: 1400, baseY: 1790 },
  { id: "chair-green-1", x: 854, y: 830, baseY: 975 },
  { id: "chair-green-2", x: 1044, y: 840, baseY: 975 },
  { id: "chair-green-3", x: 1284, y: 840, baseY: 975 },
  { id: "chair-green-4", x: 1464, y: 840, baseY: 975 },
  { id: "pod-appa-chair", x: 924, y: 1606, baseY: 1705, pod: "pod-appa" },
  { id: "pod-momo-chair", x: 1938, y: 1608, baseY: 1705, pod: "pod-momo" },
];

// Rectangles the avatar's feet can't enter: walls, counters and furniture.
export const BLOCKED: { x: number; y: number; w: number; h: number }[] = [
  // Back wall, kitchen and counters across the top.
  { x: 0, y: 0, w: 2400, h: 280 },
  // Desk corner, top left.
  { x: 0, y: 250, w: 210, h: 350 },
  // Plant by the whiteboard.
  { x: 155, y: 800, w: 95, h: 85 },
  // Tall shelf and the teal couch: arm, then the seat row.
  { x: 600, y: 280, w: 90, h: 390 },
  { x: 690, y: 280, w: 115, h: 520 },
  { x: 805, y: 590, w: 365, h: 150 },
  // Coffee table and the ottomans on the rug.
  { x: 1065, y: 330, w: 240, h: 270 },
  { x: 935, y: 450, w: 90, h: 145 },
  { x: 1335, y: 370, w: 110, h: 140 },
  // Long table, padded by half a body at its ends, down past the chairs tucked under it.
  { x: 725, y: 740, w: 950, h: 285 },
  // Green armchair, wall divider and the counter's end.
  { x: 1465, y: 280, w: 110, h: 180 },
  { x: 1570, y: 280, w: 60, h: 260 },
  { x: 1625, y: 280, w: 95, h: 195 },
  { x: 1745, y: 280, w: 475, h: 25 },
  // Big work table, right side, padded so arms stay off its edges, less on the left to keep the walkway by the counter open.
  { x: 1780, y: 390, w: 525, h: 460 },
  // Potted tree, right side.
  { x: 2235, y: 990, w: 135, h: 130 },
  // Whiteboard on its stand.
  { x: 470, y: 830, w: 175, h: 180 },
  // Red couch, side table and armchairs in the lounge.
  { x: 40, y: 900, w: 200, h: 530 },
  { x: 355, y: 960, w: 120, h: 200 },
  // Each armchair on its own: the gap between them is open floor behind the lower one's backrest.
  // Padded by half a body on the right so nobody stands half inside the backrest.
  { x: 490, y: 1000, w: 200, h: 170 },
  { x: 490, y: 1250, w: 200, h: 160 },
  // The sliver between the lower armchair and pod APPA is too narrow to stand in.
  { x: 640, y: 1360, w: 25, h: 60 },
  // Pods and the booth seating along the bottom.
  { x: 665, y: 1360, w: 420, h: 432 },
  { x: 1085, y: 1440, w: 820, h: 352 },
  { x: 1905, y: 1360, w: 420, h: 432 },
  { x: 2325, y: 1360, w: 75, h: 432 },
];

export function isBlocked(x: number, y: number): boolean {
  if (x < 20 || x > WORLD.width - 20 || y < 0 || y > WORLD.height - 16) return true;
  if (
    NPCS.some((n) => Math.abs(x - n.at.x) < 70 && y > n.at.y - 50 && y < n.at.y + 20)
  ) {
    return true;
  }
  return BLOCKED.some((b) => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h);
}

export type Hotspot =
  | { kind: "interactable"; target: Interactable; dist: number }
  | { kind: "npc"; target: Npc; dist: number }
  | { kind: "seat"; target: Seat; dist: number };

// What a CLICK at a world point hits: the interactable's visible art or an
// NPC's body. More generous than proximity because the player clicks the
// drawing, not the walk-up point.
export function hotspotAtPoint(x: number, y: number): Hotspot | null {
  const pad = 14;
  for (const target of INTERACTABLES) {
    const r = target.rect;
    if (x >= r.x - pad && x <= r.x + r.w + pad && y >= r.y - pad && y <= r.y + r.h + pad) {
      return { kind: "interactable", target, dist: 0 };
    }
  }
  for (const target of NPCS) {
    // The box extends above the head so a quest marker click counts too.
    if (Math.abs(x - target.at.x) <= 80 && y >= target.at.y - target.height - 80 && y <= target.at.y + 24) {
      return { kind: "npc", target, dist: 0 };
    }
  }
  for (const target of SEATS) {
    const r = target.rect;
    if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) {
      return { kind: "seat", target, dist: 0 };
    }
  }
  return null;
}

// The closest thing within reach of the avatar's feet, if any.
export function nearestHotspot(x: number, y: number): Hotspot | null {
  let best: Hotspot | null = null;
  const consider = (spot: Hotspot) => {
    if (spot.dist <= INTERACT_RADIUS && (!best || spot.dist < best.dist)) best = spot;
  };
  for (const target of INTERACTABLES)
    consider({ kind: "interactable", target, dist: Math.hypot(x - target.at.x, y - target.at.y) });
  for (const target of NPCS)
    consider({ kind: "npc", target, dist: Math.hypot(x - target.at.x, y - target.at.y) });
  for (const target of SEATS)
    consider({ kind: "seat", target, dist: Math.hypot(x - target.at.x, y - target.at.y) });
  return best;
}
