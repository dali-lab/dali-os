import { afterEach, describe, it, expect, vi } from "vitest";
import {
  GALLERY_CAPTION_MAX,
  albumContributorsLabel,
  albumDateLabel,
  albumMetaLine,
  photoCount,
  GALLERY_MAX_PHOTOS,
  galleryByline,
  galleryColumnCount,
  galleryDownloadName,
  galleryDownloadHref,
  galleryFeedHref,
  parseTermCode,
  galleryKeyPrefix,
  isGalleryImageKey,
  layoutMasonry,
  parseNewPosts,
  parseTakenAt,
  takenAtFromDate,
  takenDateValue,
  scaledGalleryCopy,
  encodeGalleryImage,
  galleryDisplaySize,
  galleryOriginalKeyPrefix,
  isGalleryOriginalKey,
  GALLERY_DISPLAY_MAX,
} from "../gallery";

const UUID = "0b8f4a52-6a51-4c3e-9d5b-2f1a7c9e8d10";
const key = (userId = "u1", name = "photo.jpg") => `uploads/gallery/${userId}/${UUID}-${name}`;
const originalKey = (userId = "u1", name = "photo.jpg") =>
  `uploads/gallery-originals/${userId}/${UUID}-${name}`;
const row = (over: Record<string, unknown> = {}) => ({
  imageKey: key(),
  width: 1200,
  height: 800,
  color: "#AABBCC",
  caption: "  Demo day  ",
  ...over,
});

describe("isGalleryImageKey", () => {
  it("accepts the key uploadFileToS3 mints under the poster's prefix", () => {
    expect(galleryKeyPrefix("u1")).toBe("gallery/u1");
    expect(isGalleryImageKey(key(), "u1")).toBe(true);
  });

  it("rejects someone else's upload", () => {
    expect(isGalleryImageKey(key("u2"), "u1")).toBe(false);
  });

  it("rejects keys outside the gallery or with path tricks", () => {
    expect(isGalleryImageKey(`uploads/avatars/u1/${UUID}-a.png`, "u1")).toBe(false);
    expect(isGalleryImageKey(`uploads/gallery/u1/../payroll/${UUID}-a.png`, "u1")).toBe(false);
    expect(isGalleryImageKey(`uploads/gallery/u1/${UUID}-a/b.png`, "u1")).toBe(false);
    expect(isGalleryImageKey("uploads/gallery/u1/not-a-uuid-a.png", "u1")).toBe(false);
  });
});

describe("isGalleryOriginalKey", () => {
  it("accepts the poster's originals prefix", () => {
    expect(galleryOriginalKeyPrefix("u1")).toBe("gallery-originals/u1");
    expect(isGalleryOriginalKey(originalKey(), "u1")).toBe(true);
  });

  it("still accepts an original under the gallery prefix, from a composer loaded before the split", () => {
    expect(isGalleryOriginalKey(key(), "u1")).toBe(true);
  });

  it("rejects someone else's original and path tricks", () => {
    expect(isGalleryOriginalKey(originalKey("u2"), "u1")).toBe(false);
    expect(isGalleryOriginalKey(`uploads/gallery-originals/u1/../x/${UUID}-a.png`, "u1")).toBe(false);
  });

  it("keeps originals out of the display and tile keys", () => {
    expect(isGalleryImageKey(originalKey(), "u1")).toBe(false);
  });
});

describe("parseNewPosts", () => {
  it("trims captions, lowercases colours and keeps composer order", () => {
    const posts = parseNewPosts(JSON.stringify([row(), row({ caption: "", width: 10 })]), "u1");
    const base = { imageKey: key(), displayKey: null, thumbKey: null, height: 800, color: "#aabbcc", takenAt: null };
    expect(posts).toEqual([
      { ...base, width: 1200, caption: "Demo day" },
      { ...base, width: 10, caption: null },
    ]);
  });

  it("keeps the poster's own original, display and thumbnail keys", () => {
    const keys = {
      imageKey: originalKey(),
      displayKey: key("u1", "display.webp"),
      thumbKey: key("u1", "thumb.webp"),
    };
    expect(parseNewPosts(JSON.stringify([row(keys)]), "u1")?.[0]).toMatchObject(keys);
  });

  it("treats a missing caption as none", () => {
    expect(parseNewPosts(JSON.stringify([row({ caption: undefined })]), "u1")?.[0].caption).toBeNull();
  });

  it.each([
    ["not JSON", "{"],
    ["an empty list", "[]"],
    ["an object", JSON.stringify(row())],
    ["a foreign key", JSON.stringify([row({ imageKey: key("u2") })])],
    ["a foreign thumbnail", JSON.stringify([row({ thumbKey: key("u2", "thumb.webp") })])],
    ["a numeric thumbnail", JSON.stringify([row({ thumbKey: 7 })])],
    ["a foreign display copy", JSON.stringify([row({ displayKey: key("u2", "display.webp") })])],
    ["a display copy under originals", JSON.stringify([row({ displayKey: originalKey() })])],
    ["a numeric display copy", JSON.stringify([row({ displayKey: 7 })])],
    ["a foreign original", JSON.stringify([row({ imageKey: originalKey("u2") })])],
    ["a zero width", JSON.stringify([row({ width: 0 })])],
    ["a fractional height", JSON.stringify([row({ height: 1.5 })])],
    ["a huge side", JSON.stringify([row({ width: 20_001 })])],
    ["a named colour", JSON.stringify([row({ color: "red" })])],
    ["a numeric caption", JSON.stringify([row({ caption: 5 })])],
    ["a long caption", JSON.stringify([row({ caption: "x".repeat(GALLERY_CAPTION_MAX + 1) })])],
    ["an unreadable taken date", JSON.stringify([row({ takenAt: "last spring" })])],
    ["a numeric taken date", JSON.stringify([row({ takenAt: 1551741725000 })])],
    ["a future taken date", JSON.stringify([row({ takenAt: "2999-01-01T00:00:00Z" })])],
    ["too many photos", JSON.stringify(Array.from({ length: GALLERY_MAX_PHOTOS + 1 }, () => row()))],
  ])("rejects %s", (_, raw) => {
    expect(parseNewPosts(raw, "u1")).toBeNull();
  });

  it("rejects the whole batch when one row is bad", () => {
    expect(parseNewPosts(JSON.stringify([row(), row({ color: "#12" })]), "u1")).toBeNull();
  });

  it("keeps the date a photo was taken as ISO", () => {
    const [post] = parseNewPosts(JSON.stringify([row({ takenAt: "2019-03-04T18:22:05-05:00" })]), "u1")!;
    expect(post.takenAt).toBe("2019-03-04T23:22:05.000Z");
  });

  it("accepts the maximum batch", () => {
    const raw = JSON.stringify(Array.from({ length: GALLERY_MAX_PHOTOS }, () => row()));
    expect(parseNewPosts(raw, "u1")).toHaveLength(GALLERY_MAX_PHOTOS);
  });
});

describe("galleryByline", () => {
  it("adds a two-digit class year", () => {
    expect(galleryByline("Maya Chen", 2026)).toBe("Maya Chen '26");
    expect(galleryByline("Old Timer", 2005)).toBe("Old Timer '05");
  });

  it("shows the name alone without a year", () => {
    expect(galleryByline("Tim Bower", null)).toBe("Tim Bower");
  });
});

describe("galleryColumnCount", () => {
  it("fits about one column per 240px, between two and six", () => {
    expect(galleryColumnCount(300)).toBe(2);
    expect(galleryColumnCount(960)).toBe(4);
    expect(galleryColumnCount(1200)).toBe(5);
    expect(galleryColumnCount(4000)).toBe(6);
  });
});

describe("layoutMasonry", () => {
  const tile = (id: string, width: number, height: number) => ({ id, width, height });
  const ids = (cols: { id: string }[][]) => cols.map((c) => c.map((t) => t.id));

  it("fills left to right while the columns are level", () => {
    const items = ["a", "b", "c"].map((id) => tile(id, 100, 100));
    expect(ids(layoutMasonry(items, 3))).toEqual([["a"], ["b"], ["c"]]);
  });

  it("drops each tile into the shortest column", () => {
    const items = [tile("tall", 100, 300), tile("wide", 300, 100), tile("next", 100, 100)];
    expect(ids(layoutMasonry(items, 2))).toEqual([["tall"], ["wide", "next"]]);
  });

  it("keeps every item exactly once", () => {
    const items = Array.from({ length: 23 }, (_, i) => tile(String(i), 100, 50 + i * 7));
    const cols = layoutMasonry(items, 4);
    expect(cols).toHaveLength(4);
    expect(cols.flat().map((t) => t.id).sort()).toEqual(items.map((t) => t.id).sort());
  });

  it("falls back to one column", () => {
    expect(ids(layoutMasonry([tile("a", 1, 1), tile("b", 1, 1)], 0))).toEqual([["a", "b"]]);
  });
});

describe("galleryFeedHref", () => {
  it("is the bare feed with no filter", () => {
    expect(galleryFeedHref({})).toBe("/community/gallery");
  });

  it("filters to a person, a term, or both", () => {
    expect(galleryFeedHref({ by: "u7" })).toBe("/community/gallery?by=u7");
    expect(galleryFeedHref({ term: "24S" })).toBe("/community/gallery?term=24S");
    expect(galleryFeedHref({ by: "u7", term: "24S" })).toBe("/community/gallery?by=u7&term=24S");
  });

  it("keeps the filters alongside a trimmed search", () => {
    expect(galleryFeedHref({ by: "u7", term: "24S", q: "  demo day " })).toBe(
      "/community/gallery?by=u7&term=24S&q=demo+day",
    );
  });

  it("drops a blank search", () => {
    expect(galleryFeedHref({ q: "   " })).toBe("/community/gallery");
  });
});

describe("parseTermCode", () => {
  it("reads a term code in either case and rejects anything else", () => {
    expect(parseTermCode("24s")).toBe("24S");
    expect(parseTermCode(" 26F ")).toBe("26F");
    for (const bad of [null, "", "24Q", "2024S", "spring"]) expect(parseTermCode(bad)).toBeNull();
  });
});

describe("galleryDownloadHref", () => {
  it("points at the post's download route", () => {
    expect(galleryDownloadHref("p1")).toBe("/community/gallery/p1/download");
  });
});

describe("galleryDownloadName", () => {
  const key = `uploads/gallery/u1/${UUID}-IMG_0042.JPG`;

  it("names the file after the caption's first words, keeping the extension", () => {
    expect(galleryDownloadName("Demo Day setup in the atrium!", key)).toBe(
      "gallery-demo-day-setup-in-the-atrium.jpg",
    );
  });

  it("folds accents and drops emoji", () => {
    expect(galleryDownloadName("Café night 🎉", key)).toBe("gallery-cafe-night.jpg");
  });

  it("caps the name without leaving a trailing dash", () => {
    const name = galleryDownloadName("word ".repeat(30), key);
    expect(name.length).toBeLessThanOrEqual("gallery-.jpg".length + 48);
    expect(name).not.toMatch(/-\.jpg$/);
  });

  it("falls back to photo without a usable caption", () => {
    expect(galleryDownloadName(null, key)).toBe("gallery-photo.jpg");
    expect(galleryDownloadName("🎉🎉", key)).toBe("gallery-photo.jpg");
  });

  it("uses jpg when the key has no extension", () => {
    expect(galleryDownloadName("x", `uploads/gallery/u1.d/${UUID}-noext`)).toBe("gallery-x.jpg");
  });
});

describe("encodeGalleryImage", () => {
  // A canvas that encodes the listed types and falls back to PNG for anything else, as browsers do.
  const canvas = (supported: string[]) => {
    const calls: Array<[string, number]> = [];
    const toBlob = async (type: string, quality: number) => {
      calls.push([type, quality]);
      return new Blob(["x"], { type: supported.includes(type) ? type : "image/png" });
    };
    return { calls, toBlob };
  };

  it("uses WebP where the browser can encode it", async () => {
    const { calls, toBlob } = canvas(["image/webp", "image/jpeg"]);
    const file = await encodeGalleryImage(toBlob, "thumb");
    expect(file?.type).toBe("image/webp");
    expect(file?.name).toBe("thumb.webp");
    expect(calls).toEqual([["image/webp", 0.82]]);
  });

  it("encodes the display copy at a higher quality, named for what it is", async () => {
    const { calls, toBlob } = canvas(["image/webp"]);
    const file = await encodeGalleryImage(toBlob, "display");
    expect(file?.name).toBe("display.webp");
    expect(calls).toEqual([["image/webp", 0.85]]);
  });

  it("falls back to JPEG when WebP comes back as PNG (Safari, the macOS desktop app)", async () => {
    const { calls, toBlob } = canvas(["image/jpeg"]);
    const file = await encodeGalleryImage(toBlob, "display");
    expect(file?.type).toBe("image/jpeg");
    expect(file?.name).toBe("display.jpg");
    expect(calls.map(([type]) => type)).toEqual(["image/webp", "image/jpeg"]);
  });

  it("names both copies so they pass the gallery accept list and key check", async () => {
    for (const kind of ["thumb", "display"] as const) {
      for (const supported of [["image/webp"], ["image/jpeg"]]) {
        const file = await encodeGalleryImage(canvas(supported).toBlob, kind);
        expect(isGalleryImageKey(key("u1", file!.name), "u1")).toBe(true);
      }
    }
  });

  it("gives up when neither format encodes, so the page uses the original", async () => {
    expect(await encodeGalleryImage(canvas([]).toBlob, "thumb")).toBeNull();
    expect(await encodeGalleryImage(async () => null, "display")).toBeNull();
  });
});

describe("galleryDisplaySize", () => {
  it("skips the copy when the long side already fits", () => {
    expect(galleryDisplaySize(GALLERY_DISPLAY_MAX, 1000)).toBeNull();
    expect(galleryDisplaySize(640, 480)).toBeNull();
  });

  it("scales a landscape photo to the cap on its width", () => {
    expect(galleryDisplaySize(4032, 3024)).toEqual({ width: 2048, height: 1536 });
  });

  it("scales a portrait photo to the cap on its height", () => {
    expect(galleryDisplaySize(3024, 4032)).toEqual({ width: 1536, height: 2048 });
  });

  it("never rounds a thin side down to nothing", () => {
    expect(galleryDisplaySize(20_000, 2)).toEqual({ width: 2048, height: 1 });
  });
});

describe("scaledGalleryCopy", () => {
  function stubCanvas(supported: string[]) {
    const ctx = {
      drawImage: vi.fn(),
      fillRect: vi.fn(),
      globalCompositeOperation: "source-over",
      fillStyle: "",
    };
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => ctx,
      toBlob: (done: (blob: Blob | null) => void, type: string) =>
        done(new Blob(["x"], { type: supported.includes(type) ? type : "image/png" })),
    };
    vi.stubGlobal("document", { createElement: () => canvas });
    return { ctx, canvas };
  }
  const bitmap = {} as ImageBitmap;

  afterEach(() => vi.unstubAllGlobals());

  it("keeps transparency when the browser can encode WebP", async () => {
    const { ctx, canvas } = stubCanvas(["image/webp", "image/jpeg"]);

    const copy = await scaledGalleryCopy(bitmap, 300, 200, "display");

    expect(copy?.type).toBe("image/webp");
    expect([canvas.width, canvas.height]).toEqual([300, 200]);
    expect(ctx.drawImage).toHaveBeenCalledWith(bitmap, 0, 0, 300, 200);
    expect(ctx.fillRect).not.toHaveBeenCalled();
  });

  it("paints white behind the image for the WebKit JPEG fallback", async () => {
    const { ctx } = stubCanvas(["image/jpeg"]);

    const copy = await scaledGalleryCopy(bitmap, 300, 200, "display");

    expect(copy?.type).toBe("image/jpeg");
    expect(ctx.globalCompositeOperation).toBe("destination-over");
    expect(ctx.fillStyle).toBe("#fff");
    expect(ctx.fillRect).toHaveBeenCalledWith(0, 0, 300, 200);
  });
});

describe("parseTakenAt", () => {
  const now = Date.parse("2026-11-11T12:00:00Z");

  it("treats a missing date as none", () => {
    expect(parseTakenAt(undefined, now)).toBeNull();
    expect(parseTakenAt(null, now)).toBeNull();
    expect(parseTakenAt("", now)).toBeNull();
  });

  it("allows a day of clock skew but nothing later", () => {
    expect(parseTakenAt("2026-11-12T11:00:00Z", now)).toBe("2026-11-12T11:00:00.000Z");
    expect(parseTakenAt("2026-11-12T13:00:00Z", now)).toBeUndefined();
  });

  it("refuses dates before 1900", () => {
    expect(parseTakenAt("1899-12-31T00:00:00Z", now)).toBeUndefined();
    expect(parseTakenAt("1900-01-01T00:00:00Z", now)).toBe("1900-01-01T00:00:00.000Z");
  });
});

describe("taken date picker", () => {
  it("shows the poster's own day and is blank without a date", () => {
    expect(takenDateValue(new Date(2019, 2, 4, 23, 30).toISOString())).toBe("2019-03-04");
    expect(takenDateValue(null)).toBe("");
  });

  it("keeps the photo's own time when the day doesn't change", () => {
    const exif = new Date(2019, 2, 4, 18, 22, 5).toISOString();
    expect(takenAtFromDate("2019-03-04", exif)).toBe(exif);
  });

  it("puts a newly picked day at noon UTC", () => {
    const exif = new Date(2019, 2, 4, 18, 22, 5).toISOString();
    expect(takenAtFromDate("2018-07-01", exif)).toBe("2018-07-01T12:00:00.000Z");
    expect(takenAtFromDate("2018-07-01", null)).toBe("2018-07-01T12:00:00.000Z");
  });

  it("clears the date when the picker is emptied", () => {
    expect(takenAtFromDate("", "2018-07-01T12:00:00.000Z")).toBeNull();
  });
});

describe("album meta", () => {
  const people = [
    { id: "a", name: "Ada" },
    { id: "b", name: "Grace" },
  ];

  it("names one, two, or two and a count of the rest", () => {
    expect(albumContributorsLabel(people.slice(0, 1), 1)).toBe("Ada");
    expect(albumContributorsLabel(people, 2)).toBe("Ada and Grace");
    expect(albumContributorsLabel(people, 3)).toBe("Ada, Grace and 1 other");
    expect(albumContributorsLabel(people, 5)).toBe("Ada, Grace and 3 others");
    expect(albumContributorsLabel([], 0)).toBe("");
  });

  it("drops the year for the current one and adds it otherwise", () => {
    const now = new Date("2026-12-02T12:00:00Z");
    expect(albumDateLabel("2026-11-17T15:00:00Z", now)).toBe("Nov 17");
    expect(albumDateLabel("2024-05-30T15:00:00Z", now)).toBe("May 30, 2024");
  });

  it("adds the hidden count only when there is one", () => {
    const base = { count: 117, hiddenCount: 0, date: "2026-11-17T15:00:00Z", contributors: [people[0]], contributorCount: 1 };
    expect(albumMetaLine(base)).toBe(`117 photos · ${albumDateLabel(base.date)} · Ada`);
    expect(albumMetaLine({ ...base, hiddenCount: 2 })).toContain("117 photos · 2 hidden · ");
  });

  it("uses the singular for one photo", () => {
    expect(photoCount(1)).toBe("1 photo");
  });
});
