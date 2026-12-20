import { describe, expect, it } from "vitest";
import { DRAW_COST, RARITY_ODDS, drawPool, pickDraw } from "../lucky-draw";
import { STORE } from "../pixel-avatar";

const priced = STORE.filter((e) => e.rarity);
const ids = (rarity: string) => priced.filter((e) => e.rarity === rarity).map((e) => e.id);

describe("store pricing", () => {
  it("prices every paid item by its rarity", () => {
    for (const e of priced) {
      const [min, max] = e.rarity === "B" ? [40, 90] : e.rarity === "A" ? [150, 300] : [500, 900];
      expect(e.price, e.id).toBeGreaterThanOrEqual(min);
      expect(e.price, e.id).toBeLessThanOrEqual(max);
    }
    expect(STORE.every((e) => e.rarity)).toBe(true);
  });

  it("costs more than the cheapest item and less than the most expensive per draw", () => {
    const prices = priced.map((e) => e.price);
    expect(DRAW_COST).toBeGreaterThan(Math.min(...prices));
    expect(DRAW_COST).toBeLessThan(Math.max(...prices));
  });

  it("has odds that add up to one, rarest first", () => {
    expect(RARITY_ODDS.map((t) => t.rarity)).toEqual(["S", "A", "B"]);
    expect(RARITY_ODDS.reduce((sum, t) => sum + t.chance, 0)).toBeCloseTo(1);
  });
});

describe("pickDraw", () => {
  it("lands on S, A or B by the odds", () => {
    expect(pickDraw([], 0, 0)?.rarity).toBe("S");
    expect(pickDraw([], 0.049, 0)?.rarity).toBe("S");
    expect(pickDraw([], 0.05, 0)?.rarity).toBe("A");
    expect(pickDraw([], 0.299, 0)?.rarity).toBe("A");
    expect(pickDraw([], 0.3, 0)?.rarity).toBe("B");
    expect(pickDraw([], 0.999, 0)?.rarity).toBe("B");
  });

  it("picks evenly within a tier", () => {
    const b = ids("B");
    expect(pickDraw([], 0.5, 0)?.id).toBe(b[0]);
    expect(pickDraw([], 0.5, 0.999)?.id).toBe(b[b.length - 1]);
  });

  it("never gives something already owned", () => {
    const owned = ids("S").slice(1);
    for (let i = 0; i < 20; i++) expect(owned).not.toContain(pickDraw(owned, 0.01, i / 20)?.id);
  });

  it("shares a finished tier's odds with the tiers that still have prizes", () => {
    const allS = ids("S");
    expect(pickDraw(allS, 0, 0)?.rarity).toBe("A");
    expect(pickDraw([...allS, ...ids("A")], 0, 0)?.rarity).toBe("B");
  });

  it("has nothing to give once everything is owned", () => {
    expect(drawPool(priced.map((e) => e.id))).toEqual([]);
    expect(pickDraw(priced.map((e) => e.id), 0.5, 0.5)).toBeNull();
  });
});
