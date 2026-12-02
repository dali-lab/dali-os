import { GALLERY_ALBUM_FOLD, GALLERY_ALBUM_TITLE_MAX } from "./gallery";

export type BackfillPost = {
  id: string;
  authorId: string;
  caption: string | null;
  feedAt: Date;
  createdAt: Date;
  albumId: string | null;
};

export type PlannedAlbum = {
  title: string;
  source: "event" | "archive";
  creatorId: string;
  postIds: string[];
  clearCaptions: { id: string; caption: string }[];
};

export type BackfillPlan = {
  albums: PlannedAlbum[];
  skippedArchive: { title: string; count: number }[];
  untaggedRuns: { authorId: string; day: string; postIds: string[] }[];
};

const ARCHIVE_TAG = "#dali-archive";
const BARE_YEAR = /^#(19|20)\d{2}$/;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MS_PER_DAY = 86_400_000;

const tokens = (caption: string | null) => (caption ?? "").split(/\s+/).filter(Boolean);
const hashtags = (caption: string | null) => tokens(caption).filter((t) => t.startsWith("#") && t.length > 1);

export const isOnlyHashtags = (caption: string | null) => {
  const all = tokens(caption);
  return all.length > 0 && all.every((t) => t.startsWith("#") && t.length > 1);
};

/** "#technigala-26F" becomes "Technigala 26F". */
export function titleFromTag(tag: string): string {
  const words = tag.replace(/^#/, "").split(/[-_\s]+/).filter(Boolean);
  const title = words
    .map((w) => (/\d/.test(w) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()))
    .join(" ");
  return title.slice(0, GALLERY_ALBUM_TITLE_MAX);
}

/** The calendar day in America/New_York, as YYYY-MM-DD. */
export function easternDayKey(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)!.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

const dayNumber = (key: string) => Date.parse(`${key}T00:00:00Z`) / MS_PER_DAY;

function dayLabel(key: string) {
  const [, m, d] = key.split("-").map(Number);
  return `${MONTHS[m - 1]} ${d}`;
}

/** "Archive, Mar 23 2024", "Archive, Mar 23 and 24 2024", "Archive, Mar 30 to Apr 2 2024". */
export function archiveTitle(firstDay: string, lastDay: string): string {
  const [fy] = firstDay.split("-");
  const [ly] = lastDay.split("-");
  if (firstDay === lastDay) return `Archive, ${dayLabel(firstDay)} ${fy}`;
  const joiner = dayNumber(lastDay) - dayNumber(firstDay) === 1 ? "and" : "to";
  const sameMonth = firstDay.slice(0, 7) === lastDay.slice(0, 7);
  const end = sameMonth ? String(Number(lastDay.slice(8))) : dayLabel(lastDay);
  if (fy !== ly) return `Archive, ${dayLabel(firstDay)} ${fy} ${joiner} ${dayLabel(lastDay)} ${ly}`;
  return `Archive, ${dayLabel(firstDay)} ${joiner} ${end} ${fy}`;
}

const byFeed = (a: BackfillPost, b: BackfillPost) =>
  a.feedAt.getTime() - b.feedAt.getTime() ||
  a.createdAt.getTime() - b.createdAt.getTime() ||
  (a.id < b.id ? -1 : 1);

/** Which hashtag-captioned photos become albums, and what to leave for Core to group by hand. */
export function planAlbumBackfill(allPosts: BackfillPost[]): BackfillPlan {
  const posts = allPosts.filter((p) => p.albumId === null).sort(byFeed);
  const events = new Map<string, { title: string; posts: BackfillPost[] }>();
  const archive: BackfillPost[] = [];
  const untagged: BackfillPost[] = [];

  for (const post of posts) {
    const tags = hashtags(post.caption).map((t) => t.toLowerCase());
    const event = tags.find((t) => t !== ARCHIVE_TAG && !BARE_YEAR.test(t));
    if (event) {
      const group = events.get(event) ?? { title: titleFromTag(event), posts: [] };
      group.posts.push(post);
      events.set(event, group);
    } else if (tags.includes(ARCHIVE_TAG)) archive.push(post);
    else untagged.push(post);
  }

  const albums: PlannedAlbum[] = [];
  const toAlbum = (title: string, source: PlannedAlbum["source"], group: BackfillPost[]): PlannedAlbum => ({
    title,
    source,
    creatorId: group[0].authorId,
    postIds: group.map((p) => p.id),
    clearCaptions: group.filter((p) => isOnlyHashtags(p.caption)).map((p) => ({ id: p.id, caption: p.caption! })),
  });

  for (const { title, posts: group } of events.values()) albums.push(toAlbum(title, "event", group));

  const skippedArchive: BackfillPlan["skippedArchive"] = [];
  const days = new Map<string, BackfillPost[]>();
  for (const post of archive) {
    const key = easternDayKey(post.feedAt);
    days.set(key, [...(days.get(key) ?? []), post]);
  }
  const sortedDays = [...days.keys()].sort();
  let run: string[] = [];
  const flush = () => {
    if (run.length === 0) return;
    const group = run.flatMap((d) => days.get(d)!).sort(byFeed);
    const title = archiveTitle(run[0], run[run.length - 1]);
    if (group.length > GALLERY_ALBUM_FOLD) albums.push(toAlbum(title, "archive", group));
    else skippedArchive.push({ title, count: group.length });
    run = [];
  };
  for (const day of sortedDays) {
    if (run.length && dayNumber(day) - dayNumber(run[run.length - 1]) !== 1) flush();
    run.push(day);
  }
  flush();

  const runs = new Map<string, BackfillPost[]>();
  for (const post of untagged) {
    const key = `${post.authorId}|${easternDayKey(post.feedAt)}`;
    runs.set(key, [...(runs.get(key) ?? []), post]);
  }
  const untaggedRuns = [...runs.entries()]
    .filter(([, group]) => group.length > GALLERY_ALBUM_FOLD)
    .map(([key, group]) => ({
      authorId: group[0].authorId,
      day: key.split("|")[1],
      postIds: group.map((p) => p.id),
    }));

  albums.sort((a, b) => byFeed(posts.find((p) => p.id === a.postIds[0])!, posts.find((p) => p.id === b.postIds[0])!));
  return { albums, skippedArchive, untaggedRuns };
}
