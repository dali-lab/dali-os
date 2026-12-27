import { STORE, type Rarity, type StoreEntry } from "./pixel-avatar";

export const DRAW_COST = 120;

export const RARITY_ODDS: readonly { rarity: Rarity; chance: number }[] = [
  { rarity: "S", chance: 0.05 },
  { rarity: "A", chance: 0.25 },
  { rarity: "B", chance: 0.7 },
];

export function drawPool(owned: readonly string[]): StoreEntry[] {
  return STORE.filter((e) => e.rarity && !owned.includes(e.id));
}

// roll is in [0, 1). Odds of tiers with nothing left to win are shared out among the rest.
export function pickDraw(owned: readonly string[], roll: number, pick: number): StoreEntry | null {
  const pool = drawPool(owned);
  const tiers = RARITY_ODDS.filter((t) => pool.some((e) => e.rarity === t.rarity));
  if (tiers.length === 0) return null;
  const total = tiers.reduce((sum, t) => sum + t.chance, 0);
  let at = roll * total;
  const tier = tiers.find((t) => (at -= t.chance) < 0) ?? tiers[tiers.length - 1];
  const options = pool.filter((e) => e.rarity === tier.rarity);
  return options[Math.min(Math.floor(pick * options.length), options.length - 1)];
}
