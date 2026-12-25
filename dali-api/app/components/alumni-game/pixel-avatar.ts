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
export const HAIRSTYLES: readonly { key: string; label: string; asset: string; price: number; group: string; rarity?: Rarity }[] = [
  { key: "short", label: "Short", asset: "hair-1", price: 0, group: "short" },
  { key: "bob", label: "Bob", asset: "hair-2", price: 0, group: "long" },
  { key: "wavy", label: "Wavy", asset: "hair-3", price: 0, group: "long" },
  { key: "bangs", label: "Bangs", asset: "hair-4", price: 0, group: "short" },
  { key: "messy", label: "Messy", asset: "hair-5", price: 0, group: "short" },
  { key: "longbob", label: "Long bob", asset: "hair-6", price: 0, group: "long" },
  { key: "sideswept", label: "Side swept", asset: "hair-7", price: 0, group: "short" },
  { key: "bun", label: "Bun", asset: "hair-8", price: 0, group: "updo" },
  { key: "curls", label: "Curls", asset: "hair-9", price: 0, group: "updo" },
  { key: "slick", label: "Slick back", asset: "hair-11", price: 60, group: "short", rarity: "B" },
  { key: "swept", label: "Swept up", asset: "hair-13", price: 200, group: "short", rarity: "A" },
  { key: "cloud", label: "Cloud curls", asset: "hair-14", price: 240, group: "short", rarity: "A" },
  { key: "waves", label: "Long waves", asset: "hair-15", price: 280, group: "long", rarity: "A" },
  { key: "sidetail", label: "Side ponytail", asset: "hair-16", price: 550, group: "updo", rarity: "S" },
  { key: "curlybuns", label: "Curly buns", asset: "hair-17", price: 650, group: "updo", rarity: "S" },
  { key: "ringlets", label: "Curly twin tails", asset: "hair-18", price: 850, group: "updo", rarity: "S" },
];

// Outfits recolor the sweater in every pose; null keeps the white DALI sweater.
export type Sleeves = "long" | "short" | "none";
export type Neck = "v" | "crew" | "scoop" | "off" | "sweetheart";
export type View = "front" | "back" | "right" | "left";
export type Pattern = "plain" | "stripes" | "ringer" | "dots" | "plaid" | "argyle" | "knit" | "puffer";

export type Top = {
  key: string;
  label: string;
  color: string | null;
  price: number;
  group: string;
  rarity?: Rarity;
  pattern?: Pattern;
  accent?: string;
  accent2?: string;
  dress?: boolean;
  ribbon?: string;
  backBow?: string;
  collar?: string;
  buttons?: string;
  zipper?: string;
  buckle?: boolean;
  vest?: string;
  skirt?: "full";
  petticoat?: string;
  hood?: boolean;
  jacket?: string;
  bare?: "abs" | "bra";
  apron?: string;
  sailor?: string;
  skirtColor?: string;
  pleats?: boolean;
  gi?: string;
  sash?: string;
  cuff?: string;
  bow?: string;
  sleeves?: Sleeves;
  neck?: Neck;
};

export const OUTFITS: readonly Top[] = [
  { key: "dali", label: "White top", color: null, price: 0, group: "tops" },
  { key: "black", label: "Black crewneck", color: "#3b3b46", neck: "crew", price: 40, group: "tops", rarity: "B" },
  { key: "red", label: "Red tee", color: "#c8434f", sleeves: "short", neck: "crew", price: 40, group: "tops", rarity: "B" },
  { key: "lilac", label: "White tank top", color: "#f2f5fb", sleeves: "none", neck: "scoop", price: 50, group: "tops", rarity: "B" },
  { key: "ringer", label: "Ringer tee", color: "#f2f5fb", accent: "#c8434f", pattern: "ringer", sleeves: "short", neck: "crew", price: 80, group: "tops", rarity: "B" },
  { key: "stripes", label: "Sailor stripes", color: "#f2f5fb", accent: "#2f4a86", pattern: "stripes", neck: "crew", price: 160, group: "tops", rarity: "A" },
  { key: "blouse", label: "Blouse", color: "#f2b8c6", sleeves: "short", neck: "crew", collar: "#fdf6ee", cuff: "#fdf6ee", bow: "#d8457a", price: 180, group: "tops", rarity: "A" },
  { key: "denimjacket", label: "Denim jacket", color: "#f2f5fb", jacket: "#7a9ccc", buttons: "#dfe3ea", neck: "crew", price: 300, group: "tops", rarity: "A" },
  { key: "hoodie", label: "Hoodie", color: "#e2b465", accent: "#f6dc9c", hood: true, neck: "crew", price: 200, group: "tops", rarity: "A" },
  { key: "flannel", label: "Flannel shirt", color: "#b83b3b", accent: "#4a2530", accent2: "#1c1820", pattern: "plaid", price: 260, group: "tops", rarity: "A" },
  { key: "vest", label: "Pinstripe vest", color: "#f2f5fb", vest: "#77767d", buttons: "#141318", sleeves: "short", neck: "crew", price: 280, group: "tops", rarity: "A" },
  { key: "puffer", label: "Puffer jacket", color: "#2b2a30", accent: "#55535e", accent2: "#121115", pattern: "puffer", hood: true, zipper: "#b9bcc6", neck: "crew", price: 700, group: "tops", rarity: "S" },
  { key: "abs", label: "Six pack", color: null, bare: "abs", price: 500, group: "tops", rarity: "S" },
  { key: "bra", label: "Six pack with black bra", color: null, bare: "bra", price: 500, group: "tops", rarity: "S" },
  { key: "knit", label: "Cozy knit sweater", color: "#b8353f", accent: "#f2f5fb", accent2: "#2f6b48", pattern: "knit", neck: "crew", price: 750, group: "tops", rarity: "S" },
  { key: "pinkdress", label: "Pink dress", color: "#e98aa6", sleeves: "none", neck: "off", price: 260, group: "dresses", rarity: "A", dress: true, backBow: "#d8457a" },
  { key: "stripedress", label: "Striped dress", color: "#f2f5fb", accent: "#c8434f", pattern: "stripes", sleeves: "short", neck: "crew", price: 300, group: "dresses", rarity: "A", dress: true },
  { key: "blackdress", label: "Little black dress", color: "#2e2e38", sleeves: "none", neck: "crew", price: 600, group: "dresses", rarity: "S", dress: true, collar: "#f2f5fb", buttons: "#08070a" },
  { key: "dotdress", label: "Polka dot dress", color: "#2f4a86", accent: "#f2f5fb", pattern: "dots", sleeves: "none", neck: "sweetheart", price: 700, group: "dresses", rarity: "S", dress: true, ribbon: "#f2f5fb", buckle: true, skirt: "full", petticoat: "#fdf6e6" },
  { key: "maiddress", label: "Maid dress", color: "#26252c", sleeves: "short", neck: "crew", collar: "#f4f4f6", cuff: "#f4f4f6", apron: "#f4f4f6", price: 800, group: "dresses", rarity: "S", dress: true, skirt: "full", petticoat: "#f4f4f6", backBow: "#f4f4f6" },
  { key: "sailordress", label: "Sailor dress", color: "#f6f7fb", sailor: "#24346e", bow: "#d8303c", skirtColor: "#2c4fb0", pleats: true, sleeves: "short", neck: "crew", cuff: "#24346e", price: 750, group: "dresses", rarity: "S", dress: true, skirt: "full" },
  { key: "tulledress", label: "White tulle dress", color: "#f2f5fb", accent: "#d6dbe6", pattern: "dots", sleeves: "none", neck: "sweetheart", price: 650, group: "dresses", rarity: "S", dress: true, skirt: "full", petticoat: "#c3cad8", ribbon: "#e4e8f0" },
  { key: "gi", label: "Training gi", color: "#2f4f9e", gi: "#f08a2c", sash: "#2f4f9e", sleeves: "short", neck: "crew", price: 650, group: "sets", rarity: "S" },
];

export type Cut = "pants" | "shorts" | "mini" | "skirt" | "flare";
export type Detail = "belt" | "pockets" | "cuffs" | "cargo" | "wash" | "jogger" | "drawstring";
export type Bottom = {
  key: string;
  label: string;
  color: string | null;
  cut: Cut;
  price: number;
  group: string;
  rarity?: Rarity;
  check?: string;
  details?: Detail[];
};

export const BOTTOMS: readonly Bottom[] = [
  { key: "pants", label: "Teal pants", color: null, cut: "pants", price: 0, group: "pants" },
  { key: "jeans", label: "Jeans", color: "#3d5f9a", cut: "pants", price: 50, group: "pants", rarity: "B", details: ["pockets", "cuffs"] },
  { key: "cargo", label: "Cargo jeans", color: "#4a4d57", cut: "pants", price: 220, group: "pants", rarity: "A", details: ["wash", "cargo", "cuffs"] },
  { key: "joggers", label: "Cargo joggers", color: "#3c3e44", cut: "pants", price: 240, group: "pants", rarity: "A", details: ["cargo", "drawstring", "jogger"] },
  { key: "blackpants", label: "Black pants", color: "#35353f", cut: "pants", price: 60, group: "pants", rarity: "B", details: ["belt"] },
  { key: "khakis", label: "Khakis", color: "#c4a676", cut: "pants", price: 70, group: "pants", rarity: "B", details: ["belt", "pockets"] },
  { key: "denimshorts", label: "Denim shorts", color: "#4a70ad", cut: "shorts", price: 70, group: "shorts", rarity: "B", details: ["cuffs"] },
  { key: "khakishorts", label: "Khaki shorts", color: "#c4a676", cut: "shorts", price: 80, group: "shorts", rarity: "B", details: ["belt"] },
  { key: "redshorts", label: "Red shorts", color: "#c8434f", cut: "shorts", price: 160, group: "shorts", rarity: "A" },
  { key: "denimmini", label: "Denim minishorts", color: "#5a80bd", cut: "mini", price: 90, group: "shorts", rarity: "B", details: ["pockets"] },
  { key: "blackmini", label: "Black minishorts", color: "#35353f", cut: "mini", price: 180, group: "shorts", rarity: "A", details: ["belt"] },
  { key: "pinkmini", label: "Pink minishorts", color: "#e98aa6", cut: "mini", price: 200, group: "shorts", rarity: "A" },
  { key: "blackskirt", label: "Black skirt", color: "#35353f", cut: "skirt", price: 150, group: "skirts", rarity: "A" },
  { key: "pinkskirt", label: "Pink skirt", color: "#e98aa6", cut: "skirt", price: 220, group: "skirts", rarity: "A" },
  { key: "flareskirt", label: "Flared midi skirt", color: "#6e4b40", cut: "flare", price: 260, group: "skirts", rarity: "A" },
  { key: "plaidskirt", label: "Plaid skirt", color: "#b94a4a", check: "#2f3a5a", cut: "skirt", price: 600, group: "skirts", rarity: "S" },
];

// Subcategory names for the store's filter row, keyed by each option's group.
export type Shoe = {
  key: string;
  label: string;
  color: string | null;
  price: number;
  group: string;
  rarity?: Rarity;
  sole?: string;
  boot?: boolean;
  stripes?: string[];
};

export const SHOES: readonly Shoe[] = [
  { key: "sneakers", label: "Navy sneakers", color: null, price: 0, group: "sneakers" },
  { key: "white", label: "White sneakers", color: "#e9ebf0", sole: "#a9aeb8", price: 50, group: "sneakers", rarity: "B" },
  { key: "red", label: "Red sneakers", color: "#c8434f", sole: "#f2f5fb", price: 60, group: "sneakers", rarity: "B" },
  { key: "pinkflats", label: "Pink flats", color: "#e98aa6", price: 70, group: "flats", rarity: "B" },
  { key: "loafers", label: "Brown loafers", color: "#7a4a2c", price: 90, group: "flats", rarity: "B" },
  { key: "brownboots", label: "Brown boots", color: "#6b4428", sole: "#2e1d14", boot: true, price: 180, group: "boots", rarity: "A" },
  { key: "blackboots", label: "Black boots", color: "#2a2930", sole: "#0f0e12", boot: true, price: 220, group: "boots", rarity: "A" },
  { key: "rainbow", label: "Rainbow sneakers", color: "#f2f5fb", sole: "#f2f5fb", stripes: ["#e45768", "#f0c04a", "#24b1b1", "#6b6fd6"], price: 600, group: "sneakers", rarity: "S" },
];

export const GROUP_LABELS: Record<string, string> = {
  short: "Short",
  long: "Long",
  updo: "Updos",
  tops: "Tops",
  dresses: "Dresses",
  sets: "Sets",
  pants: "Pants",
  shorts: "Shorts",
  skirts: "Skirts",
  sneakers: "Sneakers",
  flats: "Flats",
  boots: "Boots",
  face: "Face",
  glasses: "Glasses",
  hats: "Hats",
  wings: "Wings and tails",
  held: "Held",
  smiley: "Smiley",
  cute: "Cute",
  moods: "Moods",
  wild: "Wild",
};

export type Rarity = "S" | "A" | "B";

export type ItemArt = { front: string; side: string; back?: string; frontBehind?: string; sideBehind?: string };

type Option = { key: string; label: string; price: number; group?: string; rarity?: Rarity; slot?: string };

// Prices follow rarity: B 40 to 90, A 150 to 300, S 500 to 900.
export const FACES: readonly Option[] = [
  { key: "default", label: "Default", price: 0 },
  { key: "happy", label: "Happy", price: 40, group: "smiley", rarity: "B" },
  { key: "wink", label: "Wink", price: 40, group: "smiley", rarity: "B" },
  { key: "tongue", label: "Tongue out", price: 60, group: "smiley", rarity: "B" },
  { key: "laughing", label: "Laughing", price: 150, group: "smiley", rarity: "A" },
  { key: "kiss", label: "Kiss", price: 90, group: "smiley", rarity: "B" },
  { key: "lashes", label: "Lashes", price: 50, group: "cute", rarity: "B" },
  { key: "beauty", label: "Beauty mark", price: 50, group: "cute", rarity: "B" },
  { key: "soft", label: "Soft smile", price: 80, group: "cute", rarity: "B" },
  { key: "cat", label: "Cat smile", price: 80, group: "cute", rarity: "B" },
  { key: "sparkle", label: "Sparkle eyes", price: 600, group: "cute", rarity: "S" },
  { key: "sleepy", label: "Sleepy", price: 40, group: "moods", rarity: "B" },
  { key: "grumpy", label: "Grumpy", price: 60, group: "moods", rarity: "B" },
  { key: "teary", label: "Teary", price: 60, group: "moods", rarity: "B" },
  { key: "crying", label: "Crying", price: 150, group: "moods", rarity: "A" },
  { key: "nervous", label: "Nervous", price: 160, group: "moods", rarity: "A" },
  { key: "confused", label: "Confused", price: 70, group: "moods", rarity: "B" },
  { key: "smug", label: "Smug", price: 70, group: "moods", rarity: "B" },
  { key: "furious", label: "Furious", price: 200, group: "moods", rarity: "A" },
  { key: "hearts", label: "Heart eyes", price: 280, group: "wild", rarity: "A" },
  { key: "money", label: "Money eyes", price: 900, group: "wild", rarity: "S" },
  { key: "shocked", label: "Shocked", price: 220, group: "wild", rarity: "A" },
  { key: "dazed", label: "Dazed", price: 220, group: "wild", rarity: "A" },
];

export const ITEMS: readonly Option[] = [
  { key: "none", label: "Nothing", price: 0 },
  { key: "blush", label: "Blush", price: 40, group: "face", rarity: "B", slot: "cheeks" },
  { key: "clownnose", label: "Clown nose", price: 60, group: "face", rarity: "B", slot: "nose" },
  { key: "mustache", label: "Mustache", price: 60, group: "face", rarity: "B", slot: "lip" },
  { key: "beard", label: "Beard", price: 160, group: "face", rarity: "A", slot: "chin" },
  { key: "glasses", label: "Glasses", price: 80, group: "glasses", rarity: "B", slot: "eyes" },
  { key: "sunglasses", label: "Sunglasses", price: 280, group: "glasses", rarity: "A", slot: "eyes" },
  { key: "pixelshades", label: "Pixel shades", price: 700, group: "glasses", rarity: "S", slot: "eyes" },
  { key: "clownhat", label: "Clown hat", price: 90, group: "hats", rarity: "B", slot: "head" },
  { key: "strawhat", label: "Straw hat", price: 260, group: "hats", rarity: "A", slot: "head" },
  { key: "horns", label: "Devil horns", price: 200, group: "hats", rarity: "A", slot: "horns" },
  { key: "halo", label: "Angel halo", price: 220, group: "hats", rarity: "A", slot: "halo" },
  { key: "crown", label: "Crown", price: 750, group: "hats", rarity: "S", slot: "head" },
  { key: "tail", label: "Devil tail", price: 240, group: "wings", rarity: "A", slot: "tail" },
  { key: "wings", label: "Angel wings", price: 900, group: "wings", rarity: "S", slot: "back" },
  { key: "staff", label: "Magic staff", price: 280, group: "held", rarity: "A", slot: "hand" },
];

export type StoreKind = "hair" | "outfit" | "bottom" | "shoes" | "face" | "item";
export type StoreEntry = { id: string; kind: StoreKind; key: string; label: string; price: number; rarity?: Rarity };

export const STORE: readonly StoreEntry[] = [
  ...HAIRSTYLES.filter((h) => h.price > 0).map((h) => ({ id: `hair:${h.key}`, kind: "hair" as const, key: h.key, label: h.label, price: h.price, rarity: h.rarity })),
  ...OUTFITS.filter((o) => o.price > 0).map((o) => ({ id: `outfit:${o.key}`, kind: "outfit" as const, key: o.key, label: o.label, price: o.price, rarity: o.rarity })),
  ...BOTTOMS.filter((b) => b.price > 0).map((b) => ({ id: `bottom:${b.key}`, kind: "bottom" as const, key: b.key, label: b.label, price: b.price, rarity: b.rarity })),
  ...SHOES.filter((s) => s.price > 0).map((s) => ({ id: `shoes:${s.key}`, kind: "shoes" as const, key: s.key, label: s.label, price: s.price, rarity: s.rarity })),
  ...FACES.filter((f) => f.price > 0).map((f) => ({ id: `face:${f.key}`, kind: "face" as const, key: f.key, label: f.label, price: f.price, rarity: f.rarity })),
  ...ITEMS.filter((i) => i.price > 0).map((i) => ({ id: `item:${i.key}`, kind: "item" as const, key: i.key, label: i.label, price: i.price, rarity: i.rarity })),
];

export const STARTING_COINS = 20;
export const COINS_PER_ANSWER = 5;
export const QUEST_COMPLETE_COINS = 25;

export function storeEntry(id: unknown): StoreEntry | null {
  return STORE.find((e) => e.id === id) ?? null;
}

// Store ids the config wears without owning them. An empty list means it can be saved.
export function unownedParts(config: AvatarConfig, owned: readonly string[]): string[] {
  const worn = [
    `hair:${config.hairstyle}`,
    `outfit:${config.outfit ?? "dali"}`,
    `bottom:${config.bottom ?? "pants"}`,
    `shoes:${config.shoes ?? "sneakers"}`,
    `face:${config.face ?? "default"}`,
    ...wornItems(config).map((key) => `item:${key}`),
  ];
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
  bottom?: string;
  shoes?: string;
  face?: string;
  items?: string[];
  /** A look saved before accessories stacked. */
  item?: string;
};

// Accessories worn, read from either shape. Order follows how they're drawn.
export function wornItems(config: Pick<AvatarConfig, "items" | "item">): string[] {
  const keys = config.items ?? (config.item && config.item !== "none" ? [config.item] : []);
  return ITEMS.filter((i) => i.key !== "none" && keys.includes(i.key)).map((i) => i.key);
}

// Puts an accessory on, taking off whatever else sits in the same spot.
export function putOn(keys: readonly string[], key: string): string[] {
  if (key === "none") return [];
  const slot = ITEMS.find((i) => i.key === key)?.slot;
  return [...keys.filter((k) => k !== key && ITEMS.find((i) => i.key === k)?.slot !== slot), key];
}

export function takeOff(keys: readonly string[], key: string): string[] {
  return keys.filter((k) => k !== key);
}

function validItems(v: unknown): boolean {
  if (!Array.isArray(v)) return false;
  const known = v.every((k) => typeof k === "string" && k !== "none" && ITEMS.some((i) => i.key === k));
  const slots = v.map((k) => ITEMS.find((i) => i.key === k)?.slot);
  return known && new Set(v).size === v.length && new Set(slots).size === slots.length;
}

export const DEFAULT_AVATAR: AvatarConfig = {
  skinTone: "fair",
  eyeColor: "brown",
  hairColor: "black",
  hairstyle: "bob",
  outfit: "dali",
  bottom: "pants",
  items: [],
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
  const face = v.face === undefined || v.face === null || FACES.some((f) => f.key === v.face) ? v.face ?? undefined : "default";
  const items = Array.isArray(v.items)
    ? wornItems({ items: v.items.filter((k): k is string => typeof k === "string") })
    : typeof v.item === "string"
      ? wornItems({ item: v.item })
      : undefined;
  const { item: _legacy, ...rest } = v;
  const bottom = v.bottom === undefined || v.bottom === null || BOTTOMS.some((b) => b.key === v.bottom) ? v.bottom ?? undefined : "pants";
  const shoes = v.shoes === undefined || v.shoes === null || SHOES.some((s) => s.key === v.shoes) ? v.shoes ?? undefined : "sneakers";
  const config = { ...rest, outfit, bottom, shoes, face, ...(items ? { items } : {}) };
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
    (v.bottom === undefined || BOTTOMS.some((b) => b.key === v.bottom)) &&
    (v.shoes === undefined || SHOES.some((s) => s.key === v.shoes)) &&
    (v.face === undefined || FACES.some((f) => f.key === v.face)) &&
    (v.item === undefined || ITEMS.some((i) => i.key === v.item)) &&
    (v.items === undefined || validItems(v.items))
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
const SRC_HAIR_LIGHT = "74,74,74";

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
  map[SRC_HAIR_LIGHT] = toward(hair, WHITE, 0.25);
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
  const mask = shirtMask(data, width, height);
  for (let i = 0; i < width * height; i++) {
    if (!mask[i]) continue;
    const f = Math.max(0.45, 1 - (1 - data[i * 4] / 254) * 2.2);
    data[i * 4] = Math.round(color[0] * f);
    data[i * 4 + 1] = Math.round(color[1] * f);
    data[i * 4 + 2] = Math.round(color[2] * f);
  }
}

export function outfitColor(key: string | undefined): Rgb | null {
  const color = OUTFITS.find((o) => o.key === key)?.color;
  return color ? hexToRgb(color) : null;
}

export type ShoeLook = { color: Rgb; sole: Rgb | null; boot: boolean; stripes: Rgb[] };

export type Look = {
  shoe: ShoeLook | null;
  top: Rgb | null;
  pattern: Pattern;
  accent: Rgb | null;
  accent2: Rgb | null;
  dress: boolean;
  ribbon: Rgb | null;
  backBow: Rgb | null;
  collar: Rgb | null;
  buttons: Rgb | null;
  zipper: Rgb | null;
  buckle: boolean;
  vest: Rgb | null;
  full: boolean;
  petticoat: Rgb | null;
  hood: boolean;
  jacket: Rgb | null;
  bare: "abs" | "bra" | null;
  apron: Rgb | null;
  sailor: Rgb | null;
  skirtColor: Rgb | null;
  pleats: boolean;
  gi: Rgb | null;
  sash: Rgb | null;
  cuff: Rgb | null;
  bow: Rgb | null;
  sleeves: Sleeves;
  neck: Neck;
  cut: Cut;
  bottom: Rgb | null;
  check: Rgb | null;
  details: Detail[];
};

// What the body sheets need repainting for this config, or null for the plain white top and teal pants.
export function lookFor(config: Pick<AvatarConfig, "outfit" | "bottom" | "shoes">): Look | null {
  const top = OUTFITS.find((o) => o.key === config.outfit) ?? OUTFITS[0];
  const shoe = SHOES.find((s) => s.key === config.shoes);
  const bottom = BOTTOMS.find((b) => b.key === config.bottom) ?? BOTTOMS[0];
  const rgb = (hex: string | null | undefined) => (hex ? hexToRgb(hex) : null);
  const shirt = {
    top: rgb(top.color),
    pattern: top.pattern ?? "plain",
    accent: rgb(top.accent),
    accent2: rgb(top.accent2),
    sleeves: top.sleeves ?? "long",
    neck: top.neck ?? "v",
    collar: rgb(top.collar),
    buttons: rgb(top.buttons),
    zipper: rgb(top.zipper),
    buckle: top.buckle === true,
    vest: rgb(top.vest),
    full: top.skirt === "full",
    petticoat: rgb(top.petticoat),
    hood: top.hood === true,
    jacket: rgb(top.jacket),
    bare: top.bare ?? null,
    apron: rgb(top.apron),
    sailor: rgb(top.sailor),
    skirtColor: rgb(top.skirtColor),
    pleats: top.pleats === true,
    gi: rgb(top.gi),
    sash: rgb(top.sash),
    shoe: shoe?.color ? { color: hexToRgb(shoe.color), sole: rgb(shoe.sole), boot: shoe.boot === true, stripes: (shoe.stripes ?? []).map(hexToRgb) } : null,
    cuff: rgb(top.cuff),
    bow: rgb(top.bow),
  };
  const look: Look = top.dress
    ? { ...shirt, dress: true, ribbon: rgb(top.ribbon), backBow: rgb(top.backBow), cut: "skirt", bottom: rgb(top.color), check: null, details: [] }
    : top.gi
      ? { ...shirt, dress: false, ribbon: null, backBow: null, cut: "pants", bottom: rgb(top.gi), check: null, details: [] }
      : { ...shirt, dress: false, ribbon: null, backBow: null, cut: bottom.cut, bottom: rgb(bottom.color), check: rgb(bottom.check), details: bottom.details ?? [] };
  return look.top || look.shoe || look.bare || look.pattern !== "plain" || look.bottom || look.cut !== "pants" || look.sleeves !== "long" || look.neck !== "v" ? look : null;
}

// A cargo pocket: a flap over a patch, stitched in a darker line, as rows of shades.
const CARGO_SHADES: Record<string, number> = { f: 1.2, l: 0.55, p: 1.02 };
const CARGO_POCKET = ["ffff", "llll", "lppl", "lppl", "llll"];
// From the waist, one leg's pocket sits at the thigh and the other's at the knee.
const CARGO_HIGH = 2;
const CARGO_LOW = 5;
const SHORTS_LENGTH = 7;
const MINI_LENGTH = 3;
const BELT: Rgb = [74, 48, 34];
const BUCKLE: Rgb = [240, 192, 74];
const SKIRT_LENGTH = 4;
const DRAWSTRING: Rgb = [226, 226, 230];
// A jogger's ankle band only rings columns this close to the lowest hem, so the crotch stays plain.
const JOGGER_REACH = 2;
const FLARE_LENGTH = 8;
// A flared skirt stays fitted this many rows over the hips, then flares up to FLARE_MAX past the legs.
const FLARE_FITTED = 3;
const FLARE_MAX = 4;
// A full skirt falls to the knee and flares this far past the legs on each side.
const FULL_SKIRT_LENGTH = 6;
const FULL_FLARE = 5;
// A dress runs over the waist outline between top and bottom, up to this many pixels of it.
const WAIST_SEAM = 3;
// A tank's armhole runs this many rows down from the shoulder; its straps sit this wide beside a neckline this wide.
const ARMHOLE = 7;
// Shirtless tops: the pec line as rows below the shoulders, and the bra band and straps.
const PEC_LINE = 10;
const PEC_HALF = 6;
// Ab lines, as rows above the waist.
const ABS_ROWS = [3, 6, 9] as const;
const BRA_TOP = 8;
const BRA_STRAP = 5;
const BRA: Rgb = [24, 23, 28];
const BRA_SHINE: Rgb = [46, 45, 54];
// How many rows the vest's V neck runs down from the shoulders, showing the tee under it.
const VEST_V = 9;
// An off-shoulder top starts this many rows below the shoulders.
const OFF_SHOULDER = 5;
const STRAP = 3;
const NECK_HALF = 4;

// The torso's top row, center and width, measured a few rows below the shoulders.
function torsoAt(shirt: Uint8Array, width: number, height: number, depth: number) {
  let top = -1;
  for (let i = 0; i < width * height && top === -1; i++) if (shirt[i]) top = Math.floor(i / width);
  const row = (top + depth) * width;
  let sum = 0;
  let count = 0;
  for (let x = 0; top >= 0 && x < width; x++) if (shirt[row + x]) (sum += x), count++;
  const cx = count ? Math.round(sum / count) : Math.round(width / 2);
  let left = cx;
  let right = cx;
  while (left > 0 && shirt[row + left - 1]) left--;
  while (right < width - 1 && shirt[row + right + 1]) right++;
  return { top, cx, left, right };
}
// A sweetheart neckline: wide across the top, dipping to a point at the center.
const SWEETHEART: readonly [number, number][] = [
  ...[-4, -3, -2, -1, 0, 1, 2, 3, 4].map((dx) => [dx, 0] as [number, number]),
  [-1, 1], [0, 1], [1, 1],
  [0, 2],
];
// A rounded two-flap collar around a crew neck, as [dx, dy, shade] from the neckline's center.
const COLLAR: readonly [number, number, number][] = [
  ...[-5, -4, -3, 3, 4, 5].map((dx) => [dx, 0, 1] as [number, number, number]),
  ...[-5, -4, -3, -2, 2, 3, 4, 5].map((dx) => [dx, 1, 1] as [number, number, number]),
  ...[-5, -4, -3, -2, -1, 1, 2, 3, 4, 5].map((dx) => [dx, 2, 1] as [number, number, number]),
  ...[-4, -3, -2, 2, 3, 4].map((dx) => [dx, 3, 0.85] as [number, number, number]),
];
// The neck that shows between the collar's flaps.
const COLLAR_NECK: readonly [number, number][] = [[-2, 0], [-1, 0], [0, 0], [1, 0], [2, 0], [-1, 1], [0, 1], [1, 1], [0, 2]];
// The bow over the band's center, as [dx, dy, shade] from the band's lower row: loops, knot and tails.
const RIBBON_BOW: readonly [number, number, number][] = [
  [-2, -2, 1.1], [-1, -2, 1.1], [1, -2, 1.1], [2, -2, 1.1],
  [-2, -1, 1], [-1, -1, 0.9], [0, -1, 0.6], [1, -1, 0.9], [2, -1, 1],
  [-2, 0, 0.9], [0, 0, 0.6], [2, 0, 0.9],
  [-1, 1, 0.75], [1, 1, 0.75],
];
const OUTLINE: Rgb = [8, 7, 7];
// A hoodie's hood, centered on the neckline: a rim around the neck from the front, the folded hood down the back.
const HOOD_SHADES: Record<string, number> = { "#": 0, d: 0.3, m: 0.5, s: 0.68, c: 1, h: 1.18 };
function hoodGrid(rows: readonly string[]): [number, number, number][] {
  return rows.flatMap((row, dy) =>
    [...row].flatMap((ch, k) => (ch in HOOD_SHADES ? [[k - (row.length - 1) / 2, dy, HOOD_SHADES[ch]] as [number, number, number]] : [])),
  );
}
const HOOD_FRONT = hoodGrid([
  "shhhhdddddddhhhhs",
  ".shhhhdmmmdhhhhs.",
  "..shhhsdddshhhs..",
  "...sshhsssshhs...",
  ".....sshhhss.....",
  ".......sss.......",
]);
const HOOD_BACK = hoodGrid([
  "..hhhhhhhhhhhhh..",
  ".shcccccccccccchs",
  ".shcccccccccccchs",
  "..shccccccccchs..",
  "..shccccccccchs..",
  "...shcccccccss...",
  "....shcccccss....",
  ".....sscccss.....",
  "......sssss......",
]);
const POCKET_HEIGHT = 6;
const POCKET_HALF = 5;
// A blouse's neck bow sits this many rows below the neckline.
const BOW_DROP = 4;
// A sailor collar: lapels meeting this many rows below the shoulders, this far apart at the top, each this wide, and a big bow at the point.
const SAILOR_DEPTH = 8;
const SAILOR_HALF = 5;
const SAILOR_LAPEL = 3;
const SAILOR_BOW: readonly [number, number, number][] = [
  ...[-5, -4, -3, -2, 2, 3, 4, 5].map((dx) => [dx, -2, 1.15] as [number, number, number]),
  ...[-6, -5, -4, -3, -2, -1, 1, 2, 3, 4, 5, 6].map((dx) => [dx, -1, 1.1] as [number, number, number]),
  ...[-6, -5, -4, -3, -2, -1, 1, 2, 3, 4, 5, 6].map((dx) => [dx, 0, 1] as [number, number, number]),
  [0, -1, 0.65], [0, 0, 0.6], [0, 1, 0.65],
  ...[-6, -5, -4, -3, -2, -1, 1, 2, 3, 4, 5, 6].map((dx) => [dx, 1, Math.abs(dx) === 6 ? 0.8 : 0.9] as [number, number, number]),
  [-2, 2, 0.85], [-1, 2, 0.8], [1, 2, 0.8], [2, 2, 0.85],
  [-2, 3, 0.75], [2, 3, 0.75], [-3, 4, 0.7], [3, 4, 0.7],
];
// A denim jacket worn open: the tee shows this many pixels each side of center, under pointed collars.
const JACKET_GAP = 1;
const JACKET_COLLAR: readonly [number, number, number][] = [
  [2, 0, 1.25], [3, 0, 1.25], [4, 0, 1.25], [5, 0, 1.25], [6, 0, 0.6],
  [2, 1, 1.25], [3, 1, 1.25], [4, 1, 1.2], [5, 1, 0.6],
  [2, 2, 1.25], [3, 2, 1.2], [4, 2, 0.6],
  [2, 3, 1.2], [3, 3, 0.6],
  [2, 4, 0.6],
];
// A maid apron: a bib this many rows below the neckline and this wide each side of center, ruffled up to straps this far out at the shoulders, over a skirt apron that widens from this half-width to this far inside the skirt.
const APRON_BIB_TOP = 6;
const APRON_BIB = 3;
const APRON_STRAP = 7;
const APRON_HALF = 5;
const APRON_MARGIN = 3;
const APRON_BOW_SHADES: Record<string, number> = { o: 0.45, h: 1, c: 0.85, k: 0.7, m: 0.6 };
const APRON_BOW = [
  ".ooo.....ooo.",
  "ohhhoo.oohhho",
  "ohcchokohccho",
  "ohhhoomoohhho",
  ".ooo.oho.ooo.",
  "....oho.oho..",
];
// A gi's V neck runs this many rows down, showing the undershirt; its sash ties this far left of center with tails this long.
const GI_V = 14;
const SASH_KNOT = 4;
const SASH_TAIL = 8;
const JACKET_POCKET_X = 7;
const JACKET_POCKET_Y = 5;
const JACKET_YOKE = 5;
const CUFF = 2;

function isPants(data: Uint8ClampedArray, i: number) {
  const r = data[i * 4];
  return data[i * 4 + 3] !== 0 && data[i * 4 + 1] > r + 20 && data[i * 4 + 2] > r + 20;
}

type Bounds = { top: number; bottom: number; colTop: Int16Array };

// Which of a top's colors a cloth pixel takes: 0 the main color, 1 the accent, 2 the second accent.
export function patternAt(pattern: Pattern, x: number, y: number, b: Bounds): 0 | 1 | 2 {
  const row = y - b.top;
  switch (pattern) {
    case "stripes":
      return row % 4 < 2 ? 1 : 0;
    case "puffer":
      return row % 4 === 3 ? 2 : row % 4 === 0 ? 1 : 0;
    case "ringer":
      return y >= b.bottom - 1 || y - b.colTop[x] <= 1 ? 1 : 0;
    case "dots":
      return row % 4 === 1 && (x + (Math.floor(row / 4) % 2) * 2) % 4 === 0 ? 1 : 0;
    case "plaid":
      if (x % 5 === 0 && row % 5 === 0) return 2;
      return x % 5 === 0 || row % 5 === 0 ? 1 : 0;
    case "argyle": {
      const u = (((x + row) % 8) + 8) % 8;
      const v = (((x - row) % 8) + 8) % 8;
      if (u === 0 || v === 0) return 2;
      return (Math.floor((x + row) / 8) + Math.floor((x - row + 64) / 8)) % 2 === 0 ? 1 : 0;
    }
    case "knit": {
      if (y >= b.bottom - 1) return 2;
      const band = row - 7;
      if (band < 0 || band > 4) return 0;
      if (band === 0 || band === 4) return 2;
      return band - 1 === Math.abs((x % 4) - 2) ? 0 : 1;
    }
    default:
      return 0;
  }
}

const SHORT_SLEEVE = 4;

// Sleeve pixels of the sweater: outer runs beside the torso from the front or back, the arm in front of the back from the side, plus the shoulders above them.
export function sleeveMask(shirt: Uint8Array, width: number, height: number, view: View): { sleeve: Uint8Array; shoulder: Uint8Array } {
  const at = (x: number, y: number) => y * width + x;
  const sleeve = new Uint8Array(width * height);
  const shoulder = new Uint8Array(width * height);
  let shirtTop = -1;
  const seams: { first: number; x0: number; x1: number; side: number }[] = [];
  const rows: [number, number][][] = [];
  for (let y = 0; y < height; y++) {
    const runs: [number, number][] = [];
    for (let x = 0; x < width; x++) {
      if (!shirt[at(x, y)]) continue;
      if (shirtTop === -1) shirtTop = y;
      const last = runs[runs.length - 1];
      if (last && last[1] === x - 1) last[1] = x;
      else runs.push([x, x]);
    }
    rows.push(runs.filter(([a, b]) => b - a >= 1));
  }
  const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
  const widest = rows.filter((r) => r.length > 0).map((r) => r.reduce((m, run) => (run[1] - run[0] > m[1] - m[0] ? run : m)));
  const torsoLeft = median(widest.map((r) => r[0]));
  const torsoRight = median(widest.map((r) => r[1]));
  for (let y = 0; y < height; y++) {
    const wide = rows[y];
    if (wide.length < 2) continue;
    const arms: [number, number][] = [];
    if (view === "front" || view === "back") {
      for (const r of wide) {
        if (r[1] >= torsoLeft && r[0] <= torsoRight) continue;
        if (2 * (r[1] - r[0]) > torsoRight - torsoLeft) continue;
        const near = wide.some((o) => o !== r && (o[0] - r[1] >= 1 ? o[0] - r[1] : r[0] - o[1]) <= 3);
        if (near) arms.push(r);
      }
    } else {
      const ordered = view === "right" ? wide : [...wide].reverse();
      const torso = ordered[ordered.length - 1];
      const arm = ordered[ordered.length - 2];
      if (arm[1] - arm[0] >= 2 && Math.min(Math.abs(torso[0] - arm[1]), Math.abs(arm[0] - torso[1])) <= 3) arms.push(arm);
    }
    for (const [a, b] of arms) {
      for (let x = a; x <= b; x++) sleeve[at(x, y)] = 1;
      const side = view === "front" || view === "back" ? Math.sign(a - width / 2) : 0;
      if (!seams.some((s) => s.side === side)) seams.push({ first: y, x0: a, x1: b, side });
    }
  }
  if (view === "front" || view === "back") {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (shirt[at(x, y)] && (x < torsoLeft - 2 || x > torsoRight + 2)) sleeve[at(x, y)] = 1;
      }
    }
  }
  for (const seam of seams) {
    for (let y = Math.max(0, shirtTop); y < seam.first; y++) {
      for (let x = 0; x < width; x++) {
        if (!shirt[at(x, y)]) continue;
        const outside = seam.side < 0 ? x <= seam.x1 : seam.side > 0 ? x >= seam.x0 : x >= seam.x0 && x <= seam.x1;
        if (!outside) continue;
        if (view !== "front" && view !== "back") {
          shoulder[at(x, y)] = 1;
          continue;
        }
        sleeve[at(x, y)] = 1;
        if (x >= torsoLeft - 3 && x <= torsoRight + 3) shoulder[at(x, y)] = 1;
      }
    }
  }
  return { sleeve, shoulder };
}

// The biggest run of touching pixels in a mask: from the side, the body without the arm the outline sets apart.
function largestPatch(mask: Uint8Array, width: number, height: number): Uint8Array {
  const group = new Int32Array(width * height).fill(-1);
  const sizes: number[] = [];
  for (let start = 0; start < width * height; start++) {
    if (!mask[start] || group[start] !== -1) continue;
    const id = sizes.length;
    const stack = [start];
    group[start] = id;
    let size = 0;
    while (stack.length) {
      const i = stack.pop()!;
      size++;
      const x = i % width;
      for (const j of [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width]) {
        if (j < 0 || j >= width * height || !mask[j] || group[j] !== -1) continue;
        group[j] = id;
        stack.push(j);
      }
    }
    sizes.push(size);
  }
  const main = sizes.indexOf(Math.max(...sizes));
  const out = new Uint8Array(width * height);
  for (let i = 0; i < width * height; i++) if (group[i] === main) out[i] = 1;
  return out;
}

// Repaints a body frame: the top's color or stripes, then the bottom cut to length, with legs showing in skin below it.
const BACK_BOW = [
  "..####.........####..",
  ".#aabb#.......#bbaa#.",
  "#aabbbb#.....#bbbbaa#",
  "#abbbbbb#####bbbbbba#",
  "#bbbbbbb#aab#bbbbbbb#",
  "#cbbbbbb#bbc#bbbbbbc#",
  "#ccbbbbb#####bbbbbcc#",
  ".#cccb##bb#bb##bccc#.",
  "..####.#bb#bb#.####..",
  "......#bb#.#bb#......",
  ".....#bc#...#cb#.....",
  ".....#c#.....#c#.....",
  ".....##.......##.....",
];
const BACK_BOW_KNOT = 5;

// A big bow tied at the back of the waist, centered on the torso just above where the shirt ends.
function drawBackBow(data: Uint8ClampedArray, width: number, height: number, shirt: Uint8Array, color: Rgb) {
  const { cx } = torsoAt(shirt, width, height, 6);
  let waist = -1;
  for (let y = height - 1; y >= 0 && waist === -1; y--) if (shirt[y * width + cx]) waist = y;
  if (waist === -1) return;
  const tone: Record<string, Rgb> = {
    "#": OUTLINE,
    a: color.map((v) => Math.min(255, Math.round(v * 1.2))) as Rgb,
    b: color,
    c: color.map((v) => Math.round(v * 0.78)) as Rgb,
  };
  const half = (BACK_BOW[0].length - 1) / 2;
  BACK_BOW.forEach((line, dy) => {
    [...line].forEach((ch, dx) => {
      const x = cx - half + dx;
      const y = waist - BACK_BOW_KNOT + dy;
      if (ch === "." || x < 0 || y < 0 || x >= width || y >= height) return;
      const i = (y * width + x) * 4;
      data.set([...tone[ch], 255], i);
    });
  });
}

export function dressBody(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  look: Look,
  skin: Rgb,
  skinShade: Rgb,
  view: View = "front",
) {
  const at = (x: number, y: number) => y * width + x;
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height;
  const set = (i: number, c: Rgb) => {
    data[i * 4] = c[0];
    data[i * 4 + 1] = c[1];
    data[i * 4 + 2] = c[2];
    data[i * 4 + 3] = 255;
  };
  const shade = (c: Rgb, f: number): Rgb => [Math.min(255, Math.round(c[0] * f)), Math.min(255, Math.round(c[1] * f)), Math.min(255, Math.round(c[2] * f))];

  const shirt = shirtMask(data, width, height);
  const pants = new Uint8Array(width * height);
  for (let i = 0; i < width * height; i++) pants[i] = isPants(data, i) ? 1 : 0;
  const bareArm = new Uint8Array(width * height);
  const toSkin = (i: number) => set(i, data[i * 4] > 225 ? skin : skinShade);

  if (view === "front" && look.neck !== "v") {
    let top = -1;
    for (let i = 0; i < width * height && top === -1; i++) if (shirt[i]) top = Math.floor(i / width);
    let sum = 0;
    let count = 0;
    for (let x = 0; x < width; x++) if (top >= 0 && shirt[(top + 6) * width + x]) (sum += x), count++;
    const cx = count ? Math.round(sum / count) : width / 2;
    let torsoLeft = cx;
    let torsoRight = cx;
    const below = (top + 6) * width;
    while (torsoLeft > 0 && shirt[below + torsoLeft - 1]) torsoLeft--;
    while (torsoRight < width - 1 && shirt[below + torsoRight + 1]) torsoRight++;
    for (let y = top; top >= 0 && y <= top + 5; y++) {
      let left = width;
      let right = -1;
      for (let x = 0; x < width; x++) if (shirt[y * width + x]) (left = Math.min(left, x)), (right = Math.max(right, x));
      for (let x = Math.max(left, cx - 6, torsoLeft); x <= Math.min(right, cx + 6, torsoRight); x++) {
        const i = y * width + x;
        if (shirt[i] || data[i * 4 + 3] === 0) continue;
        set(i, [254, 253, 253]);
        shirt[i] = 1;
      }
    }
    if (look.neck === "sweetheart") {
      for (const [dx, dy] of SWEETHEART) {
        const i = (top + dy) * width + cx + dx;
        if (top < 0 || !shirt[i]) continue;
        shirt[i] = 0;
        set(i, skin);
        bareArm[i] = 1;
      }
    }
    if (look.neck === "scoop") {
      for (let y = top; top >= 0 && y <= top + 2; y++) {
        const half = 4 - (y - top);
        for (let x = cx - half; x <= cx + half; x++) {
          const i = y * width + x;
          if (!shirt[i]) continue;
          shirt[i] = 0;
          set(i, skin);
          bareArm[i] = 1;
        }
      }
    }
  }

  let sleeveOf: Uint8Array | null = null;
  if (look.sleeves !== "long") {
    const { sleeve, shoulder } = sleeveMask(shirt, width, height, view);
    sleeveOf = sleeve;
    const reach = new Int16Array(width * height).fill(-1);
    const queue: number[] = [];
    for (let i = 0; i < width * height; i++) if (shoulder[i]) (reach[i] = 0), queue.push(i);
    if (queue.length === 0) {
      let first = -1;
      for (let i = 0; i < width * height && first === -1; i++) if (sleeve[i]) first = Math.floor(i / width);
      for (let x = 0; first >= 0 && x < width; x++) if (sleeve[first * width + x]) (reach[first * width + x] = 0), queue.push(first * width + x);
    }
    for (let k = 0; k < queue.length; k++) {
      const i = queue[k];
      const x = i % width;
      for (const j of [i - 1, i + 1, i - width, i + width]) {
        if (j < 0 || j >= width * height || reach[j] !== -1 || !sleeve[j]) continue;
        if (Math.abs((j % width) - x) > 1) continue;
        reach[j] = reach[i] + 1;
        queue.push(j);
      }
    }
    for (let i = 0; i < width * height; i++) {
      if (!sleeve[i]) continue;
      const cut = look.sleeves === "none" || reach[i] === -1 || reach[i] > SHORT_SLEEVE;
      if (!cut) continue;
      toSkin(i);
      shirt[i] = 0;
      bareArm[i] = 1;
    }
    const group = new Int32Array(width * height).fill(-1);
    const sizes: number[] = [];
    for (let start = 0; start < width * height && (view === "front" || view === "back"); start++) {
      if (!shirt[start] || group[start] !== -1) continue;
      const id = sizes.length;
      const stack = [start];
      group[start] = id;
      let size = 0;
      while (stack.length) {
        const i = stack.pop()!;
        size++;
        const x = i % width;
        for (const j of [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width]) {
          if (j < 0 || j >= width * height || !shirt[j] || group[j] !== -1) continue;
          group[j] = id;
          stack.push(j);
        }
      }
      sizes.push(size);
    }
    const main = sizes.indexOf(Math.max(...sizes));
    for (let i = 0; i < width * height; i++) {
      if (!shirt[i] || group[i] === main) continue;
      toSkin(i);
      shirt[i] = 0;
      bareArm[i] = 1;
    }
    const bareWithin = (i: number, step: number, sideways: boolean) => {
      for (let k = 1; k <= 4; k++) {
        const j = i + step * k;
        if (j < 0 || j >= width * height) return false;
        if (sideways && Math.floor(j / width) !== Math.floor(i / width)) return false;
        if (bareArm[j]) return true;
        if (data[j * 4 + 3] === 0) return false;
      }
      return false;
    };
    const strips: number[] = [];
    for (let i = 0; i < width * height; i++) {
      if (!shirt[i]) continue;
      const vertical = bareWithin(i, -width, false) && bareWithin(i, width, false);
      const horizontal = bareWithin(i, -1, true) && bareWithin(i, 1, true);
      if (vertical || horizontal) strips.push(i);
    }
    for (const i of strips) {
      toSkin(i);
      shirt[i] = 0;
      bareArm[i] = 1;
    }
    const smoothBare = () => {
      for (let pass = 0; pass < 2; pass++) {
        for (let i = 0; i < width * height; i++) {
          if (bareArm[i] || shirt[i] || data[i * 4 + 3] === 0) continue;
          const x = i % width;
          const across = x > 0 && x < width - 1 && bareArm[i - 1] && bareArm[i + 1];
          const down = i >= width && i < width * (height - 1) && bareArm[i - width] && bareArm[i + width];
          if (!across && !down) continue;
          toSkin(i);
          bareArm[i] = 1;
        }
      }
    };
    smoothBare();
    if (look.sleeves === "none" && look.neck === "off") {
      let first = -1;
      for (let i = 0; i < width * height && first === -1; i++) if (shirt[i]) first = Math.floor(i / width);
      for (let i = first * width; first >= 0 && i < (first + OFF_SHOULDER) * width && i < width * height; i++) {
        if (!shirt[i]) continue;
        toSkin(i);
        shirt[i] = 0;
        bareArm[i] = 1;
      }
      smoothBare();
      for (let i = first * width; first >= 0 && i < (first + OFF_SHOULDER) * width && i < width * height; i++) if (bareArm[i]) set(i, skin);
    } else if (look.sleeves === "none" && (view === "front" || view === "back")) {
      const { top, cx, left, right } = torsoAt(shirt, width, height, ARMHOLE);
      const strap = NECK_HALF + STRAP;
      for (let r = 0; top >= 0 && r < ARMHOLE; r++) {
        const t = (r / ARMHOLE) ** 2;
        const lo = Math.round(cx - strap + (left - (cx - strap)) * t);
        const hi = Math.round(cx + strap + (right - (cx + strap)) * t);
        for (let x = 0; x < width; x++) {
          const i = at(x, top + r);
          if (!shirt[i] || (x >= lo && x <= hi)) continue;
          toSkin(i);
          shirt[i] = 0;
          bareArm[i] = 1;
        }
      }
    }
  }
  if (look.bare) {
    const { top, cx, left: torsoLeft, right: torsoRight } = torsoAt(shirt, width, height, BRA_TOP + 2);
    const run = (y: number) => {
      let left = cx;
      let right = cx;
      while (left > cx - NECK_HALF && !shirt[at(left, y)]) left--;
      while (right < cx + NECK_HALF && !shirt[at(right, y)]) right++;
      if (!shirt[at(left, y)] || !shirt[at(right, y)]) return null;
      while (left > torsoLeft && shirt[at(left - 1, y)]) left--;
      while (right < torsoRight && shirt[at(right + 1, y)]) right++;
      return { left, right };
    };
    let waist = top;
    for (let y = Math.max(0, top); y < height; y++) if (shirt[at(cx, y)]) waist = y + 1;
    const shoulderAt = (x: number) => {
      for (let y = 0; y < height; y++) if (shirt[at(x, y)]) return y;
      return -1;
    };
    const straps = [-1, 1].map((sx) => ({ x: cx + sx * BRA_STRAP, from: shoulderAt(cx + sx * BRA_STRAP) }));
    const facing = view === "front" || view === "back";
    const sideRuns = (y: number) => {
      const runs: number[][] = [];
      for (let x = 0; x < width; x++) {
        if (!shirt[at(x, y)]) continue;
        if (x > 0 && shirt[at(x - 1, y)]) runs[runs.length - 1].push(x);
        else runs.push([x]);
      }
      if (runs.length < 2) return runs.flat();
      const widest = runs.reduce((a, b) => (b.length > a.length ? b : a));
      return runs.filter((r) => r !== widest).flat();
    };
    const band =
      look.bare === "bra"
        ? [BRA_TOP, BRA_TOP + 1, BRA_TOP + 2].map((r) => {
            const span = facing ? run(top + r) : null;
            const xs = span ? Array.from({ length: span.right - span.left + 1 }, (_, k) => span.left + k) : facing ? [] : sideRuns(top + r);
            return { y: top + r, xs: xs.filter((x) => data[at(x, top + r) * 4 + 3]) };
          })
        : [];
    for (let i = 0; i < width * height; i++) {
      if (!shirt[i]) continue;
      set(i, data[i * 4] > 225 ? skin : skinShade);
      shirt[i] = 0;
      bareArm[i] = 1;
    }
    const tint = (x: number, y: number, c: Rgb) => {
      if (inside(x, y) && bareArm[at(x, y)]) set(at(x, y), c);
    };
    if (top >= 0 && view === "front") {
      for (let dx = 1; dx <= PEC_HALF; dx++) for (const sx of [-1, 1]) tint(cx + sx * dx, top + PEC_LINE - (dx === PEC_HALF ? 1 : 0), skinShade);
      for (let y = top + PEC_LINE; y < waist - 1; y++) tint(cx, y, skinShade);
      for (const r of ABS_ROWS) {
        if (waist - r <= top + PEC_LINE) continue;
        for (let dx = 1; dx <= 3; dx++) for (const sx of [-1, 1]) tint(cx + sx * dx, waist - r, skinShade);
      }
    }
    for (const { y, xs } of band) for (const x of xs) set(at(x, y), y === band[1].y ? BRA_SHINE : BRA);
    if (band.length && band[0].xs.length && facing) {
      for (const { x, from } of straps) for (let y = from; from >= 0 && y < band[0].y; y++) tint(x, y, BRA);
    }
  }
  const bounds: Bounds = { top: height, bottom: -1, colTop: new Int16Array(width).fill(height) };
  for (let i = 0; i < width * height; i++) {
    if (!shirt[i]) continue;
    const x = i % width;
    const y = (i - x) / width;
    bounds.top = Math.min(bounds.top, y);
    bounds.bottom = Math.max(bounds.bottom, y);
    bounds.colTop[x] = Math.min(bounds.colTop[x], y);
  }
  const white: Rgb = [254, 253, 253];
  const palette: Rgb[] = [look.top ?? white, look.accent ?? look.top ?? white, look.accent2 ?? look.accent ?? look.top ?? white];
  const cloth = (x: number, y: number) => palette[patternAt(look.pattern, x, y, bounds)];
  if (look.top || look.pattern !== "plain") {
    for (let i = 0; i < width * height; i++) {
      if (!shirt[i]) continue;
      const f = Math.max(0.45, 1 - (1 - data[i * 4] / 254) * 2.2);
      const x = i % width;
      set(i, shade(cloth(x, (i - x) / width), f));
    }
  }
  if (look.gi) {
    const { top, cx } = torsoAt(shirt, width, height, 6);
    const body = view === "left" || view === "right" ? largestPatch(shirt, width, height) : null;
    for (let i = 0; top >= 0 && i < width * height; i++) {
      if (!shirt[i] || sleeveOf?.[i] || (body && !body[i])) continue;
      const x = i % width;
      const y = (i - x) / width;
      const r = y - top;
      if (view === "front" && r >= 0 && r < GI_V && Math.abs(x - cx) <= Math.floor((GI_V - 1 - r) / 2)) continue;
      const f = look.top ? Math.min(1.1, data[i * 4 + 2] / Math.max(1, look.top[2])) : 1;
      set(i, shade(look.gi, f));
    }
  }
  if (look.vest) {
    const { top, cx } = torsoAt(shirt, width, height, 6);
    for (let i = 0; top >= 0 && i < width * height; i++) {
      if (!shirt[i] || sleeveOf?.[i]) continue;
      const x = i % width;
      const y = (i - x) / width;
      const r = y - top;
      if (view === "front" && r >= 0 && r < VEST_V && Math.abs(x - cx) <= Math.floor((VEST_V - 1 - r) / 2)) continue;
      if (view === "front" && y === bounds.bottom && Math.abs(x - cx) <= 1) continue;
      const f = Math.max(0.45, 1 - (1 - data[i * 4] / 254) * 2.2);
      const stripe = Math.abs(x - cx) % 3 === 1;
      set(i, shade(look.vest, f * (stripe ? 1.18 : 1)));
    }
  }
  const cuffs: number[] = [];
  const isOutline = (i: number) => data[i * 4] === OUTLINE[0] && data[i * 4 + 1] === OUTLINE[1] && data[i * 4 + 2] === OUTLINE[2];
  for (let i = 0; i < width * height; i++) {
    if (!shirt[i]) continue;
    const x = i % width;
    const near = [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width];
    if (!near.some((j) => j >= 0 && j < width * height && bareArm[j])) continue;
    set(i, OUTLINE);
    const hem = [i + width, x > 0 ? i + width - 1 : -1, x < width - 1 ? i + width + 1 : -1];
    if (look.cuff && hem.some((j) => j >= 0 && j < width * height && bareArm[j])) cuffs.push(i - width);
  }
  for (const i of cuffs) if (i >= 0 && shirt[i] && !bareArm[i] && !isOutline(i)) set(i, look.cuff!);

  const dist = new Int16Array(width * height).fill(-1);
  const queue: number[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!pants[at(x, y)]) continue;
      let nearWaist = false;
      for (let dy = -3; dy <= 0 && !nearWaist; dy++) {
        for (let dx = -3; dx <= 3; dx++) if (inside(x + dx, y + dy) && shirt[at(x + dx, y + dy)]) nearWaist = true;
      }
      if (nearWaist) {
        dist[at(x, y)] = 0;
        queue.push(at(x, y));
      }
    }
  }
  for (let k = 0; k < queue.length; k++) {
    const i = queue[k];
    const x = i % width;
    const y = (i - x) / width;
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      if (!inside(nx, ny)) continue;
      const j = at(nx, ny);
      if (dist[j] === -1 && pants[j]) {
        dist[j] = dist[i] + 1;
        queue.push(j);
      }
    }
  }

  const length = look.cut === "shorts" ? SHORTS_LENGTH : look.cut === "mini" ? MINI_LENGTH : look.cut === "skirt" ? (look.full ? FULL_SKIRT_LENGTH : SKIRT_LENGTH) : look.cut === "flare" ? FLARE_LENGTH : Infinity;
  const worn = new Uint8Array(width * height);
  const bare = new Uint8Array(width * height);
  for (let i = 0; i < width * height; i++) {
    if (!pants[i]) continue;
    const lum = (data[i * 4] + data[i * 4 + 1] + data[i * 4 + 2]) / 3;
    const d = dist[i] === -1 ? Infinity : dist[i];
    if (d > length) {
      set(i, lum > 80 ? skin : skinShade);
      bare[i] = 1;
      continue;
    }
    worn[i] = 1;
    if (!look.bottom) continue;
    const x = i % width;
    const y = (i - x) / width;
    const base = look.check && (x % 4 === 0 || y % 4 === 0) ? look.check : look.bottom;
    set(i, shade(base, Math.max(0.45, Math.min(1.15, lum / 105))));
  }

  if (look.cut !== "skirt" && look.details.length > 0) {
    const tone = (i: number, f: number) => set(i, shade([data[i * 4], data[i * 4 + 1], data[i * 4 + 2]], f));
    const isWorn = (x: number, y: number) => inside(x, y) && worn[at(x, y)] === 1;
    if (look.details.includes("wash")) {
      for (let i = 0; i < width * height; i++) {
        const x = i % width;
        const y = (i - x) / width;
        if (worn[i] && (x * 7 + y * 13) % 9 === 0) tone(i, 1.18);
      }
    }
    if (look.details.includes("cargo")) {
      let top = -1;
      let left = width;
      let right = -1;
      for (let i = 0; i < width * height; i++) {
        if (!worn[i]) continue;
        const x = i % width;
        if (top === -1) top = (i - x) / width;
        left = Math.min(left, x);
        right = Math.max(right, x);
      }
      const facing = view === "front" || view === "back";
      const pockets = facing
        ? [{ x: left + 1, y: top + CARGO_LOW }, { x: right - CARGO_POCKET[0].length, y: top + CARGO_HIGH }]
        : [{ x: Math.round((left + right - CARGO_POCKET[0].length) / 2), y: top + CARGO_HIGH }];
      for (const p of pockets) {
        CARGO_POCKET.forEach((row, dy) => {
          [...row].forEach((ch, dx) => {
            const f = CARGO_SHADES[ch];
            if (f !== undefined && isWorn(p.x + dx, p.y + dy)) set(at(p.x + dx, p.y + dy), shade(look.bottom ?? [72, 118, 121], f));
          });
        });
      }
    }
    if (look.details.includes("pockets")) {
      for (let y = 0; y < height; y++) {
        let left = -1;
        let right = -1;
        for (let x = 0; x < width; x++) {
          if (!worn[at(x, y)] || dist[at(x, y)] !== 1) continue;
          if (left === -1) left = x;
          right = x;
        }
        if (right - left < 8) continue;
        for (let k = 0; k < 3; k++) {
          if (isWorn(left + 2 + k, y + k)) tone(at(left + 2 + k, y + k), 0.55);
          if (isWorn(right - 2 - k, y + k)) tone(at(right - 2 - k, y + k), 0.55);
        }
      }
    }
    if (look.details.includes("cuffs")) {
      const hems: number[] = [];
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) if (isWorn(x, y) && !isWorn(x, y + 1)) hems.push(at(x, y));
      }
      for (const i of hems) {
        tone(i, 1.35);
        if (worn[i - width]) tone(i - width, 1.35);
        if (i - 2 * width >= 0 && worn[i - 2 * width]) tone(i - 2 * width, 0.6);
      }
    }
    if (look.details.includes("jogger")) {
      const lowest = new Int16Array(width).fill(-1);
      for (let x = 0; x < width; x++) for (let y = height - 1; y >= 0 && lowest[x] === -1; y--) if (isWorn(x, y)) lowest[x] = y;
      const floor = Math.max(...lowest);
      const hems: number[] = [];
      for (let x = 0; x < width; x++) if (lowest[x] >= 0 && floor - lowest[x] <= JOGGER_REACH) hems.push(at(x, lowest[x]));
      for (const i of hems) {
        const rib = (j: number) => tone(j, (j % width) % 2 === 0 ? 0.65 : 0.85);
        rib(i);
        if (worn[i - width]) rib(i - width);
        if (i - 2 * width >= 0 && worn[i - 2 * width]) tone(i - 2 * width, 1.2);
      }
    }
    if (look.details.includes("drawstring")) {
      const rows = new Map<number, number[]>();
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          if (!isWorn(x, y) || dist[at(x, y)] !== 0 || isWorn(x, y - 1)) continue;
          tone(at(x, y), 0.7);
          rows.set(y, [...(rows.get(y) ?? []), at(x, y)]);
        }
      }
      const front = [...rows.values()].sort((a, b) => b.length - a.length)[0] ?? [];
      if (view === "front" && front.length >= 6) {
        const mid = front[Math.floor(front.length / 2)];
        for (const j of [mid - 1, mid + 1, mid - 1 + width, mid + 2 + width]) if (j < width * height && worn[j]) set(j, DRAWSTRING);
      }
    }
    if (look.details.includes("belt")) {
      const rows = new Map<number, number[]>();
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          if (!isWorn(x, y) || dist[at(x, y)] !== 0 || isWorn(x, y - 1)) continue;
          set(at(x, y), BELT);
          rows.set(y, [...(rows.get(y) ?? []), at(x, y)]);
        }
      }
      const front = [...rows.values()].sort((a, b) => b.length - a.length)[0] ?? [];
      if (front.length >= 6) {
        const mid = front[Math.floor(front.length / 2)];
        set(mid, BUCKLE);
        set(mid - 1, BUCKLE);
      }
    }
  }

  if (look.sash) {
    const sash = look.sash;
    let left = width;
    let right = -1;
    for (let i = 0; i < width * height; i++) {
      if (!worn[i] || dist[i] > 1) continue;
      set(i, shade(sash, dist[i] === 0 ? 1 : 0.8));
      left = Math.min(left, i % width);
      right = Math.max(right, i % width);
    }
    if (view === "front" && right >= 0) {
      let waist = -1;
      for (let i = 0; i < width * height && waist === -1; i++) if (worn[i]) waist = Math.floor(i / width);
      const knot = Math.round((left + right) / 2) - SASH_KNOT;
      for (const [dx, len] of [[0, SASH_TAIL], [2, SASH_TAIL - 1]]) {
        for (let k = 0; k < len; k++) {
          for (const w of [0, 1]) {
            const x = knot + dx + w;
            const y = waist + 2 + k;
            if (inside(x, y) && worn[at(x, y)]) set(at(x, y), shade(sash, w === 0 ? 0.95 : 0.75));
          }
        }
      }
      for (let dx = -1; dx <= 3; dx++) if (inside(knot + dx, waist)) set(at(knot + dx, waist), shade(sash, 1.15));
    }
  }

  if (look.cut === "skirt" || look.cut === "flare") {
    const trumpet = look.cut === "flare";
    const fill = look.bottom ?? [72, 118, 121];
    let top = -1;
    let hem = -1;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (!worn[at(x, y)]) continue;
        if (top === -1) top = y;
        hem = y;
      }
    }
    for (let y = top; top !== -1 && y <= hem; y++) {
      let left = width;
      let right = -1;
      for (let x = 0; x < width; x++) {
        if (!worn[at(x, y)]) continue;
        left = Math.min(left, x);
        right = Math.max(right, x);
      }
      if (right === -1) continue;
      const flare = trumpet
        ? Math.max(0, Math.min(FLARE_MAX, y - top - FLARE_FITTED))
        : look.full
          ? Math.min(FULL_FLARE, y - top)
          : Math.min(1, Math.floor((y - top) / 3));
      const center = Math.round((left + right) / 2);
      const folded = (x: number) => trumpet && y - top > FLARE_FITTED && (x - center + 40) % 5 === 0;
      const lit = (x: number) => trumpet && y - top > FLARE_FITTED && (x - center + 40) % 5 === 1;
      const petticoat = look.petticoat && y >= hem - 1 ? look.petticoat : null;
      for (let x = Math.max(0, left - flare); x <= Math.min(width - 1, right + flare); x++) {
        const i = at(x, y);
        const base = petticoat ?? (look.dress ? (look.skirtColor ?? cloth(x, y)) : look.check && (x % 4 === 0 || y % 4 === 0) ? look.check : fill);
        const edge = x === Math.max(0, left - flare) || x === Math.min(width - 1, right + flare);
        const fade = petticoat ? (y === hem ? 0 : 0.08) : (look.full || trumpet ? 0.02 : 0.04) * (y - top);
        const pleat = look.pleats && !edge ? ((x - center + 40) % 3 === 0 ? 0.78 : (x - center + 40) % 3 === 1 ? 1.08 : 1) : 1;
        set(i, shade(base, (edge ? 0.8 : folded(x) ? 0.8 : lit(x) ? 1.1 : pleat) - fade));
        worn[i] = 1;
        bare[i] = 0;
        if (y === hem && folded(x) && !edge && inside(x, y + 1)) {
          set(at(x, y + 1), shade(base, 0.7 - fade));
          if (inside(x, y + 2) && data[at(x, y + 2) * 4 + 3] === 0) set(at(x, y + 2), OUTLINE);
        }
      }
      for (const x of [left - flare - 1, right + flare + 1]) if (inside(x, y)) set(at(x, y), OUTLINE);
      if (y === hem) {
        for (let x = left - flare - 1; x <= right + flare + 1; x++) {
          if (inside(x, y + 1) && !worn[at(x, y + 1)] && (data[at(x, y + 1) * 4 + 3] === 0 || bare[at(x, y + 1)] === 0)) {
            if (data[at(x, y + 1) * 4 + 3] === 0) set(at(x, y + 1), OUTLINE);
          }
        }
      }
    }
  }

  if (look.dress) {
    const isSkinTone = (i: number) =>
      [skin, skinShade].some((c) => data[i * 4] === c[0] && data[i * 4 + 1] === c[1] && data[i * 4 + 2] === c[2]);
    const skirtTop = new Int16Array(width).fill(-1);
    for (let x = 0; x < width; x++) {
      for (let y = 0; y < height; y++) {
        if (worn[at(x, y)]) {
          skirtTop[x] = y;
          break;
        }
      }
    }
    const tops = [...skirtTop].filter((y) => y >= 0);
    const highest = Math.min(...tops);
    const torso = [...Array(width).keys()].filter((x) => skirtTop[x] >= 0 && skirtTop[x] <= highest + 2);
    // From the side the hand crosses the waist, so only the front and back get a smoothed waist and a ribbon.
    const facing = view === "front" || view === "back";
    for (const x of torso) {
      const seam: number[] = [];
      let y = skirtTop[x] - 1;
      for (; y >= 0 && seam.length < WAIST_SEAM && !shirt[at(x, y)] && data[at(x, y) * 4 + 3] !== 0 && !isSkinTone(at(x, y)); y--) seam.push(at(x, y));
      if (seam.length > 0 && y >= 0 && shirt[at(x, y)]) for (const i of seam) set(i, shade(cloth(x, (i - x) / width), 0.9));
      if (!facing) continue;
      for (let k = 1; k <= 2; k++) {
        const i = at(x, skirtTop[x] - k);
        if (skirtTop[x] - k >= 0 && data[i * 4 + 3] !== 0 && !isSkinTone(i)) set(i, cloth(x, skirtTop[x] - k));
      }
    }
    if (look.ribbon && facing && torso.length > 0) {
      const counts = new Map<number, number>();
      for (const x of torso) counts.set(skirtTop[x], (counts.get(skirtTop[x]) ?? 0) + 1);
      const row = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0] - 1;
      const left = Math.min(...torso);
      const right = Math.max(...torso);
      const paint = (x: number, y: number, f: number) => {
        if (inside(x, y)) set(at(x, y), shade(look.ribbon!, f));
      };
      for (let x = left; x <= right; x++) {
        paint(x, row - 1, 1);
        paint(x, row, 0.8);
      }
      if (view === "front") {
        const mid = Math.round((left + right) / 2);
        if (!look.buckle) for (const [dx, dy, f] of RIBBON_BOW) paint(mid + dx, row + dy, f);
        else {
          for (let dy = -2; dy <= 1; dy++) {
            for (let dx = -2; dx <= 2; dx++) {
              const hole = Math.abs(dx) <= 1 && (dy === -1 || dy === 0);
              if (hole) set(at(mid + dx, row + dy), look.top ?? look.ribbon!);
              else paint(mid + dx, row + dy, 0.85);
            }
          }
        }
      }
    }
  }

  if (look.apron && look.dress && view === "front") {
    const apron = look.apron;
    const { top, cx } = torsoAt(shirt, width, height, 6);
    let skirtTop = -1;
    let hem = -1;
    for (let i = 0; i < width * height; i++) {
      if (!worn[i]) continue;
      const y = Math.floor(i / width);
      if (skirtTop === -1) skirtTop = y;
      hem = y;
    }
    const put = (x: number, y: number, f: number) => {
      if (inside(x, y) && data[at(x, y) * 4 + 3] !== 0) set(at(x, y), shade(apron, f));
    };
    const onShirt = (x: number, y: number, f: number) => {
      if (inside(x, y) && shirt[at(x, y)]) set(at(x, y), shade(apron, f));
    };
    let band = skirtTop - 1;
    while (band > top && !shirt[at(cx, band)]) band--;
    if (top >= 0 && skirtTop > 0 && band > top) {
      for (let y = top; y < band; y++) {
        const r = y - top;
        const reach = r < APRON_BIB_TOP ? APRON_STRAP - Math.round((r * (APRON_STRAP - APRON_BIB - 1)) / APRON_BIB_TOP) : APRON_BIB + 1;
        for (const side of [-1, 1]) {
          onShirt(cx + side * reach, y, 1);
          onShirt(cx + side * (reach + 1), y, y % 2 === 0 ? 0.65 : 0.9);
        }
        if (r < APRON_BIB_TOP) continue;
        for (let dx = -APRON_BIB; dx <= APRON_BIB; dx++) onShirt(cx + dx, y, r === APRON_BIB_TOP ? 0.85 : Math.abs(dx) === APRON_BIB ? 0.72 : 1);
      }
      for (let x = 0; x < width; x++) onShirt(x, band, 0.9);
      for (let y = band + 1; y < skirtTop; y++) for (let dx = -APRON_HALF; dx <= APRON_HALF; dx++) put(cx + dx, y, 1);
    }
    const last = look.petticoat ? hem - 2 : hem;
    const rows = Math.max(1, last - skirtTop);
    for (let y = skirtTop; skirtTop >= 0 && y <= last; y++) {
      let left = width;
      let right = -1;
      for (let x = 0; x < width; x++) if (worn[at(x, y)]) (left = Math.min(left, x)), (right = Math.max(right, x));
      const r = y - skirtTop;
      const round = Math.max(0, r - rows + 2);
      const half = Math.min(APRON_HALF + Math.round((r * (right - left)) / 2 / rows), Math.floor((right - left) / 2) - APRON_MARGIN) - round * 2;
      for (let dx = -half; dx <= half; dx++) {
        const ruffle = Math.abs(dx) >= half - 1 || y === last;
        const f = ruffle ? ((cx + dx + y) % 2 === 0 ? 0.65 : 1) : Math.abs(dx) % 4 === 2 && r > 1 ? 0.92 : 1;
        if (worn[at(cx + dx, y)]) put(cx + dx, y, f);
      }
    }
    for (let y = Math.max(last + 1, skirtTop); look.petticoat && skirtTop >= 0 && y <= hem; y++) {
      for (let x = 0; x < width; x++) if (worn[at(x, y)] && (x + y) % 2 === 0) set(at(x, y), shade(look.petticoat, 0.72));
    }
    APRON_BOW.forEach((row, dy) => {
      [...row].forEach((ch, k) => {
        const f = APRON_BOW_SHADES[ch];
        if (f !== undefined && band > top) put(cx + k - (row.length - 1) / 2, band + dy - 2, f);
      });
    });
  }

  if (look.backBow && view === "back") drawBackBow(data, width, height, shirt, look.backBow);

  if (look.hood && look.top && (view === "front" || view === "back")) {
    const { top, cx, left, right } = torsoAt(shirt, width, height, 6);
    const paint = (x: number, y: number, c: Rgb) => {
      if (inside(x, y) && shirt[at(x, y)]) set(at(x, y), c);
    };
    let waist = height;
    for (let y = top; top >= 0 && y < height && waist === height; y++) if (worn[at(cx, y)]) waist = y;
    if (top >= 0 && view === "front") {
      for (const [dx, dy, f] of HOOD_FRONT) paint(cx + dx, top + dy, f === 0 ? OUTLINE : shade(look.top, f));
      for (const dx of [-2, 2]) {
        for (let dy = 4; dy <= 9; dy++) paint(cx + dx, top + dy, dy === 9 ? shade(look.accent ?? look.top, 0.7) : look.accent ?? shade(look.top, 1.2));
      }
      const pocketTop = waist - POCKET_HEIGHT - 1;
      for (let r = 0; r < POCKET_HEIGHT; r++) {
        const half = POCKET_HALF + r;
        for (let x = cx - half; x <= cx + half; x++) {
          if (x < left + 2 || x > right - 2) continue;
          const edge = r === 0 || x === cx - half || x === cx + half;
          paint(x, pocketTop + r, shade(look.top, edge ? 0.62 : r === 1 ? 1.15 : 0.95));
        }
      }
    }
    if (top >= 0 && view === "back") {
      for (const [dx, dy, f] of HOOD_BACK) paint(cx + dx, top + dy, f === 0 ? OUTLINE : shade(look.top, f));
    }
    for (let x = left; top >= 0 && x <= right; x++) {
      for (let y = waist - 1; y >= waist - 2; y--) paint(x, y, shade(look.top, 0.82));
    }
    const cuffs: number[] = [];
    for (let i = 0; i < width * (height - 1); i++) {
      const x = i % width;
      const below = i + width;
      if (!shirt[i] || x >= left && x <= right || shirt[below] || worn[below] || data[below * 4 + 3] === 0) continue;
      cuffs.push(i);
    }
    for (const i of cuffs) {
      for (let k = 0; k < CUFF; k++) if (shirt[i - k * width]) set(i - k * width, shade(look.top, k === 0 ? 0.75 : 0.88));
    }
  }

  if (look.zipper && view === "front") {
    const { top, cx } = torsoAt(shirt, width, height, 6);
    for (let y = top; top >= 0 && y < height; y++) {
      if (!shirt[at(cx, y)]) continue;
      set(at(cx, y), shade(look.zipper, y % 2 === 0 ? 1 : 0.75));
    }
    if (top >= 0 && shirt[at(cx, top + 1)] && shirt[at(cx, top + 2)]) {
      set(at(cx, top + 1), shade(look.zipper, 1.15));
      set(at(cx, top + 2), shade(look.zipper, 1.15));
    }
  }

  if (look.jacket) {
    const denim = look.jacket;
    const { top, cx, left, right } = torsoAt(shirt, width, height, 6);
    let waist = height;
    for (let y = top; top >= 0 && y < height && waist === height; y++) if (worn[at(cx, y)]) waist = y;
    const paint = (x: number, y: number, c: Rgb) => {
      if (inside(x, y) && shirt[at(x, y)]) set(at(x, y), c);
    };
    const front = view === "front";
    for (let i = 0; top >= 0 && i < width * height; i++) {
      if (!shirt[i]) continue;
      const x = i % width;
      const y = (i - x) / width;
      if (front && Math.abs(x - cx) <= JACKET_GAP && y >= top) continue;
      const f = Math.max(0.45, Math.min(1.05, data[i * 4] / 242));
      set(i, shade(denim, f));
    }
    if (top >= 0 && front) {
      for (let y = top; y < waist; y++) {
        paint(cx - JACKET_GAP - 1, y, shade(denim, 0.7));
        paint(cx + JACKET_GAP + 1, y, shade(denim, 0.7));
      }
      for (const [dx, dy, f] of JACKET_COLLAR) for (const side of [-1, 1]) paint(cx + side * dx, top + dy, f === 0 ? OUTLINE : shade(denim, f));
      for (const side of [-1, 1]) {
        const px = cx + side * JACKET_POCKET_X;
        for (let dx = -2; dx <= 2; dx++) {
          paint(px + dx, top + JACKET_POCKET_Y, shade(denim, 1.15));
          paint(px + dx, top + JACKET_POCKET_Y + 1, shade(denim, 0.68));
        }
        for (let dy = 2; dy <= 4; dy++) for (const dx of [-2, 2]) paint(px + dx, top + JACKET_POCKET_Y + dy, shade(denim, 0.8));
        paint(px, top + JACKET_POCKET_Y + 1, look.buttons ?? denim);
        for (let y = top + JACKET_POCKET_Y + 6; y < waist - 2; y++) paint(px, y, shade(denim, 0.85));
      }
      for (let y = top + 4; y < waist - 2; y += 3) paint(cx + JACKET_GAP + 2, y, look.buttons ?? denim);
    }
    if (top >= 0 && view === "back") for (let x = left; x <= right; x++) paint(x, top + JACKET_YOKE, shade(denim, 0.75));
    for (let x = 0; top >= 0 && x < width; x++) {
      if (front && Math.abs(x - cx) <= JACKET_GAP) continue;
      paint(x, waist - 2, shade(denim, 0.72));
      paint(x, waist - 1, shade(denim, 0.9));
    }
    for (let i = 0; top >= 0 && i < width * (height - 1); i++) {
      const x = i % width;
      const below = i + width;
      if (!shirt[i] || (x >= left && x <= right && front) || shirt[below] || worn[below] || data[below * 4 + 3] === 0) continue;
      for (let k = 0; k < CUFF; k++) if (shirt[i - k * width]) set(i - k * width, shade(denim, k === 0 ? 0.72 : 0.9));
    }
  }

  if (look.sailor && (view === "front" || view === "back")) {
    const { top, cx, left, right } = torsoAt(shirt, width, height, 6);
    const paint = (x: number, y: number, c: Rgb) => {
      if (inside(x, y) && shirt[at(x, y)]) set(at(x, y), c);
    };
    const stripe = shade(look.top ?? [246, 247, 251], 1);
    for (let r = 0; top >= 0 && r < SAILOR_DEPTH; r++) {
      const y = top + r;
      if (view === "front") {
        const edge = Math.round(((SAILOR_DEPTH - 1 - r) * SAILOR_HALF) / (SAILOR_DEPTH - 1));
        const reach = r < 2 ? Math.max(cx - left, right - cx) : edge + SAILOR_LAPEL;
        for (let d = edge; d <= reach; d++) {
          for (const sx of [-1, 1]) paint(cx + sx * d, y, d === edge + 2 ? stripe : shade(look.sailor, d === edge ? 0.8 : 1));
        }
      } else {
        for (let x = cx - SAILOR_HALF - 1; x <= cx + SAILOR_HALF + 1; x++) {
          const border = r === SAILOR_DEPTH - 2 && Math.abs(x - cx) <= SAILOR_HALF - 1;
          const side = Math.abs(x - cx) === SAILOR_HALF - 1 && r < SAILOR_DEPTH - 2;
          paint(x, y, border || side ? stripe : shade(look.sailor, r === SAILOR_DEPTH - 1 ? 0.8 : 1));
        }
      }
    }
    if (top >= 0 && view === "front" && look.bow) {
      for (const [dx, dy, f] of SAILOR_BOW) paint(cx + dx, top + SAILOR_DEPTH - 1 + dy, shade(look.bow, f));
    }
  }

  if (view === "front" && (look.collar || look.buttons || (look.bow && !look.sailor)) && !look.jacket) {
    const { top, cx } = torsoAt(shirt, width, height, 6);
    if (top >= 0 && look.collar) {
      for (const [dx, dy, f] of COLLAR) {
        const i = at(cx + dx, top + dy);
        if (inside(cx + dx, top + dy) && shirt[i]) set(i, shade(look.collar, f));
      }
      for (const [dx, dy] of COLLAR_NECK) {
        const i = at(cx + dx, top + dy);
        if (inside(cx + dx, top + dy) && shirt[i]) set(i, skin);
      }
    }
    if (top >= 0 && look.bow && !look.sailor) {
      for (const [dx, dy, f] of RIBBON_BOW) {
        const i = at(cx + dx, top + BOW_DROP + dy);
        if (inside(cx + dx, top + BOW_DROP + dy) && shirt[i]) set(i, shade(look.bow, f));
      }
    }
    if (top >= 0 && look.buttons) {
      let waist = height;
      for (let y = top; y < height && waist === height; y++) if (worn[at(cx, y)]) waist = y;
      const first = look.vest ? top + VEST_V + 1 : top + 5;
      for (let y = first; y < waist - 3; y += look.vest ? 3 : 4) {
        if (!shirt[at(cx, y)]) continue;
        set(at(cx, y), look.buttons);
        if (shirt[at(cx, y + 1)]) set(at(cx, y + 1), shade(look.buttons, 0.6));
      }
    }
  }

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = at(x, y);
      if (!worn[i]) continue;
      for (const [nx, ny] of [[x, y + 1], [x + 1, y], [x - 1, y]]) {
        if (inside(nx, ny) && bare[at(nx, ny)]) {
          set(i, OUTLINE);
          break;
        }
      }
    }
  }

  if (look.shoe) {
    const legs = new Uint8Array(width * height);
    for (let i = 0; i < width * height; i++) legs[i] = worn[i] || bare[i];
    dressFeet(data, width, height, look.shoe, legs);
  }
}

// The sheets paint shoes in three navy grays, as a shade of the shoe's color. The same grays show up in a few head pixels, so only rows from SHOE_TOP down count.
const SRC_SHOE: Record<string, number> = { "38,47,59": 1, "47,59,73": 1.25, "28,35,46": 0.75 };
const SHOE_TOP = 55;
// Boots run this many rows up the leg from the top of the shoe.
const BOOT = 3;

export function dressFeet(data: Uint8ClampedArray, width: number, height: number, shoe: ShoeLook, legs?: Uint8Array) {
  const at = (x: number, y: number) => y * width + x;
  const tone = new Float32Array(width * height);
  for (let y = SHOE_TOP; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = at(x, y);
      if (data[i * 4 + 3] === 0) continue;
      tone[i] = SRC_SHOE[`${data[i * 4]},${data[i * 4 + 1]},${data[i * 4 + 2]}`] ?? 0;
    }
  }
  const paint = (i: number, c: Rgb, f: number) => {
    data[i * 4] = Math.min(255, Math.round(c[0] * f));
    data[i * 4 + 1] = Math.min(255, Math.round(c[1] * f));
    data[i * 4 + 2] = Math.min(255, Math.round(c[2] * f));
  };
  const color = (x: number, y: number) => (shoe.stripes.length ? shoe.stripes[Math.floor((x + y) / 2) % shoe.stripes.length] : shoe.color);
  for (let i = 0; i < width * height; i++) {
    if (!tone[i]) continue;
    const x = i % width;
    const y = (i - x) / width;
    const sole = shoe.sole && (y === height - 1 || !tone[i + width]);
    paint(i, sole ? shoe.sole! : color(x, y), sole ? 1 : tone[i]);
  }
  if (!shoe.boot || !legs) return;
  for (let x = 0; x < width; x++) {
    let top = -1;
    for (let y = SHOE_TOP; y < height && top === -1; y++) if (tone[at(x, y)]) top = y;
    let shaft = 0;
    for (let y = top - 1; top > 0 && y >= 0 && shaft < BOOT && y >= top - BOOT - 1; y--) {
      const i = at(x, y);
      if (!legs[i]) continue;
      shaft++;
      paint(i, shoe.color, shaft === BOOT ? 1.2 : 0.95);
    }
  }
}

// One standing frame of the body wearing a config's clothes, at strip size, for store cards.
export function dressedFigure(img: HTMLImageElement, config: AvatarConfig): HTMLCanvasElement | null {
  const canvas = document.createElement("canvas");
  canvas.width = SPRITE.width / STRIP_SCALE;
  canvas.height = SPRITE.height / STRIP_SCALE;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height);
  const frame = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const map = avatarPaletteMap(config);
  swapPalette(frame.data, map);
  const look = lookFor(config);
  if (look) dressBody(frame.data, canvas.width, canvas.height, look, map[SRC_SKIN], map[SRC_SKIN_SHADE]);
  ctx.putImageData(frame, 0, 0);
  return canvas;
}

function shirtMask(data: Uint8ClampedArray, width: number, height: number): Uint8Array {
  const mask = new Uint8Array(width * height);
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
    if (patch.length >= MIN_SHIRT_PATCH) for (const i of patch) mask[i] = 1;
  }
  const specks: number[] = [];
  for (let i = 0; i < width * height; i++) {
    if (mask[i] || data[i * 4 + 3] === 0 || data[i * 4] + data[i * 4 + 1] + data[i * 4 + 2] < 360) continue;
    const x = i % width;
    const near = [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width];
    if (near.filter((j) => j >= 0 && j < width * height && mask[j]).length >= 3) specks.push(i);
  }
  for (const i of specks) mask[i] = 1;
  return mask;
}

export type AvatarAssets = {
  base: string;
  walkDown: string;
  walkSide: string;
  walkUp: string;
  sit: Record<Heading, string>;
  dance?: string;
  faces?: Record<string, string>;
  faceCards?: Record<string, string>;
  hair: Record<string, string>;
  hairSide: Record<string, string>;
  hairBack: Record<string, string>;
  items?: Record<string, ItemArt>;
};

// The base sheet is a strip of idle frames at 1/5 of SPRITE size. Each entry
// is how far the head sits below its resting spot, in strip pixels, so the
// hair layer can follow it.
export const IDLE_HEAD_DIPS = [0, 0, 1, 3, 3, 1, 0, 0, 0] as const;
export const IDLE_FRAME_MS = 150;
const STRIP_SCALE = 5;
// Built frames stay at strip size; the scene and previews scale them up with smoothing off.
export const FRAME = { width: SPRITE.width / STRIP_SCALE, height: SPRITE.height / STRIP_SCALE } as const;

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
export const FRAME_VIEW = {
  x: SPRITE_VIEW.x / STRIP_SCALE,
  y: SPRITE_VIEW.y / STRIP_SCALE,
  w: SPRITE_VIEW.w / STRIP_SCALE,
  h: SPRITE_VIEW.h / STRIP_SCALE,
} as const;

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
  look?: Look | null,
  view: View = "front",
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const { width: w, height: h } = FRAME;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  if (sourceX === undefined) ctx.drawImage(img, 0, 0, w, h);
  else ctx.drawImage(img, sourceX, 0, w, h, 0, 0, w, h);
  const image = ctx.getImageData(0, 0, w, h);
  swapPalette(image.data, map);
  if (sourceX !== undefined && look) {
    dressBody(image.data, w, h, look, map[SRC_SKIN] ?? [183, 181, 178], map[SRC_SKIN_SHADE] ?? [141, 136, 131], view);
  }
  ctx.putImageData(image, 0, 0);
  return { canvas, ctx };
}

type Layer = ReturnType<typeof tintedLayer>;

function composeFrame(
  strip: HTMLImageElement,
  i: number,
  dx: number,
  dy: number,
  parts: {
    map: Record<string, Rgb>;
    look: Look | null;
    view: View;
    mirror?: boolean;
    face: Layer | null;
    hair: Layer;
    items?: { over: Layer[]; under: Layer[] };
  },
): HTMLCanvasElement {
  const { map, look, view, mirror = false, face, hair, items } = parts;
  const frame = tintedLayer(strip, map, i * FRAME.width, look, view);
  if (mirror) {
    frame.ctx.save();
    frame.ctx.translate(FRAME.width, 0);
    frame.ctx.scale(-1, 1);
  }
  const x = mirror ? -dx : dx;
  if (face) frame.ctx.drawImage(face.canvas, x, dy);
  frame.ctx.drawImage(hair.canvas, x, dy);
  for (const over of items?.over ?? []) frame.ctx.drawImage(over.canvas, x, dy);
  for (const under of items?.under ?? []) {
    frame.ctx.globalCompositeOperation = "destination-over";
    frame.ctx.drawImage(under.canvas, x, dy);
    frame.ctx.globalCompositeOperation = "source-over";
  }
  if (mirror) frame.ctx.restore();
  return frame.canvas;
}

// Only the front-facing idle strip, for places that show an avatar standing still.
export async function buildIdleFrames(config: AvatarConfig, assets: AvatarAssets): Promise<HTMLCanvasElement[]> {
  const style = HAIRSTYLES.find((h) => h.key === config.hairstyle) ?? HAIRSTYLES[0];
  const faceArt = config.face && config.face !== "default" ? assets.faces?.[config.face] : undefined;
  const wornArt = wornItems(config).flatMap((key) => (assets.items?.[key] ? [assets.items[key]] : []));
  const loadAll = (srcs: (string | undefined)[]) => Promise.all(srcs.flatMap((src) => (src ? [loadImage(src)] : [])));
  const [base, hairImg, faceImg, over, under] = await Promise.all([
    loadImage(assets.base),
    loadImage(assets.hair[style.asset]),
    faceArt ? loadImage(faceArt).catch(() => null) : null,
    loadAll(wornArt.map((art) => art.front)),
    loadAll(wornArt.map((art) => art.frontBehind)),
  ]);
  const map = avatarPaletteMap(config);
  const itemLayer = (img: HTMLImageElement) => tintedLayer(img, {}, 0);
  const parts = {
    map,
    look: lookFor(config),
    view: "front" as const,
    face: faceImg && tintedLayer(faceImg, map, 0),
    hair: tintedLayer(hairImg, map),
    items: { over: over.map(itemLayer), under: under.map(itemLayer) },
  };
  return IDLE_HEAD_DIPS.map((dip, i) => composeFrame(base, i, 0, dip, parts));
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
  const faceArt = config.face && config.face !== "default" ? assets.faces?.[config.face] : undefined;
  const face = faceArt ? await loadImage(faceArt).then((img) => tintedLayer(img, map, 0)).catch(() => null) : null;
  const look = lookFor(config);
  const hair = tintedLayer(hairImg, map);
  const sideHair = tintedLayer(sideHairImg, map, 0);
  const backHair = tintedLayer(backHairImg, map, 0);
  const layer = (src?: string) => (src ? loadImage(src).then((img) => tintedLayer(img, {}, 0)) : Promise.resolve(null));
  const wornArt = wornItems(config).flatMap((key) => (assets.items?.[key] ? [assets.items[key]] : []));
  const loaded = await Promise.all(
    wornArt.map((art) => Promise.all([art.front, art.side, art.back, art.frontBehind, art.sideBehind].map(layer))),
  );
  const present = <T,>(layers: (T | null)[]) => layers.filter((l): l is T => l !== null);
  const worn = new Map([
    [hair, { over: present(loaded.map((l) => l[0])), under: present(loaded.map((l) => l[3])) }],
    [sideHair, { over: present(loaded.map((l) => l[1])), under: present(loaded.map((l) => l[4])) }],
    [backHair, { over: present(loaded.map((l) => l[2])), under: [] }],
  ]);
  const compose = (strip: HTMLImageElement, i: number, dx: number, dy: number, top = hair, mirror = false) => {
    const view: View = top === hair ? "front" : top === backHair ? "back" : mirror ? "left" : "right";
    return composeFrame(strip, i, dx, dy, { map, look, view, mirror, face: top === hair ? face : null, hair: top, items: worn.get(top) });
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

export function framePortrait(frame: HTMLCanvasElement): string {
  const canvas = document.createElement("canvas");
  canvas.width = SPRITE.width;
  canvas.height = SPRITE.height;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(frame, 0, 0, SPRITE.width, SPRITE.height);
  return canvas.toDataURL();
}
