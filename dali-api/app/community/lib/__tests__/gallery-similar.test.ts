import { describe, expect, it } from "vitest";
import { applySimilarityCutoff, batchOf, isOffsetCursor, mmr, rrf, type SimilarCandidate } from "../gallery";

describe("rrf", () => {
  it("ranks ids that appear high in both lists first", () => {
    expect(rrf([["a", "b", "c"], ["b", "a", "d"]])).toEqual(["a", "b", "c", "d"]);
    expect(rrf([["a", "b"], ["b", "a"]])).toEqual(["a", "b"]);
    expect(rrf([["x", "a"], ["a", "y"]])[0]).toBe("a");
  });

  it("keeps a post found by only one list", () => {
    expect(rrf([["a"], []])).toEqual(["a"]);
    expect(rrf([[], ["z"]])).toEqual(["z"]);
  });

  it("counts a duplicate within one list once", () => {
    expect(rrf([["a", "b", "a"], ["b"]])).toEqual(["b", "a"]);
  });

  it("breaks ties by first appearance", () => {
    expect(rrf([["a"], ["b"]])).toEqual(["a", "b"]);
    expect(rrf([["b"], ["a"]])).toEqual(["b", "a"]);
  });

  it("returns nothing for no lists", () => {
    expect(rrf([])).toEqual([]);
  });
});

const cand = (id: string, sim: number, vec: number[], authorId = id, albumId: string | null = null): SimilarCandidate => ({
  id,
  authorId,
  albumId,
  sim,
  vec,
});

describe("mmr", () => {
  it("prefers a different-looking photo over a near duplicate of one already picked", () => {
    const picked = mmr(
      [cand("a", 0.9, [1, 0]), cand("dup", 0.89, [1, 0]), cand("other", 0.6, [0, 1])],
      2,
    );
    expect(picked.map((c) => c.id)).toEqual(["a", "other"]);
  });

  it("follows relevance alone when lambda is 1", () => {
    const picked = mmr(
      [cand("a", 0.9, [1, 0]), cand("dup", 0.89, [1, 0]), cand("other", 0.6, [0, 1])],
      2,
      { lambda: 1 },
    );
    expect(picked.map((c) => c.id)).toEqual(["a", "dup"]);
  });

  it("caps photos per author", () => {
    const same = [1, 0];
    const picked = mmr(
      ["a", "b", "c", "d"].map((id, i) => cand(id, 0.9 - i * 0.01, same, "ada")),
      10,
    );
    expect(picked).toHaveLength(3);
  });

  it("caps photos per album", () => {
    const picked = mmr(
      ["a", "b", "c", "d", "e"].map((id, i) => cand(id, 0.9 - i * 0.01, [1, 0], id, "gala")),
      10,
    );
    expect(picked.map((c) => c.id)).toEqual(["a", "b", "c"]);
  });

  it("stops at the limit", () => {
    expect(mmr([cand("a", 0.9, [1, 0]), cand("b", 0.8, [0, 1])], 1)).toHaveLength(1);
  });

  it("breaks ties by input order", () => {
    const items = [cand("first", 0.5, [1, 0]), cand("second", 0.5, [1, 0])];
    expect(mmr(items, 1)[0].id).toBe("first");
    expect(mmr([...items].reverse(), 1)[0].id).toBe("second");
  });
});

describe("batchOf", () => {
  const target = { id: "t", authorId: "ada", createdAt: new Date("2026-12-01T10:00:00.000Z") };
  const at = (ms: number) => new Date(target.createdAt.getTime() + ms);

  it("groups the same author within 2 seconds", () => {
    const others = [
      { id: "p1", authorId: "ada", createdAt: at(1) },
      { id: "p2", authorId: "ada", createdAt: at(-1999) },
      { id: "p3", authorId: "ada", createdAt: at(2000) },
      { id: "p4", authorId: "ada", createdAt: at(-5000) },
      { id: "p5", authorId: "sean", createdAt: at(1) },
    ];
    expect(batchOf(target, others).map((o) => o.id)).toEqual(["p1", "p2"]);
  });

  it("never includes the target itself and takes ISO strings", () => {
    const others = [
      { id: "t", authorId: "ada", createdAt: target.createdAt },
      { id: "p1", authorId: "ada", createdAt: at(1).toISOString() },
    ];
    expect(batchOf({ ...target, createdAt: target.createdAt.toISOString() }, others).map((o) => o.id)).toEqual(["p1"]);
  });
});

describe("applySimilarityCutoff", () => {
  it("keeps hits at or above the floor", () => {
    const hits = [{ id: "a", sim: 0.2 }, { id: "b", sim: 0.06 }, { id: "c", sim: 0.05 }];
    expect(applySimilarityCutoff(hits, 0.06).map((h) => h.id)).toEqual(["a", "b"]);
    expect(applySimilarityCutoff(hits, 0.9)).toEqual([]);
  });
});

describe("isOffsetCursor", () => {
  it("tells an offset from a post id", () => {
    expect(isOffsetCursor("40")).toBe(true);
    expect(isOffsetCursor("cm9x1")).toBe(false);
    expect(isOffsetCursor(null)).toBe(false);
  });
});

describe("mmr matches the reference implementation", () => {
  const dot = (a: number[], b: number[]) => a.reduce((sum, x, i) => sum + x * b[i], 0);
  function reference<T extends SimilarCandidate>(candidates: T[], limit: number, lambda = 0.7, perGroup = 3): T[] {
    const picked: T[] = [];
    const pool = [...candidates];
    const authors = new Map<string, number>();
    const albums = new Map<string, number>();
    while (picked.length < limit && pool.length > 0) {
      let best = -1;
      let bestScore = -Infinity;
      for (let i = 0; i < pool.length; i++) {
        const c = pool[i];
        if ((authors.get(c.authorId) ?? 0) >= perGroup) continue;
        if (c.albumId && (albums.get(c.albumId) ?? 0) >= perGroup) continue;
        const redundancy = picked.reduce((max, p) => Math.max(max, dot(c.vec, p.vec)), picked.length ? -Infinity : 0);
        const score = lambda * c.sim - (1 - lambda) * redundancy;
        if (score > bestScore) {
          best = i;
          bestScore = score;
        }
      }
      if (best < 0) break;
      const [chosen] = pool.splice(best, 1);
      picked.push(chosen);
      authors.set(chosen.authorId, (authors.get(chosen.authorId) ?? 0) + 1);
      if (chosen.albumId) albums.set(chosen.albumId, (albums.get(chosen.albumId) ?? 0) + 1);
    }
    return picked;
  }

  const rng = (seed: number) => () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  it("picks the same photos in the same order on seeded random vectors, including ties and group caps", () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const rand = rng(seed);
      const pool: SimilarCandidate[] = Array.from({ length: 60 }, (_, i) => ({
        id: `p${i}`,
        authorId: `a${Math.floor(rand() * 5)}`,
        albumId: rand() < 0.5 ? `al${Math.floor(rand() * 4)}` : null,
        sim: i % 7 === 0 ? 0.5 : Math.round(rand() * 100) / 100,
        vec: Array.from({ length: 8 }, () => (i % 11 === 0 ? 1 : Math.round(rand() * 4) / 4)),
      }));
      for (const limit of [1, 10, 24, 100]) {
        expect(mmr(pool, limit).map((c) => c.id)).toEqual(reference(pool, limit).map((c) => c.id));
      }
    }
  });
});
