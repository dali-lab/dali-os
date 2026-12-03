import { describe, expect, it } from "vitest";
import {
  GALLERY_ALBUM_FOLD,
  GALLERY_ZIP_ORIGINALS_LIMIT,
  albumYear,
  albumZipName,
  chooseZipSource,
  compareFeedKeys,
  decodeFeedCursor,
  dedupeNames,
  encodeFeedCursor,
  galleryFeedHref,
  mergeFeedTiles,
  parseAlbumTitle,
  pickPastYearAlbum,
  shouldFoldAlbum,
  type FeedKey,
} from "../gallery";

const key = (id: string, feedAt: string, createdAt = feedAt): FeedKey => ({ id, feedAt, createdAt });

describe("shouldFoldAlbum", () => {
  it("folds at 7 visible posts and not at 6", () => {
    expect(GALLERY_ALBUM_FOLD).toBe(6);
    expect(shouldFoldAlbum(6)).toBe(false);
    expect(shouldFoldAlbum(7)).toBe(true);
  });
});

describe("parseAlbumTitle", () => {
  it("trims and collapses whitespace", () => {
    expect(parseAlbumTitle("  Demo   day ")).toBe("Demo day");
  });

  it("accepts 1 to 80 characters and nothing else", () => {
    expect(parseAlbumTitle("a")).toBe("a");
    expect(parseAlbumTitle("a".repeat(80))).toBe("a".repeat(80));
    expect(parseAlbumTitle("a".repeat(81))).toBeNull();
    expect(parseAlbumTitle("   ")).toBeNull();
    expect(parseAlbumTitle(5)).toBeNull();
  });
});

describe("feed cursor", () => {
  it("round trips and stays URL-safe", () => {
    const k = key("cabc", "2026-11-17T12:00:00.000Z", "2026-12-01T00:00:00.123Z");
    const cursor = encodeFeedCursor(k);
    expect(cursor).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeFeedCursor(cursor)).toEqual(k);
  });

  it("rejects an old id cursor, junk and malformed contents", () => {
    expect(decodeFeedCursor("clx123")).toBeNull();
    expect(decodeFeedCursor("!!!")).toBeNull();
    expect(decodeFeedCursor(btoa(JSON.stringify(["x", "y", "z"])))).toBeNull();
    expect(decodeFeedCursor(btoa(JSON.stringify(["2026-01-01T00:00:00Z", "2026-01-01T00:00:00Z", 3])))).toBeNull();
  });
});

describe("mergeFeedTiles", () => {
  const post = (id: string, feedAt: string, createdAt?: string) => ({ ...key(id, feedAt, createdAt), kind: "post" as const });
  const album = (id: string, feedAt: string, createdAt?: string) => ({ ...key(id, feedAt, createdAt), kind: "album" as const });

  it("orders by feedAt, then createdAt, then id, newest first", () => {
    const { tiles } = mergeFeedTiles(
      [post("p1", "2026-11-01T00:00:00.000Z"), post("p2", "2026-11-03T00:00:00.000Z", "2026-11-03T00:00:01.000Z")],
      [album("a1", "2026-11-03T00:00:00.000Z", "2026-11-03T00:00:02.000Z"), album("a2", "2026-11-02T00:00:00.000Z")],
      null,
      10,
    );
    expect(tiles.map((t) => t.id)).toEqual(["a1", "p2", "a2", "p1"]);
  });

  it("breaks a full tie on id", () => {
    const t = "2026-11-03T00:00:00.000Z";
    const { tiles } = mergeFeedTiles([post("b", t)], [album("c", t), album("a", t)], null, 10);
    expect(tiles.map((x) => x.id)).toEqual(["c", "b", "a"]);
  });

  it("keeps the first `limit` and returns a cursor only when more remain", () => {
    const posts = [post("p1", "2026-11-05T00:00:00.000Z"), post("p2", "2026-11-04T00:00:00.000Z")];
    const albums = [album("a1", "2026-11-03T00:00:00.000Z")];
    const first = mergeFeedTiles(posts, albums, null, 2);
    expect(first.tiles.map((t) => t.id)).toEqual(["p1", "p2"]);
    expect(decodeFeedCursor(first.nextCursor!)).toMatchObject({ id: "p2" });
    const last = mergeFeedTiles(posts, albums, null, 3);
    expect(last.tiles).toHaveLength(3);
    expect(last.nextCursor).toBeNull();
  });

  it("drops tiles at or above the cursor", () => {
    const cursor = key("p2", "2026-11-04T00:00:00.000Z");
    const { tiles } = mergeFeedTiles(
      [post("p2", "2026-11-04T00:00:00.000Z"), post("p3", "2026-11-03T00:00:00.000Z")],
      [album("a0", "2026-11-05T00:00:00.000Z"), album("a1", "2026-11-04T00:00:00.000Z", "2026-11-03T00:00:00.000Z")],
      cursor,
      10,
    );
    expect(tiles.map((t) => t.id)).toEqual(["a1", "p3"]);
  });

  it("walks a same-second composer batch across a page edge without skips or repeats", () => {
    // A batch shares one takenAt; createdAt runs opposite to id order.
    const taken = "2026-11-17T12:00:00.000Z";
    const batch = Array.from({ length: 5 }, (_, i) => post(`c${i}`, taken, `2026-12-01T00:00:00.00${4 - i}Z`));
    const others = [post("z", "2026-11-18T00:00:00.000Z"), post("y", "2026-11-16T00:00:00.000Z")];
    const everything = [...batch, ...others];
    const seen: string[] = [];
    let cursor: FeedKey | null = null;
    for (let guard = 0; guard < 10; guard++) {
      const eligible = cursor ? everything.filter((p) => compareFeedKeys(cursor!, p) < 0) : everything;
      const page = mergeFeedTiles(eligible.sort(compareFeedKeys).slice(0, 3), [], cursor, 2);
      seen.push(...page.tiles.map((t) => t.id));
      if (!page.nextCursor) break;
      cursor = decodeFeedCursor(page.nextCursor);
    }
    expect(seen).toEqual(["z", "c0", "c1", "c2", "c3", "c4", "y"]);
  });
});

describe("pickPastYearAlbum", () => {
  const album = (id: string, iso: string, count = 10) => ({ id, date: new Date(iso), count });
  const now = new Date("2026-12-02T15:00:00Z");

  it("matches within 3 days of today's month and day in an earlier year", () => {
    expect(pickPastYearAlbum([album("in", "2024-12-05T15:00:00Z")], now)?.id).toBe("in");
    expect(pickPastYearAlbum([album("in", "2024-11-29T15:00:00Z")], now)?.id).toBe("in");
    expect(pickPastYearAlbum([album("out", "2024-12-06T15:00:00Z")], now)).toBeNull();
    expect(pickPastYearAlbum([album("out", "2024-11-28T15:00:00Z")], now)).toBeNull();
  });

  it("ignores this year's albums", () => {
    expect(pickPastYearAlbum([album("now", "2026-12-01T15:00:00Z")], now)).toBeNull();
  });

  it("wraps at year-end: Dec 30 matches Jan 1 and back", () => {
    expect(pickPastYearAlbum([album("a", "2024-12-30T15:00:00Z")], new Date("2026-01-01T15:00:00Z"))?.id).toBe("a");
    expect(pickPastYearAlbum([album("a", "2025-01-01T15:00:00Z")], new Date("2026-12-30T15:00:00Z"))?.id).toBe("a");
    expect(pickPastYearAlbum([album("a", "2024-12-27T15:00:00Z")], new Date("2026-01-01T15:00:00Z"))).toBeNull();
  });

  it("prefers the most recent year, then the larger album", () => {
    const albums = [
      album("old-big", "2023-12-02T15:00:00Z", 300),
      album("recent-small", "2024-12-02T15:00:00Z", 8),
      album("recent-big", "2024-12-03T15:00:00Z", 20),
    ];
    expect(pickPastYearAlbum(albums, now)?.id).toBe("recent-big");
  });

  it("reads the day in Eastern time", () => {
    expect(albumYear(new Date("2025-01-01T02:00:00Z"))).toBe(2024);
  });

  it("treats Feb 29 as Feb 28", () => {
    expect(pickPastYearAlbum([album("leap", "2024-02-29T15:00:00Z")], new Date("2026-02-28T15:00:00Z"))?.id).toBe("leap");
  });
});

describe("zip helpers", () => {
  it("zips originals up to 3.5 GB and display copies past it", () => {
    expect(chooseZipSource(GALLERY_ZIP_ORIGINALS_LIMIT)).toBe("originals");
    expect(chooseZipSource(GALLERY_ZIP_ORIGINALS_LIMIT + 1)).toBe("display");
  });

  it("names the archive after the album and says when copies are smaller", () => {
    expect(albumZipName("Technigala 26F", "originals")).toBe("Technigala 26F.zip");
    expect(albumZipName("Technigala 26F", "display")).toBe("Technigala 26F (smaller copies).zip");
    expect(albumZipName('a/b:c"', "originals")).toBe("a b c.zip");
  });

  it("de-duplicates repeated entry names before the extension", () => {
    expect(dedupeNames(["gallery-photo.jpg", "gallery-photo.jpg", "gallery-photo.jpg", "gallery-x.png"])).toEqual([
      "gallery-photo.jpg",
      "gallery-photo (2).jpg",
      "gallery-photo (3).jpg",
      "gallery-x.png",
    ]);
  });

  it("doesn't collide with a name that already looks de-duplicated", () => {
    expect(dedupeNames(["a.jpg", "a (2).jpg", "a.jpg"])).toEqual(["a.jpg", "a (2).jpg", "a (3).jpg"]);
  });
});

describe("galleryFeedHref", () => {
  it("builds album and albums-view links, and the album replaces person filters", () => {
    expect(galleryFeedHref({ album: "al1" })).toBe("/community/gallery?album=al1");
    expect(galleryFeedHref({ album: "al1", mine: true, by: "u1", q: "x" })).toBe("/community/gallery?album=al1&q=x");
    expect(galleryFeedHref({ view: "albums" })).toBe("/community/gallery?view=albums");
    expect(galleryFeedHref({ mine: true })).toBe("/community/gallery?show=mine");
  });
});
