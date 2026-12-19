// The pixel avatar is composited from Sophie's sprite sheets in
// app/assets/alumni-lab/avatar/: a base body whose skin and irises are
// painted in known flat grays, plus one hair layer per style. Tinting is an
// exact palette swap on those grays, so the art stays untouched and any skin
// or eye color works. Catalog keys are the contract stored on PixelAvatar.

export const SKIN_TONES = [
  { key: "porcelain", label: "Porcelain", base: "#f8dcc8", shade: "#e0bda3" },
  { key: "fair", label: "Fair", base: "#f1c9a5", shade: "#d8a87e" },
  { key: "tan", label: "Tan", base: "#dfa97c", shade: "#c08a5c" },
  { key: "olive", label: "Olive", base: "#c48e5c", shade: "#a26f41" },
  { key: "brown", label: "Brown", base: "#9c6b3f", shade: "#7c5230" },
  { key: "deep", label: "Deep", base: "#6e4428", shade: "#54311c" },
] as const;

export const EYE_COLORS = [
  { key: "brown", label: "Brown", dark: "#4a2e1b", light: "#7a4e2e" },
  { key: "hazel", label: "Hazel", dark: "#5c4a1e", light: "#8f7639" },
  { key: "green", label: "Green", dark: "#2f5a2e", light: "#4f8a4b" },
  { key: "blue", label: "Blue", dark: "#28507f", light: "#4a7cb5" },
  { key: "gray", label: "Gray", dark: "#4c525c", light: "#7d8591" },
  { key: "amber", label: "Amber", dark: "#7a4e12", light: "#b57a24" },
] as const;

export const HAIR_COLORS = [
  { key: "black", label: "Black", base: "#35353a" },
  { key: "brown", label: "Brown", base: "#5d4030" },
  { key: "chestnut", label: "Chestnut", base: "#7b4f2e" },
  { key: "blonde", label: "Blonde", base: "#c79a52" },
  { key: "auburn", label: "Auburn", base: "#8a3f26" },
  { key: "silver", label: "Silver", base: "#a2a2a8" },
] as const;

// A price above 0 puts a style in the store; free styles are in everyone's closet.
export const HAIRSTYLES: readonly { key: string; label: string; asset: string; price: number; group: string }[] = [
  { key: "short", label: "Short", asset: "hair-1", price: 0, group: "short" },
  { key: "bob", label: "Bob", asset: "hair-2", price: 0, group: "long" },
  { key: "wavy", label: "Wavy", asset: "hair-3", price: 0, group: "long" },
  { key: "bangs", label: "Bangs", asset: "hair-4", price: 0, group: "short" },
  { key: "messy", label: "Messy", asset: "hair-5", price: 0, group: "short" },
  { key: "longbob", label: "Long bob", asset: "hair-6", price: 0, group: "long" },
  { key: "sideswept", label: "Side swept", asset: "hair-7", price: 0, group: "short" },
  { key: "bun", label: "Bun", asset: "hair-8", price: 0, group: "updo" },
  { key: "curls", label: "Curls", asset: "hair-9", price: 0, group: "updo" },
];

// Outfits recolor the sweater in every pose; null keeps the white DALI sweater.
export const OUTFITS: readonly { key: string; label: string; color: string | null; price: number; group: string }[] = [
  { key: "dali", label: "DALI white", color: null, price: 0, group: "sweatshirt" },
];

// Subcategory names for the store's filter row, keyed by each option's group.
export const GROUP_LABELS: Record<string, string> = {
  short: "Short",
  long: "Long",
  updo: "Updos",
  sweatshirt: "Sweatshirts",
  face: "Face",
  glasses: "Glasses",
};

export const ITEMS: readonly { key: string; label: string; price: number; group?: string }[] = [
  { key: "none", label: "Nothing", price: 0 },
  { key: "blush", label: "Blush", price: 5, group: "face" },
  { key: "glasses", label: "Glasses", price: 10, group: "glasses" },
  { key: "sunglasses", label: "Sunglasses", price: 15, group: "glasses" },
];

export type StoreKind = "hair" | "outfit" | "item";
export type StoreEntry = { id: string; kind: StoreKind; key: string; label: string; price: number };

export const STORE: readonly StoreEntry[] = [
  ...HAIRSTYLES.filter((h) => h.price > 0).map((h) => ({ id: `hair:${h.key}`, kind: "hair" as const, key: h.key, label: h.label, price: h.price })),
  ...OUTFITS.filter((o) => o.price > 0).map((o) => ({ id: `outfit:${o.key}`, kind: "outfit" as const, key: o.key, label: o.label, price: o.price })),
  ...ITEMS.filter((i) => i.price > 0).map((i) => ({ id: `item:${i.key}`, kind: "item" as const, key: i.key, label: i.label, price: i.price })),
];

export const STARTING_COINS = 20;
export const COINS_PER_ANSWER = 5;
export const QUEST_COMPLETE_COINS = 25;

export function storeEntry(id: unknown): StoreEntry | null {
  return STORE.find((e) => e.id === id) ?? null;
}

// Store ids the config wears without owning them. An empty list means it can be saved.
export function unownedParts(config: AvatarConfig, owned: readonly string[]): string[] {
  const worn = [`hair:${config.hairstyle}`, `outfit:${config.outfit ?? "dali"}`, `item:${config.item ?? "none"}`];
  return worn.filter((id) => storeEntry(id) !== null && !owned.includes(id));
}

export type SkinToneKey = (typeof SKIN_TONES)[number]["key"];
export type EyeColorKey = (typeof EYE_COLORS)[number]["key"];
export type HairColorKey = (typeof HAIR_COLORS)[number]["key"];
export type HairstyleKey = string;

// Each color is a catalog key or a custom "#rrggbb" the member picked.
export type AvatarConfig = {
  skinTone: string;
  eyeColor: string;
  hairColor: string;
  hairstyle: HairstyleKey;
  outfit?: string;
  item?: string;
};

export const DEFAULT_AVATAR: AvatarConfig = {
  skinTone: "fair",
  eyeColor: "brown",
  hairColor: "black",
  hairstyle: "bob",
  outfit: "dali",
  item: "none",
};

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

function isColorValue(catalog: readonly { key: string }[], v: unknown): v is string {
  return typeof v === "string" && (catalog.some((c) => c.key === v) || HEX_COLOR.test(v));
}

// A saved avatar, with a top that's no longer sold swapped for the DALI sweatshirt.
export function storedAvatar(value: unknown): AvatarConfig | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  const outfit = v.outfit === undefined || v.outfit === null || OUTFITS.some((o) => o.key === v.outfit) ? v.outfit ?? undefined : "dali";
  const config = { ...v, outfit };
  return isAvatarConfig(config) ? config : null;
}

export function isAvatarConfig(value: unknown): value is AvatarConfig {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    isColorValue(SKIN_TONES, v.skinTone) &&
    isColorValue(EYE_COLORS, v.eyeColor) &&
    isColorValue(HAIR_COLORS, v.hairColor) &&
    HAIRSTYLES.some((h) => h.key === v.hairstyle) &&
    (v.outfit === undefined || OUTFITS.some((o) => o.key === v.outfit)) &&
    (v.item === undefined || ITEMS.some((i) => i.key === v.item))
  );
}

// The sheets are 1600x2500 drawn in 25px blocks; the repo copies are 1/5 size.
export const SPRITE = { width: 320, height: 500 } as const;

// Exact grays painted in the sheets. Hands (and the ear highlight) use their
// own gray, distinct from the sweater's fold shading at (206,205,205). The
// sclera grays are remapped relative to the skin tone so eye whites don't
// glare against darker skin. Hair sheets shade with the SRC_HAIR_* grays.
const SRC_SKIN = "183,181,178";
const SRC_SKIN_SHADE = "141,136,131";
const SRC_HAND = "210,210,210";
const SRC_MOUTH = "102,102,102";
const SRC_IRIS_DARK = "69,66,66";
const SRC_IRIS_LIGHT = "91,91,91";
const SRC_SCLERA = "244,243,243";
const SRC_SCLERA_SHADE = "223,220,220";
const SRC_HAIR = [
  ["52,52,52", 1],
  ["33,31,31", 0.62],
  ["30,28,28", 0.56],
  ["28,27,27", 0.53],
  ["20,20,20", 0.38],
] as const;

export type Rgb = [number, number, number];

export function hexToRgb(hex: string): Rgb {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function darken([r, g, b]: Rgb, factor: number): Rgb {
  return [Math.round(r * factor), Math.round(g * factor), Math.round(b * factor)];
}

function toward([r, g, b]: Rgb, [tr, tg, tb]: Rgb, t: number): Rgb {
  return [
    Math.round(r + (tr - r) * t),
    Math.round(g + (tg - g) * t),
    Math.round(b + (tb - b) * t),
  ];
}

const WHITE: Rgb = [255, 255, 255];

// A stored color is a catalog key or a custom hex; unknown stored keys fall
// back to the default entry so an old row still renders.
export function resolveSkin(value: string): { base: Rgb; shade: Rgb } {
  if (HEX_COLOR.test(value)) {
    const base = hexToRgb(value);
    return { base, shade: darken(base, 0.8) };
  }
  const tone = SKIN_TONES.find((s) => s.key === value) ?? SKIN_TONES[1];
  return { base: hexToRgb(tone.base), shade: hexToRgb(tone.shade) };
}

export function resolveEye(value: string): { dark: Rgb; light: Rgb } {
  if (HEX_COLOR.test(value)) {
    const light = hexToRgb(value);
    return { light, dark: darken(light, 0.62) };
  }
  const eye = EYE_COLORS.find((e) => e.key === value) ?? EYE_COLORS[0];
  return { dark: hexToRgb(eye.dark), light: hexToRgb(eye.light) };
}

export function resolveHair(value: string): Rgb {
  if (HEX_COLOR.test(value)) return hexToRgb(value);
  return hexToRgb((HAIR_COLORS.find((h) => h.key === value) ?? HAIR_COLORS[0]).base);
}

// Source color -> replacement, keyed "r,g,b".
export function avatarPaletteMap(config: AvatarConfig): Record<string, Rgb> {
  const skin = resolveSkin(config.skinTone);
  const eye = resolveEye(config.eyeColor);
  const hair = resolveHair(config.hairColor);
  const map: Record<string, Rgb> = {
    [SRC_SKIN]: skin.base,
    [SRC_SKIN_SHADE]: skin.shade,
    [SRC_HAND]: skin.base,
    [SRC_MOUTH]: darken(skin.base, 0.55),
    [SRC_IRIS_DARK]: eye.dark,
    [SRC_IRIS_LIGHT]: eye.light,
    [SRC_SCLERA]: toward(skin.base, WHITE, 0.78),
    [SRC_SCLERA_SHADE]: toward(skin.base, WHITE, 0.6),
  };
  for (const [src, factor] of SRC_HAIR) map[src] = darken(hair, factor);
  return map;
}

// In-place exact-match palette swap over RGBA bytes. Transparent pixels and
// colors outside the map are untouched.
export function swapPalette(data: Uint8ClampedArray, map: Record<string, Rgb>) {
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    const target = map[`${data[i]},${data[i + 1]},${data[i + 2]}`];
    if (target) {
      data[i] = target[0];
      data[i + 1] = target[1];
      data[i + 2] = target[2];
    }
  }
}

const SHIRT_GRAYS = new Set([
  "254,253,253", "254,251,251", "250,250,250", "237,237,237", "226,226,226",
  "218,219,218", "208,208,208", "206,205,205", "201,200,199", "193,190,188",
]);
// Eye glints and knuckle highlights use the same grays in patches smaller than this.
const MIN_SHIRT_PATCH = 20;

// Dyes the sweater: every patch of sweater gray big enough to be cloth takes
// the color, darkened where the gray is darker so the folds keep their shading.
export function recolorShirt(data: Uint8ClampedArray, width: number, height: number, color: Rgb) {
  const seen = new Uint8Array(width * height);
  const isShirt = (i: number) =>
    data[i * 4 + 3] !== 0 && SHIRT_GRAYS.has(`${data[i * 4]},${data[i * 4 + 1]},${data[i * 4 + 2]}`);
  for (let start = 0; start < width * height; start++) {
    if (seen[start] || !isShirt(start)) continue;
    seen[start] = 1;
    const patch = [start];
    for (let k = 0; k < patch.length; k++) {
      const i = patch[k];
      const x = i % width;
      const y = (i - x) / width;
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const j = ny * width + nx;
        if (!seen[j] && isShirt(j)) {
          seen[j] = 1;
          patch.push(j);
        }
      }
    }
    if (patch.length < MIN_SHIRT_PATCH) continue;
    for (const i of patch) {
      const f = Math.max(0.45, 1 - (1 - data[i * 4] / 254) * 2.2);
      data[i * 4] = Math.round(color[0] * f);
      data[i * 4 + 1] = Math.round(color[1] * f);
      data[i * 4 + 2] = Math.round(color[2] * f);
    }
  }
}

export function outfitColor(key: string | undefined): Rgb | null {
  const color = OUTFITS.find((o) => o.key === key)?.color;
  return color ? hexToRgb(color) : null;
}

export type AvatarAssets = {
  base: string;
  walkDown: string;
  walkSide: string;
  walkUp: string;
  sit: Record<Heading, string>;
  dance?: string;
  hair: Record<string, string>;
  hairSide: Record<string, string>;
  hairBack: Record<string, string>;
  items?: Record<string, { front: string; side: string }>;
};

// The base sheet is a strip of idle frames at 1/5 of SPRITE size. Each entry
// is how far the head sits below its resting spot, in strip pixels, so the
// hair layer can follow it.
export const IDLE_HEAD_DIPS = [0, 0, 1, 3, 3, 1, 0, 0, 0] as const;
export const IDLE_FRAME_MS = 150;
const STRIP_SCALE = 5;

export function idleFrameIndex(now: number): number {
  return Math.floor(now / IDLE_FRAME_MS) % IDLE_HEAD_DIPS.length;
}

// Hair shift per walk-toward-camera frame, [x, y] in strip pixels.
export const WALK_DOWN_HAIR = [
  [0, 1], [0, 1], [0, 0], [-1, 0], [-2, 1], [-2, 1], [-1, 0], [0, 0],
] as const;
// The walk-to-the-right strip; walking left mirrors it.
export const WALK_SIDE_DIPS = [0, 0, 1, 1, 0, 0, 0, 1, 1] as const;
export const WALK_UP_HAIR = [
  [0, -1], [0, -1], [0, 0], [0, 1], [-1, 0], [-1, -1], [-1, 0], [-1, 1], [0, 0],
] as const;
export const HEADINGS = ["down", "up", "left", "right"] as const;
export type Heading = (typeof HEADINGS)[number];

export function isHeading(value: unknown): value is Heading {
  return HEADINGS.some((h) => h === value);
}

// Head shift per sitting-down frame for each heading, [x, y] in strip pixels.
export const SIT_HAIR: Record<Heading, readonly (readonly [number, number])[]> = {
  down: [[0, 0], [0, 0], [0, 0], [0, 4], [-1, 13], [-1, 13], [-1, 13], [-1, 13], [-1, 13]],
  up: [[0, -1], [0, 5], [0, 13], [0, 17], [0, 17], [0, 17], [0, 17], [0, 17], [0, 17]],
  left: [[1, 0], [0, 0], [-1, 6], [-1, 13], [-1, 18], [1, 18], [1, 18], [1, 18], [1, 18]],
  right: [[0, 0], [0, 0], [0, 0], [-1, 2], [-5, 16], [-8, 16], [-9, 16], [-9, 16], [-9, 16]],
};
export const WALK_FRAME_MS = 100;

// Sitting down plays once and holds the last frame.
// Hair shift per dance frame, [x, y] in strip pixels, measured from the head in each frame.
export const DANCE_HAIR = [[0, 0], [-2, 3], [-4, 5], [-1, 3], [3, 5], [3, 4], [0, 3], [-4, 5], [-4, 4]] as const;
export const DANCE_FRAME_MS = 110;

export function danceFrameIndex(ms: number): number {
  return Math.floor(Math.max(ms, 0) / DANCE_FRAME_MS) % DANCE_HAIR.length;
}

export function sitFrameIndex(ms: number): number {
  return Math.min(Math.max(Math.floor(ms / WALK_FRAME_MS), 0), SIT_HAIR.down.length - 1);
}

export function walkFrameIndex(ms: number, count: number = WALK_DOWN_HAIR.length): number {
  return Math.floor(ms / WALK_FRAME_MS) % count;
}

// One composited canvas per animation frame.
export type AvatarSprites = {
  frames: HTMLCanvasElement[];
  walkDown: HTMLCanvasElement[];
  walkSide: HTMLCanvasElement[];
  walkUp: HTMLCanvasElement[];
  sit: Record<Heading, HTMLCanvasElement[]>;
  dance?: HTMLCanvasElement[];
};

// Content geometry inside the 320x500 frame: the sheets carry wide transparent
// margins, so the scene crops to this box and scales by body height (hair can
// poke above it). Standing feet sit at feetY; stepping and sitting feet reach below it.
export const SPRITE_VIEW = { x: 0, y: 45, w: 320, h: 375, bodyTop: 80, feetY: 390 } as const;

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

function tintedLayer(
  img: HTMLImageElement,
  map: Record<string, Rgb>,
  sourceX?: number,
  shirt?: Rgb | null,
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement("canvas");
  canvas.width = SPRITE.width;
  canvas.height = SPRITE.height;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  if (sourceX !== undefined && shirt) {
    const w = SPRITE.width / STRIP_SCALE;
    const h = SPRITE.height / STRIP_SCALE;
    const small = document.createElement("canvas");
    small.width = w;
    small.height = h;
    const sctx = small.getContext("2d")!;
    sctx.drawImage(img, sourceX, 0, w, h, 0, 0, w, h);
    const frame = sctx.getImageData(0, 0, w, h);
    swapPalette(frame.data, map);
    recolorShirt(frame.data, w, h, shirt);
    sctx.putImageData(frame, 0, 0);
    ctx.drawImage(small, 0, 0, SPRITE.width, SPRITE.height);
    return { canvas, ctx };
  }
  if (sourceX === undefined) {
    ctx.drawImage(img, 0, 0, SPRITE.width, SPRITE.height);
  } else {
    const w = SPRITE.width / STRIP_SCALE;
    const h = SPRITE.height / STRIP_SCALE;
    ctx.drawImage(img, sourceX, 0, w, h, 0, 0, SPRITE.width, SPRITE.height);
  }
  const image = ctx.getImageData(0, 0, SPRITE.width, SPRITE.height);
  swapPalette(image.data, map);
  ctx.putImageData(image, 0, 0);
  return { canvas, ctx };
}

// Builds the tinted, hair-composited idle frames for a config.
export async function buildAvatarSprite(
  config: AvatarConfig,
  assets: AvatarAssets,
): Promise<AvatarSprites> {
  const style = HAIRSTYLES.find((h) => h.key === config.hairstyle) ?? HAIRSTYLES[0];
  const [baseImg, walkImg, sideImg, sideHairImg, upImg, backHairImg, sitDown, sitUp, sitLeft, sitRight, hairImg] = await Promise.all([
    loadImage(assets.base),
    loadImage(assets.walkDown),
    loadImage(assets.walkSide),
    loadImage(assets.hairSide[style.asset]),
    loadImage(assets.walkUp),
    loadImage(assets.hairBack[style.asset]),
    loadImage(assets.sit.down),
    loadImage(assets.sit.up),
    loadImage(assets.sit.left),
    loadImage(assets.sit.right),
    loadImage(assets.hair[style.asset]),
  ]);
  const danceImg = assets.dance ? await loadImage(assets.dance).catch(() => null) : null;
  const map = avatarPaletteMap(config);
  const shirt = outfitColor(config.outfit);
  const hair = tintedLayer(hairImg, map);
  const sideHair = tintedLayer(sideHairImg, map, 0);
  const backHair = tintedLayer(backHairImg, map, 0);
  const itemArt = config.item && config.item !== "none" ? assets.items?.[config.item] : undefined;
  const [itemFront, itemSide] = itemArt
    ? await Promise.all([loadImage(itemArt.front), loadImage(itemArt.side)]).then((imgs) => imgs.map((img) => tintedLayer(img, {}, 0)))
    : [null, null];
  const worn = new Map([[hair, itemFront], [sideHair, itemSide], [backHair, null]]);
  const compose = (strip: HTMLImageElement, i: number, dx: number, dy: number, top = hair, mirror = false) => {
    const frame = tintedLayer(strip, map, (i * SPRITE.width) / STRIP_SCALE, shirt);
    if (mirror) {
      frame.ctx.save();
      frame.ctx.translate(SPRITE.width, 0);
      frame.ctx.scale(-1, 1);
    }
    const x = (mirror ? -dx : dx) * STRIP_SCALE;
    frame.ctx.drawImage(top.canvas, x, dy * STRIP_SCALE);
    const item = worn.get(top);
    if (item) frame.ctx.drawImage(item.canvas, x, dy * STRIP_SCALE);
    if (mirror) frame.ctx.restore();
    return frame.canvas;
  };
  return {
    frames: IDLE_HEAD_DIPS.map((dip, i) => compose(baseImg, i, 0, dip)),
    walkDown: WALK_DOWN_HAIR.map(([dx, dy], i) => compose(walkImg, i, dx, dy)),
    walkSide: WALK_SIDE_DIPS.map((dip, i) => compose(sideImg, i, 0, dip, sideHair)),
    walkUp: WALK_UP_HAIR.map(([dx, dy], i) => compose(upImg, i, dx, dy, backHair)),
    ...(danceImg ? { dance: DANCE_HAIR.map(([dx, dy], i) => compose(danceImg, i, dx, dy)) } : {}),
    sit: {
      down: SIT_HAIR.down.map(([dx, dy], i) => compose(sitDown, i, dx, dy)),
      up: SIT_HAIR.up.map(([dx, dy], i) => compose(sitUp, i, dx, dy, backHair)),
      left: SIT_HAIR.left.map(([dx, dy], i) => compose(sitLeft, i, dx, dy, sideHair, true)),
      right: SIT_HAIR.right.map(([dx, dy], i) => compose(sitRight, i, dx, dy, sideHair)),
    },
  };
}
