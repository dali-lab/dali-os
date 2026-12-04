// Community gallery. Client-safe: limits, key and payload validation, and the
// masonry layout shared by the feed, the post page and the action.

export const GALLERY_EMOJI = ["❤️", "🔥", "😂", "👏", "😮", "🎉"] as const;

export const GALLERY_CAPTION_MAX = 500;
export const GALLERY_COMMENT_MAX = 1000;
// Each photo is up to three presigns (original, display copy, tile) against
// the presign route's 30 a minute, so a full batch has to fit in 10.
export const GALLERY_MAX_PHOTOS = 10;
export const GALLERY_PAGE_SIZE = 40;
/** Distinct reports that hide a post until Core restores it. */
export const GALLERY_REPORTS_TO_HIDE = 2;
export const GALLERY_ACCEPT = "image/png,image/jpeg,image/webp,image/gif";
/** Tiles load a thumbnail this wide; originals at or under it are used as-is. */
export const GALLERY_THUMB_WIDTH = 640;
/** The post page loads a copy this long on its longest side. */
export const GALLERY_DISPLAY_MAX = 2048;

const ENCODINGS = [
  { type: "image/webp", ext: "webp" },
  { type: "image/jpeg", ext: "jpg" },
] as const;

const QUALITY = { thumb: 0.82, display: 0.85 } as const;

// WebKit (Safari and the macOS desktop app) can't encode WebP and hands back
// a PNG instead, which would be bigger than the JPEG it can encode.
export async function encodeGalleryImage(
  toBlob: (type: string, quality: number) => Promise<Blob | null>,
  kind: keyof typeof QUALITY,
): Promise<File | null> {
  for (const { type, ext } of ENCODINGS) {
    const blob = await toBlob(type, QUALITY[kind]);
    if (blob?.type === type) return new File([blob], `${kind}.${ext}`, { type });
  }
  return null;
}

export function scaledGalleryCopy(
  bitmap: ImageBitmap,
  width: number,
  height: number,
  kind: keyof typeof QUALITY,
): Promise<File | null> {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  ctx?.drawImage(bitmap, 0, 0, width, height);
  return encodeGalleryImage((type, quality) => {
    // JPEG has no alpha, so transparent areas would otherwise encode as black.
    if (type === "image/jpeg" && ctx) {
      ctx.globalCompositeOperation = "destination-over";
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, width, height);
    }
    return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
  }, kind);
}

/** The display copy's size, or null when the original is already small enough to show. */
export function galleryDisplaySize(
  width: number,
  height: number,
): { width: number; height: number } | null {
  const long = Math.max(width, height);
  if (long <= GALLERY_DISPLAY_MAX) return null;
  const scale = GALLERY_DISPLAY_MAX / long;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** The prefix a viewer's display copies and tiles go under (the presign route adds uploads/). */
export function galleryKeyPrefix(userId: string): string {
  return `gallery/${userId}`;
}

/** The prefix a viewer's untouched originals go under. */
export function galleryOriginalKeyPrefix(userId: string): string {
  return `gallery-originals/${userId}`;
}

function isKeyUnder(key: string, prefix: string): boolean {
  const scoped = `uploads/${prefix}/`;
  if (!key.startsWith(scoped)) return false;
  return /^[0-9a-f-]{36}-[A-Za-z0-9._-]{1,200}$/.test(key.slice(scoped.length));
}

// The action stores whatever key the client names, so it only accepts the
// shape uploadFileToS3 mints under the poster's own prefix.
export function isGalleryImageKey(key: string, userId: string): boolean {
  return isKeyUnder(key, galleryKeyPrefix(userId));
}

// Originals used to go under the gallery prefix itself, and a composer loaded
// before that changed still sends them there.
export function isGalleryOriginalKey(key: string, userId: string): boolean {
  return isKeyUnder(key, galleryOriginalKeyPrefix(userId)) || isGalleryImageKey(key, userId);
}

export type NewGalleryPost = {
  imageKey: string;
  displayKey: string | null;
  thumbKey: string | null;
  width: number;
  height: number;
  color: string;
  caption: string | null;
  /** When the photo was taken, as ISO, from its EXIF or what the poster set. */
  takenAt: string | null;
};

const MAX_SIDE = 20_000;
const isSide = (n: unknown): n is number =>
  typeof n === "number" && Number.isInteger(n) && n > 0 && n <= MAX_SIDE;

const EARLIEST_TAKEN = Date.UTC(1900, 0, 1);
const CLOCK_SKEW_MS = 24 * 60 * 60 * 1000;

/** The ISO time, or undefined when it isn't a plausible date a photo was taken. */
export function parseTakenAt(raw: unknown, now = Date.now()): string | null | undefined {
  if (raw == null || raw === "") return null;
  if (typeof raw !== "string") return undefined;
  const time = new Date(raw).getTime();
  if (Number.isNaN(time) || time < EARLIEST_TAKEN || time > now + CLOCK_SKEW_MS) return undefined;
  return new Date(time).toISOString();
}

/** Parses the composer's payload; null when any row is malformed. */
export function parseNewPosts(raw: string, userId: string): NewGalleryPost[] | null {
  let rows: unknown;
  try {
    rows = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!Array.isArray(rows) || rows.length === 0 || rows.length > GALLERY_MAX_PHOTOS) return null;
  const posts: NewGalleryPost[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") return null;
    const { imageKey, displayKey, thumbKey, width, height, color, caption, takenAt } =
      row as Record<string, unknown>;
    if (typeof imageKey !== "string" || !isGalleryOriginalKey(imageKey, userId)) return null;
    for (const copy of [displayKey, thumbKey]) {
      if (copy != null && (typeof copy !== "string" || !isGalleryImageKey(copy, userId))) return null;
    }
    if (!isSide(width) || !isSide(height)) return null;
    if (typeof color !== "string" || !/^#[0-9a-f]{6}$/i.test(color)) return null;
    if (caption != null && typeof caption !== "string") return null;
    const text = typeof caption === "string" ? caption.trim() : "";
    if (text.length > GALLERY_CAPTION_MAX) return null;
    const taken = parseTakenAt(takenAt);
    if (taken === undefined) return null;
    posts.push({
      imageKey,
      displayKey: typeof displayKey === "string" ? displayKey : null,
      thumbKey: typeof thumbKey === "string" ? thumbKey : null,
      width,
      height,
      color: color.toLowerCase(),
      caption: text || null,
      takenAt: taken,
    });
  }
  return posts;
}

const pad2 = (n: number) => String(n).padStart(2, "0");

/** A date picker's YYYY-MM-DD for the poster's own day. */
export function takenDateValue(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** The poster picked a day: keep the photo's own time on that day, else noon UTC so it reads the same day everywhere. */
export function takenAtFromDate(value: string, current: string | null): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  if (current && takenDateValue(current) === value) return current;
  return `${value}T12:00:00.000Z`;
}

/** "Maya Chen '26"; staff with no class year show the name alone. */
export function galleryByline(name: string, classYear: number | null): string {
  return classYear ? `${name} '${String(classYear % 100).padStart(2, "0")}` : name;
}

/** Columns for a feed of the given width: about one per 240px, two to six. */
export function galleryColumnCount(width: number): number {
  return Math.min(6, Math.max(2, Math.floor(width / 240)));
}

// Each tile goes to the column that is currently shortest, so the feed reads
// left to right and the columns end close together. Height is the image's
// aspect plus a fixed allowance for the caption and byline under it.
export function layoutMasonry<T extends { width: number; height: number }>(
  items: T[],
  columns: number,
  footerRatio = 0.3,
): T[][] {
  const cols: T[][] = Array.from({ length: Math.max(1, columns) }, () => []);
  const heights = cols.map(() => 0);
  for (const item of items) {
    let target = 0;
    for (let i = 1; i < heights.length; i++) if (heights[i] < heights[target]) target = i;
    cols[target].push(item);
    heights[target] += item.height / item.width + footerRatio;
  }
  return cols;
}

/** "gallery-demo-day-setup.jpg": the caption's first words, or the post's own name without one. */
export function galleryDownloadName(caption: string | null, imageKey: string): string {
  const dot = imageKey.lastIndexOf(".");
  const ext = dot > imageKey.lastIndexOf("/") ? imageKey.slice(dot + 1).toLowerCase() : "jpg";
  const slug = (caption ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/, "");
  return `gallery-${slug || "photo"}.${ext}`;
}

export const GALLERY_FEED = "/community/gallery";

/** Saves the untouched original: the route redirects to a link S3 serves as an attachment. */
export const galleryDownloadHref = (postId: string) => `${GALLERY_FEED}/${postId}/download`;

/** The feed's URL for a filter. An album stands alone; a person and a term combine, and search keeps both. */
export function galleryFeedHref({
  by = null,
  term = null,
  q = "",
  album = null,
  view = "feed",
}: {
  by?: string | null;
  term?: string | null;
  q?: string;
  album?: string | null;
  view?: FeedView;
}): string {
  const params = new URLSearchParams();
  if (view === "albums") params.set("view", "albums");
  if (album) params.set("album", album);
  else {
    if (by) params.set("by", by);
    if (term) params.set("term", term);
  }
  if (q.trim()) params.set("q", q.trim());
  const qs = params.toString();
  return qs ? `${GALLERY_FEED}?${qs}` : GALLERY_FEED;
}

/** A term code like "24S", or null. */
export function parseTermCode(raw: string | null): string | null {
  const code = (raw ?? "").trim().toUpperCase();
  return /^\d{2}[WSXF]$/.test(code) ? code : null;
}

export const GALLERY_ALBUM_FOLD = 6;
export const GALLERY_ALBUM_TITLE_MAX = 80;
export const GALLERY_ALBUMS_PAGE_SIZE = 24;
export const GALLERY_ALBUM_SEARCH_LIMIT = 8;
export const GALLERY_YEAR_AGO_PHOTOS = 6;
export const GALLERY_YEAR_AGO_DAYS = 3;
export const GALLERY_ZIP_ORIGINALS_LIMIT = 3.5 * 1024 ** 3;

export const shouldFoldAlbum = (visibleCount: number) => visibleCount > GALLERY_ALBUM_FOLD;

export function parseAlbumTitle(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const title = raw.replace(/\s+/g, " ").trim();
  return title.length >= 1 && title.length <= GALLERY_ALBUM_TITLE_MAX ? title : null;
}

export type FeedKey = { feedAt: string; createdAt: string; id: string };

export function compareFeedKeys(a: FeedKey, b: FeedKey): number {
  const by = (x: string, y: string) => (x === y ? 0 : x > y ? -1 : 1);
  return by(a.feedAt, b.feedAt) || by(a.createdAt, b.createdAt) || by(a.id, b.id);
}

export function encodeFeedCursor(key: FeedKey): string {
  const json = JSON.stringify([key.feedAt, key.createdAt, key.id]);
  return btoa(String.fromCharCode(...new TextEncoder().encode(json)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export function decodeFeedCursor(cursor: string): FeedKey | null {
  try {
    const b64 = cursor.replace(/-/g, "+").replace(/_/g, "/");
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
    if (!Array.isArray(parsed) || parsed.length !== 3) return null;
    const [feedAt, createdAt, id] = parsed;
    if (typeof feedAt !== "string" || typeof createdAt !== "string" || typeof id !== "string") return null;
    if (Number.isNaN(Date.parse(feedAt)) || Number.isNaN(Date.parse(createdAt))) return null;
    return { feedAt, createdAt, id };
  } catch {
    return null;
  }
}

export function mergeFeedTiles<P extends FeedKey, A extends FeedKey>(
  posts: P[],
  albums: A[],
  cursor: FeedKey | null,
  limit: number,
): { tiles: (P | A)[]; nextCursor: string | null } {
  const below = <T extends FeedKey>(items: T[]) =>
    cursor ? items.filter((t) => compareFeedKeys(cursor, t) < 0) : items;
  const merged = [...below(posts), ...below(albums)].sort(compareFeedKeys);
  const tiles = merged.slice(0, limit);
  const nextCursor = merged.length > limit ? encodeFeedCursor(tiles[tiles.length - 1]) : null;
  return { tiles, nextCursor };
}

const MS_PER_DAY = 86_400_000;

function easternDay(date: Date): { year: number; month: number; day: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).formatToParts(date);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return { year: get("year"), month: get("month"), day: get("day") };
}

// A fixed non-leap year, so Feb 29 sits on Feb 28 and the circle is always 365 days.
const dayOfCircle = ({ month, day }: { month: number; day: number }) =>
  Math.floor((Date.UTC(2001, month - 1, month === 2 ? Math.min(day, 28) : day) - Date.UTC(2001, 0, 1)) / MS_PER_DAY);

export type PastYearCandidate = { id: string; date: Date; count: number };

export function pickPastYearAlbum<T extends PastYearCandidate>(
  albums: T[],
  now: Date,
  days = GALLERY_YEAR_AGO_DAYS,
): T | null {
  const today = easternDay(now);
  const todayCircle = dayOfCircle(today);
  let best: { album: T; year: number } | null = null;
  for (const album of albums) {
    const day = easternDay(album.date);
    if (day.year >= today.year) continue;
    const gap = Math.abs(dayOfCircle(day) - todayCircle);
    if (Math.min(gap, 365 - gap) > days) continue;
    const better =
      !best ||
      day.year > best.year ||
      (day.year === best.year &&
        (album.count > best.album.count ||
          (album.count === best.album.count && album.date > best.album.date)));
    if (better) best = { album, year: day.year };
  }
  return best?.album ?? null;
}

export const albumYear = (date: Date) => easternDay(date).year;

export type ZipSource = "originals" | "display";

export const chooseZipSource = (originalBytes: number): ZipSource =>
  originalBytes <= GALLERY_ZIP_ORIGINALS_LIMIT ? "originals" : "display";

export function dedupeNames(names: string[]): string[] {
  const seen = new Map<string, number>();
  const taken = new Set(names);
  return names.map((name) => {
    const n = (seen.get(name) ?? 0) + 1;
    seen.set(name, n);
    if (n === 1) return name;
    const dot = name.lastIndexOf(".");
    const stem = dot > 0 ? name.slice(0, dot) : name;
    const ext = dot > 0 ? name.slice(dot) : "";
    let k = n;
    let candidate = `${stem} (${k})${ext}`;
    while (taken.has(candidate)) candidate = `${stem} (${++k})${ext}`;
    taken.add(candidate);
    return candidate;
  });
}

export function albumZipName(title: string, source: ZipSource): string {
  const safe = title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim() || "Album";
  return `${safe}${source === "display" ? " (smaller copies)" : ""}.zip`;
}

export type FeedView = "feed" | "albums";

export type AlbumPerson = { id: string; name: string };

export function albumContributorsLabel(contributors: AlbumPerson[], total: number): string {
  const names = contributors.slice(0, total > 2 ? 2 : total).map((c) => c.name).filter(Boolean);
  const rest = total - names.length;
  if (names.length === 0) return "";
  if (rest > 0) return `${names.join(", ")} and ${rest} ${rest === 1 ? "other" : "others"}`;
  return names.length === 2 ? `${names[0]} and ${names[1]}` : names[0];
}

export const photoCount = (n: number) => `${n} ${n === 1 ? "photo" : "photos"}`;

const ALBUM_DAY = { month: "short", day: "numeric", timeZone: "America/New_York" } as const;

export function albumDateLabel(iso: string, now = new Date()): string {
  const date = new Date(iso);
  const year = (d: Date) => new Intl.DateTimeFormat("en-US", { year: "numeric", timeZone: "America/New_York" }).format(d);
  const day = new Intl.DateTimeFormat("en-US", ALBUM_DAY).format(date);
  return year(date) === year(now) ? day : `${day}, ${year(date)}`;
}

export function albumMetaLine(album: {
  count: number;
  hiddenCount: number;
  date: string | null;
  contributors: AlbumPerson[];
  contributorCount: number;
}): string {
  return [
    photoCount(album.count),
    album.hiddenCount > 0 ? `${album.hiddenCount} hidden` : null,
    album.date ? albumDateLabel(album.date) : null,
    albumContributorsLabel(album.contributors, album.contributorCount) || null,
  ]
    .filter(Boolean)
    .join(" · ");
}

export type AlbumChoice = { id: string } | { title: string } | null;

export const SLIDESHOW_INTERVAL_MS = 5000;
export const SLIDESHOW_IDLE_MS = 2000;

export const GALLERY_VECTOR_CANDIDATES = 120;
export const GALLERY_SEARCH_CAP = 120;
export const GALLERY_SIMILAR_STRIP = 6;
export const GALLERY_SIMILAR_MMR = 30;
export const GALLERY_MMR_LAMBDA = 0.7;
export const GALLERY_MMR_PER_GROUP = 3;
export const GALLERY_BATCH_WINDOW_MS = 2000;
export const GALLERY_VECTOR_MIN_SIM_DEFAULT = 0.06;
export const GALLERY_VECTOR_MIN_QUERY = 4;

export const isOffsetCursor = (cursor: string | null): cursor is string => cursor !== null && /^\d+$/.test(cursor);

/** Reciprocal rank fusion over ranked id lists. Ties keep the order ids first appeared in. */
export function rrf(lists: string[][], k = 60): string[] {
  const scores = new Map<string, number>();
  for (const list of lists) {
    const seen = new Set<string>();
    list.forEach((id, rank) => {
      if (seen.has(id)) return;
      seen.add(id);
      scores.set(id, (scores.get(id) ?? 0) + 1 / (k + rank + 1));
    });
  }
  const order = [...scores.keys()];
  return order
    .map((id, i) => ({ id, i, score: scores.get(id)! }))
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .map((s) => s.id);
}

export type SimilarCandidate = {
  id: string;
  authorId: string;
  albumId: string | null;
  /** Cosine similarity to the photo being matched. */
  sim: number;
  vec: number[];
};

const dot = (a: number[], b: number[]) => {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
};

/** Maximal marginal relevance: relevance traded against closeness to what is already picked, capped per author and per album. */
export function mmr<T extends SimilarCandidate>(
  candidates: T[],
  limit: number,
  { lambda = GALLERY_MMR_LAMBDA, perGroup = GALLERY_MMR_PER_GROUP } = {},
): T[] {
  const picked: T[] = [];
  const pool = [...candidates];
  const maxRedundancy = pool.map(() => -Infinity);
  const authors = new Map<string, number>();
  const albums = new Map<string, number>();
  while (picked.length < limit && pool.length > 0) {
    let best = -1;
    let bestScore = -Infinity;
    for (let i = 0; i < pool.length; i++) {
      const c = pool[i];
      if ((authors.get(c.authorId) ?? 0) >= perGroup) continue;
      if (c.albumId && (albums.get(c.albumId) ?? 0) >= perGroup) continue;
      const redundancy = picked.length ? maxRedundancy[i] : 0;
      const score = lambda * c.sim - (1 - lambda) * redundancy;
      if (score > bestScore) {
        best = i;
        bestScore = score;
      }
    }
    if (best < 0) break;
    const [chosen] = pool.splice(best, 1);
    maxRedundancy.splice(best, 1);
    picked.push(chosen);
    authors.set(chosen.authorId, (authors.get(chosen.authorId) ?? 0) + 1);
    if (chosen.albumId) albums.set(chosen.albumId, (albums.get(chosen.albumId) ?? 0) + 1);
    for (let i = 0; i < pool.length; i++) maxRedundancy[i] = Math.max(maxRedundancy[i], dot(pool[i].vec, chosen.vec));
  }
  return picked;
}

type Batchable = { id: string; authorId: string; createdAt: Date | string | number };

/** Posts by the same author within 2s of the target: the composer stamps one upload 1ms apart. */
export function batchOf<T extends Batchable>(target: Batchable, others: T[]): T[] {
  const at = new Date(target.createdAt).getTime();
  return others.filter(
    (o) =>
      o.id !== target.id &&
      o.authorId === target.authorId &&
      Math.abs(new Date(o.createdAt).getTime() - at) < GALLERY_BATCH_WINDOW_MS,
  );
}

export function applySimilarityCutoff<T extends { sim: number }>(hits: T[], minSim: number): T[] {
  return hits.filter((h) => h.sim >= minSim);
}
