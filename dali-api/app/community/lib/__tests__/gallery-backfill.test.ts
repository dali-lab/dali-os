import { describe, expect, it } from "vitest";
import { archiveTitle, easternDayKey, isOnlyHashtags, planAlbumBackfill, titleFromTag, type BackfillPost } from "../gallery-backfill";

let n = 0;
function post(caption: string | null, iso: string, authorId = "u1", albumId: string | null = null): BackfillPost {
  n += 1;
  const at = new Date(iso);
  return { id: `p${String(n).padStart(4, "0")}`, authorId, caption, feedAt: at, createdAt: at, albumId };
}
const many = (count: number, caption: string | null, iso: string, authorId = "u1") =>
  Array.from({ length: count }, (_, i) => post(caption, new Date(Date.parse(iso) + i * 1000).toISOString(), authorId));

describe("titleFromTag", () => {
  it("turns an event tag into a title", () => {
    expect(titleFromTag("#technigala-26F")).toBe("Technigala 26F");
    expect(titleFromTag("#demo_day")).toBe("Demo Day");
  });
});

describe("isOnlyHashtags", () => {
  it("is true only when every word is a hashtag", () => {
    expect(isOnlyHashtags("#a #b")).toBe(true);
    expect(isOnlyHashtags("#a lovely day")).toBe(false);
    expect(isOnlyHashtags(null)).toBe(false);
    expect(isOnlyHashtags("#")).toBe(false);
  });
});

describe("planAlbumBackfill events", () => {
  it("makes one album per event tag, created by the first uploader, and clears hashtag-only captions", () => {
    const posts = [
      post("#technigala-26F", "2026-11-17T20:00:00Z", "first"),
      ...many(3, "#Technigala-26F", "2026-11-17T21:00:00Z", "second"),
      post("#technigala-26F with friends", "2026-11-17T22:00:00Z"),
    ];
    const plan = planAlbumBackfill(posts);
    expect(plan.albums).toHaveLength(1);
    expect(plan.albums[0]).toMatchObject({ title: "Technigala 26F", source: "event", creatorId: "first" });
    expect(plan.albums[0].postIds).toHaveLength(5);
    expect(plan.albums[0].clearCaptions).toHaveLength(4);
  });

  it("makes an event album however few photos it has", () => {
    expect(planAlbumBackfill([post("#hackathon", "2026-10-01T15:00:00Z")]).albums).toHaveLength(1);
  });

  it("skips photos that already have an album", () => {
    expect(planAlbumBackfill([post("#hackathon", "2026-10-01T15:00:00Z", "u1", "existing")]).albums).toEqual([]);
  });
});

describe("planAlbumBackfill archive", () => {
  it("groups by New York day, merges consecutive days and leaves out groups of 6 or fewer", () => {
    const posts = [
      ...many(4, "#dali-archive #2024", "2024-03-23T15:00:00Z"),
      ...many(4, "#dali-archive #2024", "2024-03-24T15:00:00Z", "u2"),
      ...many(6, "#dali-archive #2024", "2024-04-10T15:00:00Z"),
      ...many(7, "#dali-archive #2024", "2024-05-31T15:00:00Z"),
    ];
    const plan = planAlbumBackfill(posts);
    expect(plan.albums.map((a) => [a.title, a.postIds.length])).toEqual([
      ["Archive, Mar 23 and 24 2024", 8],
      ["Archive, May 31 2024", 7],
    ]);
    expect(plan.skippedArchive).toEqual([{ title: "Archive, Apr 10 2024", count: 6 }]);
    expect(plan.albums[0].clearCaptions).toHaveLength(8);
  });

  it("splits days at midnight in New York, not UTC", () => {
    const posts = [...many(7, "#dali-archive", "2024-03-24T02:30:00Z"), ...many(7, "#dali-archive", "2024-03-24T12:00:00Z")];
    expect(easternDayKey(new Date("2024-03-24T02:30:00Z"))).toBe("2024-03-23");
    const plan = planAlbumBackfill(posts);
    expect(plan.albums.map((a) => a.title)).toEqual(["Archive, Mar 23 and 24 2024"]);
  });

  it("leaves a calendar-year tag alone", () => {
    const plan = planAlbumBackfill(many(10, "#2024", "2024-03-23T15:00:00Z"));
    expect(plan.albums).toEqual([]);
  });

  it("titles longer and cross-month runs", () => {
    expect(archiveTitle("2024-03-23", "2024-03-25")).toBe("Archive, Mar 23 to 25 2024");
    expect(archiveTitle("2024-03-31", "2024-04-01")).toBe("Archive, Mar 31 and Apr 1 2024");
    expect(archiveTitle("2023-12-30", "2024-01-02")).toBe("Archive, Dec 30 2023 to Jan 2 2024");
  });
});

describe("planAlbumBackfill untagged runs", () => {
  it("lists but doesn't group more than 6 untagged photos from one uploader on one day", () => {
    const posts = [...many(7, null, "2026-10-23T15:00:00Z", "u1"), ...many(6, null, "2026-10-23T15:00:00Z", "u2"), post("lovely", "2026-10-23T16:00:00Z", "u3")];
    const plan = planAlbumBackfill(posts);
    expect(plan.albums).toEqual([]);
    expect(plan.untaggedRuns).toEqual([{ authorId: "u1", day: "2026-10-23", postIds: expect.any(Array) }]);
    expect(plan.untaggedRuns[0].postIds).toHaveLength(7);
  });
});
