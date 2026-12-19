import { HAIRSTYLES, ITEMS, type AvatarAssets } from "./pixel-avatar";

// Every lab + avatar sheet, keyed by file name. Vite rewrites these to
// hashed URLs at build time.
export const ART: Record<string, string> = Object.fromEntries(
  Object.entries(
    import.meta.glob<string>("../../assets/alumni-lab/**/*.{png,gif}", {
      eager: true,
      query: "?url",
      import: "default",
    }),
  ).map(([path, url]) => [path.split("/").pop()!, url]),
);

const hairSheets = (prefix: string) =>
  Object.fromEntries(HAIRSTYLES.map((h) => [h.asset, ART[`${h.asset.replace("hair-", prefix)}.png`]]));

export const AVATAR_ASSETS: AvatarAssets = {
  base: ART["base.png"],
  walkDown: ART["walk-down.png"],
  walkSide: ART["walk-side.png"],
  walkUp: ART["walk-up.png"],
  sit: {
    down: ART["sit-down.png"],
    up: ART["sit-up.png"],
    left: ART["sit-left.png"],
    right: ART["sit-right.png"],
  },
  dance: ART["dance.png"],
  hair: hairSheets("hair-"),
  hairSide: hairSheets("hair-side-"),
  hairBack: hairSheets("hair-back-"),
  items: Object.fromEntries(
    ITEMS.filter((i) => i.key !== "none").map((i) => [i.key, { front: ART[`item-${i.key}-front.png`], side: ART[`item-${i.key}-side.png`] }]),
  ),
};
