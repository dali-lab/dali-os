import { describe, expect, it } from "vitest";
import { SEATS, SPAWN, isBlocked } from "../lab-data";
import { clearLine, findPath } from "../path";

const walk = (from: { x: number; y: number }, path: { x: number; y: number }[], blocked = isBlocked) => {
  let at = from;
  for (const p of path) {
    expect(clearLine(at, p, blocked), `${at.x},${at.y} -> ${p.x},${p.y}`).toBe(true);
    at = p;
  }
  return at;
};

describe("findPath", () => {
  it("goes straight when nothing is in the way", () => {
    expect(findPath({ x: 100, y: 100 }, { x: 300, y: 100 }, () => false)).toEqual([{ x: 300, y: 100 }]);
  });

  it("walks around a wall instead of through it", () => {
    const wall = (x: number, y: number) => x >= 200 && x < 240 && y < 400;
    const to = { x: 400, y: 100 };
    const path = findPath({ x: 100, y: 100 }, to, wall)!;
    expect(path.length).toBeGreaterThan(1);
    expect(walk({ x: 100, y: 100 }, path, wall)).toEqual(to);
    expect(path.some((p) => p.y >= 400)).toBe(true);
  });

  it("gives up on a spot inside furniture or sealed off", () => {
    expect(findPath({ x: 100, y: 100 }, { x: 220, y: 100 }, (x) => x >= 200 && x < 240)).toBeNull();
    const box = (x: number, y: number) => !(x > 380 && x < 420 && y > 80 && y < 120) && x > 360 && x < 440 && y > 60 && y < 140;
    expect(findPath({ x: 100, y: 100 }, { x: 400, y: 100 }, box)).toBeNull();
  });

  it("takes the long way round the long table rather than between its chairs", () => {
    const from = { x: 1200, y: 1150 };
    const to = { x: 1200, y: 690 };
    expect(isBlocked(1200, 950)).toBe(true);
    const path = findPath(from, to)!;
    expect(walk(from, path)).toEqual(to);
  });

  it("reaches every seat's walk-up spot from the spawn", () => {
    for (const seat of SEATS) {
      const path = findPath(SPAWN, seat.at);
      expect(path, seat.id).not.toBeNull();
      expect(walk(SPAWN, path!)).toEqual(seat.at);
    }
  });
});
