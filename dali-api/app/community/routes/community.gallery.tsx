import { useEffect, useRef, useState } from "react";
import { redirect, useFetcher, useLoaderData, useRevalidator } from "react-router";
import { ArrowUp, Loader2 } from "lucide-react";
import type { Route } from "./+types/community.gallery";
import {
  firstPostAt,
  galleryAction,
  loadGalleryPage,
  loadGalleryPerson,
  searchGalleryPeople,
  parseFeedQuery,
  requireGalleryViewer,
  type FeedTile,
  type GalleryTileData,
} from "~/community/lib/gallery.server";
import {
  loadAlbumHeader,
  loadAlbumsGrid,
  loadYearAgo,
} from "~/community/lib/gallery-albums.server";
import { GalleryMasonry } from "~/community/components/GalleryMasonry";
import { GalleryNavRow, GalleryPostButton } from "~/community/components/GalleryNavRow";
import { NewGalleryPostsDialog } from "~/community/components/NewGalleryPostsDialog";
import { GALLERY_FEED, galleryByline, galleryFeedHref, type FeedView } from "~/community/lib/gallery";
import { EmptyState } from "~/components/ui/EmptyState";
import { useOsChrome } from "~/components/os-chrome";

export const meta: Route.MetaFunction = () => [{ title: "Gallery · DALI OS" }];

export const handle = {
  breadcrumb: () => "Gallery",
};

export async function loader({ request }: Route.LoaderArgs) {
  const viewer = await requireGalleryViewer(request);
  const url = new URL(request.url);
  const parsed = parseFeedQuery(url);
  const view: FeedView = url.searchParams.get("view") === "albums" ? "albums" : "feed";
  const firstPage = !parsed.cursor;

  if (view === "albums") {
    const grid = await loadAlbumsGrid(viewer, parsed.cursor);
    return {
      ...EMPTY_FEED,
      query: parsed,
      view,
      albums: grid.albums,
      albumsNextCursor: grid.nextCursor,
      userId: viewer.id,
    };
  }

  const album = parsed.album ? await loadAlbumHeader(viewer, parsed.album) : null;
  if (parsed.album && !album) throw redirect(GALLERY_FEED);
  const query = album ? { ...parsed, mine: false, by: null } : parsed;
  const unfiltered = !query.mine && !query.by && !query.q && !album;

  const [page, since, people, person, yearAgo] = await Promise.all([
    loadGalleryPage(viewer, query, { fold: unfiltered }),
    firstPage ? firstPostAt(viewer) : null,
    firstPage && query.q ? searchGalleryPeople(viewer, query.q) : [],
    query.by ? loadGalleryPerson(viewer, query.by) : null,
    firstPage && unfiltered ? loadYearAgo(viewer) : null,
  ]);
  return {
    ...page,
    query,
    firstPostAt: since,
    people,
    person,
    userId: viewer.id,
    view,
    album,
    yearAgo,
    albums: null,
    albumsNextCursor: null,
  };
}

const EMPTY_FEED = {
  posts: [] as GalleryTileData[],
  tiles: [] as FeedTile[],
  nextCursor: null as string | null,
  firstPostAt: null as string | null,
  people: [] as Awaited<ReturnType<typeof searchGalleryPeople>>,
  person: null as Awaited<ReturnType<typeof loadGalleryPerson>>,
  album: null as Awaited<ReturnType<typeof loadAlbumHeader>>,
  yearAgo: null as Awaited<ReturnType<typeof loadYearAgo>>,
};

export async function action({ request }: Route.ActionArgs) {
  return galleryAction(request, await requireGalleryViewer(request));
}

const NEW_POSTS_POLL_MS = 60_000;

export default function CommunityGallery() {
  const data = useLoaderData<typeof loader>();
  const { query } = data;
  const [composing, setComposing] = useState(false);

  // Later pages append below the loader's first page; a new filter starts over.
  const [more, setMore] = useState<{ posts: GalleryTileData[]; nextCursor: string | null }>({
    posts: [],
    nextCursor: data.nextCursor,
  });
  const queryKey = `${query.mine}|${query.by}|${query.q}`;
  useEffect(() => setMore({ posts: [], nextCursor: data.nextCursor }), [queryKey]);

  const pager = useFetcher<typeof loader>();
  useEffect(() => {
    if (pager.state !== "idle" || !pager.data) return;
    const page = pager.data;
    setMore((m) => ({
      posts: [...m.posts, ...page.posts.filter((p) => !m.posts.some((x) => x.id === p.id))],
      nextCursor: page.nextCursor,
    }));
  }, [pager.state, pager.data]);

  // A revalidation can pull a later page's first posts up into page one.
  const firstIds = new Set(data.posts.map((p) => p.id));
  const posts = [...data.posts, ...more.posts.filter((p) => !firstIds.has(p.id))];
  const loading = pager.state !== "idle";

  const sentinel = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !more.nextCursor) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting || pager.state !== "idle") return;
        const href = galleryFeedHref({ mine: query.mine, by: query.by, q: query.q });
        pager.load(`${href}${href.includes("?") ? "&" : "?"}cursor=${encodeURIComponent(more.nextCursor!)}`);
      },
      { rootMargin: "800px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [more.nextCursor, pager, query.mine, query.by, query.q]);

  const filtered = query.mine || query.by !== null || query.q !== "";
  const { person } = data;
  const chrome = useOsChrome();

  return (
    <div className="flex flex-col gap-4">
      <h1 className="sr-only">Gallery</h1>
      <NewPostsPill newestAt={data.posts[0]?.feedAt ?? null} enabled={!filtered} />
      <section className="flex flex-col gap-6">
        <div className="flex flex-col gap-4">
          <GalleryNavRow
            mine={query.mine}
            person={person}
            results={{ q: query.q, people: data.people, posts: data.posts }}
            onPost={() => setComposing(true)}
          />
          {person && (
            <p className="flex items-baseline gap-2">
              <span className={chrome.sectionTitle}>
                {galleryByline(person.name, person.classYear)}
              </span>
              <span className="text-sm text-os-muted">
                {person.postCount === 1 ? "1 post" : `${person.postCount} posts`}
              </span>
            </p>
          )}
        </div>

        {posts.length === 0 ? (
          person ? (
            <EmptyState className="py-16">
              {query.q ? `No posts by ${person.name} match "${query.q}".` : `${person.name} hasn't posted yet.`}
            </EmptyState>
          ) : (
            <EmptyFeed mine={query.mine} q={query.q} onPost={() => setComposing(true)} />
          )
        ) : (
          <>
            <GalleryMasonry posts={posts} hideBylines={person !== null} />
            <div ref={sentinel} aria-hidden />
            {loading && (
              <div className="flex justify-center py-6 text-os-grey">
                <Loader2 className="h-5 w-5 animate-spin" aria-label="Loading more" />
              </div>
            )}
            {!more.nextCursor && !filtered && (
              <FeedEnd firstPostAt={data.firstPostAt} onPost={() => setComposing(true)} />
            )}
          </>
        )}
      </section>
      {composing && <NewGalleryPostsDialog userId={data.userId} onClose={() => setComposing(false)} />}
    </div>
  );
}

function FeedEnd({ firstPostAt, onPost }: { firstPostAt: string | null; onPost: () => void }) {
  const since = firstPostAt
    ? new Date(firstPostAt).toLocaleDateString("en-US", { month: "short", year: "numeric" })
    : null;
  return (
    <div className="flex flex-col items-center gap-4 pb-4 pt-6">
      <div className="flex w-full max-w-md items-center gap-4 text-sm text-os-grey">
        <span className="h-px flex-1 bg-os-container" aria-hidden />
        <span className="shrink-0" suppressHydrationWarning>
          That's everything.{since ? ` First post: ${since}.` : ""}
        </span>
        <span className="h-px flex-1 bg-os-container" aria-hidden />
      </div>
      <GalleryPostButton onClick={onPost} />
    </div>
  );
}

function EmptyFeed({ mine, q, onPost }: { mine: boolean; q: string; onPost: () => void }) {
  if (q) {
    return <EmptyState className="py-16">No posts match "{q}".</EmptyState>;
  }
  return (
    <EmptyState
      className="py-16"
      actions={<GalleryPostButton onClick={onPost} label={mine ? "Post a photo" : "Post the first one"} />}
    >
      {mine
        ? "You haven't posted yet. Share a photo from the lab."
        : "Nothing posted yet. Share a photo from the lab. Members, staff, and alumni will see it."}
    </EmptyState>
  );
}

// New posts never push the feed around under the reader. They wait behind a
// pill; clicking it scrolls up and reloads.
function NewPostsPill({ newestAt, enabled }: { newestAt: string | null; enabled: boolean }) {
  const counter = useFetcher<{ count: number }>();
  const revalidator = useRevalidator();
  const anchor = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!enabled) return;
    const poll = () => {
      if (document.visibilityState !== "visible") return;
      counter.load(`/community/gallery/new-count?since=${encodeURIComponent(newestAt ?? new Date(0).toISOString())}`);
    };
    const timer = window.setInterval(poll, NEW_POSTS_POLL_MS);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, newestAt]);

  const [dismissedFor, setDismissedFor] = useState<string | null>(null);
  const count = counter.data?.count ?? 0;
  const show = enabled && count > 0 && dismissedFor !== newestAt;

  return (
    <div ref={anchor} className="pointer-events-none sticky top-2 z-20 -mb-4 flex h-0 justify-center">
      {show && (
        <button
          type="button"
          onClick={() => {
            setDismissedFor(newestAt);
            anchor.current?.scrollIntoView({ behavior: "smooth", block: "start" });
            revalidator.revalidate();
          }}
          className="os-btn-primary pointer-events-auto animate-gallery-pill shadow-[0_16px_40px_var(--color-os-shadow)]"
        >
          <ArrowUp className="h-4 w-4" aria-hidden />
          {count === 1 ? "1 new post" : `${count} new posts`}
        </button>
      )}
    </div>
  );
}
