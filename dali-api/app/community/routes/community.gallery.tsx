import { GALLERY_TAB_LABELS } from "~/community/components/GalleryNavRow";
import { LISTS, tabCrumb } from "~/lib/page-trails";
import { NoResults } from "~/components/ui/empty-state/NoResults";
import { PageTitle } from "~/components/PageTitle";
import { useCallback, useEffect, useRef, useState } from "react";
import { HuntSpot } from "~/components/activities/HuntSpot";
import { Z } from "~/components/ui/z";
import { cn } from "~/lib/cn";
import { Link, redirect, useFetcher, useLoaderData, useNavigate, useRevalidator } from "react-router";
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
  type AlbumCard,
  type YearAgo,
  loadAlbumHeader,
  loadAlbumsGrid,
  loadYearAgo,
} from "~/community/lib/gallery-albums.server";
import { GalleryMasonry } from "~/community/components/GalleryMasonry";
import { useGonePosts } from "~/community/components/useGonePosts";
import { AlbumCover } from "~/community/components/GalleryAlbumTile";
import { GalleryAlbumHeader } from "~/community/components/GalleryAlbumHeader";
import { GallerySlideshow } from "~/community/components/GallerySlideshow";
import { GalleryNavRow, GalleryPostButton } from "~/community/components/GalleryNavRow";
import { NewGalleryPostsDialog } from "~/community/components/NewGalleryPostsDialog";
import {
  GALLERY_FEED,
  albumDateLabel,
  galleryFeedHref,
  photoCount,
  type FeedView,
} from "~/community/lib/gallery";
import { EmptyAlbum, EmptyFeed } from "~/community/components/GalleryEmpty";
import { SearchCount } from "~/community/components/GallerySearchResults";
import { EmptyState } from "~/components/ui/empty-state/EmptyState";
import { Button } from "~/components/ui/Button";
import { isTextEmbedConfigured } from "~/lib/gallery-embed.server";

export const meta: Route.MetaFunction = () => [{ title: "Gallery · DALI OS" }];

export const handle = {
  breadcrumbTrail: (data: unknown, params: URLSearchParams) => {
    const { album } = data as { album?: { title: string } | null };
    if (album) return [LISTS.gallery, { label: GALLERY_TAB_LABELS.albums, to: galleryFeedHref({ view: "albums" }) }, { label: album.title }];
    return [LISTS.gallery, tabCrumb(params, "view", GALLERY_TAB_LABELS, "feed")];
  },
};

export async function loader({ request }: Route.LoaderArgs) {
  const viewer = await requireGalleryViewer(request);
  const url = new URL(request.url);
  const { badTerm, ...parsed } = await parseFeedQuery(url);
  if (badTerm) {
    throw redirect(galleryFeedHref({ by: parsed.by, q: parsed.q, album: parsed.album }));
  }
  const view: FeedView = url.searchParams.get("view") === "albums" ? "albums" : "feed";
  const firstPage = !parsed.cursor;

  if (view === "albums") {
    const grid = await loadAlbumsGrid(viewer, parsed.cursor);
    return {
      ...EMPTY_FEED,
      query: { ...parsed, term: parsed.term?.code ?? null },
      view,
      albums: grid.albums,
      albumsNextCursor: grid.nextCursor,
      userId: viewer.id,
      core: viewer.core,
    };
  }

  const album = parsed.album ? await loadAlbumHeader(viewer, parsed.album) : null;
  if (parsed.album && !album) throw redirect(GALLERY_FEED);
  const query = album ? { ...parsed, by: null, term: null } : parsed;
  const unfiltered = !query.by && !query.term && !query.q && !album;

  const [page, since, people, person, yearAgo] = await Promise.all([
    loadGalleryPage(viewer, query, { fold: unfiltered }),
    firstPage ? firstPostAt(viewer) : null,
    firstPage && query.q ? searchGalleryPeople(viewer, query.q) : [],
    query.by ? loadGalleryPerson(viewer, query.by) : null,
    firstPage && unfiltered ? loadYearAgo(viewer) : null,
  ]);
  return {
    ...page,
    query: { ...query, term: query.term?.code ?? null },
    firstPostAt: since,
    people,
    person,
    userId: viewer.id,
    core: viewer.core,
    view,
    album,
    yearAgo,
    contentSearch: isTextEmbedConfigured(),
    albums: null,
    albumsNextCursor: null,
  };
}

const EMPTY_FEED = {
  total: null as number | null,
  contentSearch: false,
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

type MoreState = { tiles: FeedTile[]; albums: AlbumCard[]; nextCursor: string | null };

const tileKey = (t: FeedTile) => (t.kind === "album" ? `album:${t.albumId}` : t.id);

export default function CommunityGallery() {
  const data = useLoaderData<typeof loader>();
  const { query, view, album } = data;
  const navigate = useNavigate();
  const [composing, setComposing] = useState(false);
  const [playing, setPlaying] = useState(false);

  const firstCursor = view === "albums" ? data.albumsNextCursor : data.nextCursor;
  const [more, setMore] = useState<MoreState>({ tiles: [], albums: [], nextCursor: firstCursor });
  const queryKey = `${view}|${query.album}|${query.by}|${query.term}|${query.q}`;
  useEffect(() => setMore({ tiles: [], albums: [], nextCursor: firstCursor }), [queryKey]);

  const pager = useFetcher<typeof loader>();
  useEffect(() => {
    if (pager.state !== "idle" || !pager.data) return;
    const page = pager.data;
    setMore((m) => ({
      tiles: [...m.tiles, ...page.tiles.filter((t) => !m.tiles.some((x) => tileKey(x) === tileKey(t)))],
      albums: [...m.albums, ...(page.albums ?? []).filter((a) => !m.albums.some((x) => x.id === a.id))],
      nextCursor: page.view === "albums" ? page.albumsNextCursor : page.nextCursor,
    }));
  }, [pager.state, pager.data]);

  const gone = useGonePosts(data.core);

  // A revalidation can pull a later page's first tiles up into page one.
  const firstKeys = new Set(data.tiles.map(tileKey));
  const tiles = [...data.tiles, ...more.tiles.filter((t) => !firstKeys.has(tileKey(t)))].filter(
    (t) => !gone.has(tileKey(t)),
  );
  const photos = tiles.filter((t): t is GalleryTileData => t.kind === "post");
  const albums = [...(data.albums ?? []), ...more.albums.filter((a) => !data.albums?.some((x) => x.id === a.id))];
  const loading = pager.state !== "idle";

  const clearSearch = () => navigate(galleryFeedHref({ by: query.by, term: query.term, album: query.album, view }));
  const pageHref = () => galleryFeedHref({ by: query.by, term: query.term, q: query.q, album: query.album, view });
  const loadMore = () => {
    if (pager.state !== "idle" || !more.nextCursor) return;
    const href = pageHref();
    pager.load(`${href}${href.includes("?") ? "&" : "?"}cursor=${encodeURIComponent(more.nextCursor)}`);
  };

  const sentinel = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !more.nextCursor) return;
    const observer = new IntersectionObserver(([entry]) => entry.isIntersecting && loadMore(), {
      rootMargin: "800px",
    });
    observer.observe(el);
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [more.nextCursor, pager.state, queryKey]);

  const filtered = query.by !== null || query.term !== null || query.q !== "" || album !== null;
  const { person } = data;
  const you = person !== null && person.id === data.userId;
  const closeSlideshow = useCallback(() => setPlaying(false), []);

  return (
    <div className="flex flex-col gap-4">
      {album ? (
        <GalleryAlbumHeader
          album={album}
          photos={photos.map((p) => ({ id: p.id, imageUrl: p.imageUrl, color: p.color, caption: p.caption }))}
          onSlideshow={() => setPlaying(true)}
        />
      ) : (
        <PageTitle hidden>Gallery</PageTitle>
      )}
      <NewPostsPill newestAt={data.tiles[0]?.feedAt ?? null} enabled={!filtered && view === "feed"} />
      <section className="flex flex-col gap-6">
        <div className="flex flex-col gap-4">
          <GalleryNavRow
            albums={view === "albums" || album !== null}
            postLabel={album ? "Add photos" : "Post"}
            person={person}
            term={query.term}
            userId={data.userId}
            results={{ q: query.q, people: data.people, posts: photos }}
            onPost={() => setComposing(true)}
          />
          {query.q && data.total !== null && tiles.length > 0 && <SearchCount total={data.total} />}
          <HuntSpot spot="gallery-react" className="self-start" />
        </div>

        {view === "albums" ? (
          <>
            {albums.length === 0 ? (
              <EmptyState title="No albums yet" className="py-16">
                Albums you add photos to show up here.
              </EmptyState>
            ) : (
              <AlbumsGrid albums={albums} />
            )}
            <HuntSpot spot="gallery-albums" className="self-end" />
          </>
        ) : (
          <>
            {data.yearAgo && <YearAgoStrip yearAgo={data.yearAgo} />}
            {tiles.length === 0 ? (
              query.q && person ? (
                <NoResults className="py-16" title="No posts match" onClear={clearSearch}>{`No posts by ${you ? "you" : person.name} match "${query.q}".`}</NoResults>
              ) : query.term && !query.q ? (
                <NoPhotosInTerm
                  term={query.term}
                  person={person}
                  you={you}
                  onShowEveryTerm={() => navigate(galleryFeedHref({ by: query.by }))}
                />
              ) : person && !query.q ? (
                you ? (
                  <EmptyFeed mine q="" contentSearch={false} onPost={() => setComposing(true)} />
                ) : (
                  <EmptyState art="photo" className="py-16" title={`${person.name} hasn't posted yet`} />
                )
              ) : album ? (
                <EmptyAlbum q={query.q} onPost={() => setComposing(true)} onClear={clearSearch} />
              ) : (
                <EmptyFeed mine={false} q={query.q} contentSearch={data.contentSearch} onPost={() => setComposing(true)} onClear={clearSearch} />
              )
            ) : (
              <GalleryMasonry posts={tiles} hideBylines={person !== null} hideAlbum={album !== null} />
            )}
          </>
        )}
        {(view === "albums" ? albums.length > 0 : tiles.length > 0) && (
          <>
            <div ref={sentinel} aria-hidden />
            {loading && (
              <div className="flex justify-center py-6 text-muted-foreground">
                <Loader2 className="size-icon-lg animate-spin" aria-label="Loading more" />
              </div>
            )}
            {!more.nextCursor && !filtered && view === "feed" && (
              <FeedEnd firstPostAt={data.firstPostAt} onPost={() => setComposing(true)} />
            )}
          </>
        )}
      </section>
      {composing && (
        <NewGalleryPostsDialog
          userId={data.userId}
          album={album ? { id: album.id, title: album.title } : null}
          onClose={() => setComposing(false)}
        />
      )}
      {playing && album && (
        <GallerySlideshow
          title={album.title}
          total={album.count}
          photos={photos.map((p) => ({
            id: p.id,
            displayUrl: p.displayUrl ?? p.imageUrl,
            caption: p.caption,
            author: p.author,
          }))}
          hasMore={more.nextCursor !== null}
          loadingMore={loading}
          onNeedMore={loadMore}
          onClose={closeSlideshow}
        />
      )}
    </div>
  );
}

function AlbumsGrid({ albums }: { albums: AlbumCard[] }) {
  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
      {albums.map((a, i) => (
        <AlbumCover
          key={a.id}
          albumId={a.id}
          title={a.title}
          count={a.count}
          imageUrl={a.imageUrl}
          width={a.width}
          height={a.height}
          color={a.color}
          subtitle={`${photoCount(a.count)} · ${albumDateLabel(a.date)}`}
          firstRow={i < 4}
        />
      ))}
    </div>
  );
}

function YearAgoStrip({ yearAgo }: { yearAgo: YearAgo }) {
  const href = galleryFeedHref({ album: yearAgo.albumId });
  return (
    <section aria-label={`This week in ${yearAgo.year}`} className="flex flex-col gap-3 border-b border-border pb-6">
      <h2 className="flex flex-wrap items-baseline gap-x-3">
        <span className="text-base font-semibold text-foreground">This week in {yearAgo.year}</span>
        <span className="text-sm text-muted-foreground">
          {yearAgo.title} · {photoCount(yearAgo.count)}
        </span>
      </h2>
      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        {yearAgo.photos.map((p) => (
          <Link
            key={p.id}
            to={href}
            aria-label={`Open ${yearAgo.title}`}
            className="block h-24 shrink-0 overflow-hidden rounded-os-item focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            style={{ aspectRatio: `${p.width} / ${p.height}`, backgroundColor: p.color }}
          >
            {p.imageUrl && <img src={p.imageUrl} alt="" loading="lazy" className="h-full w-full object-cover" />}
          </Link>
        ))}
        <Link
          to={href}
          className="flex h-24 w-24 shrink-0 items-center justify-center rounded-os-item bg-muted px-2 text-center text-sm font-semibold text-os-accent-ink hover:bg-os-container-hi/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Open album
        </Link>
      </div>
    </section>
  );
}

function NoPhotosInTerm({
  term,
  person,
  you,
  onShowEveryTerm,
}: {
  term: string;
  person: { name: string; postCount: number } | null;
  you: boolean;
  onShowEveryTerm: () => void;
}) {
  const firstName = person?.name.split(" ")[0] ?? "";
  const elsewhere =
    person && person.postCount > 0
      ? `${you ? "You" : firstName} posted ${photoCount(person.postCount)} in other terms.`
      : null;
  return (
    <EmptyState
      art="photo"
      className="py-16"
      title={person ? `${you ? "You have" : `${person.name} has`} no photos from ${term}` : `No photos from ${term}`}
      actions={
        <Button variant="secondary" onClick={onShowEveryTerm}>
          Show every term
        </Button>
      }
    >
      {elsewhere}
    </EmptyState>
  );
}

function FeedEnd({ firstPostAt, onPost }: { firstPostAt: string | null; onPost: () => void }) {
  const since = firstPostAt
    ? new Date(firstPostAt).toLocaleDateString("en-US", { month: "short", year: "numeric" })
    : null;
  return (
    <div className="flex flex-col items-center gap-4 pb-4 pt-6">
      <div className="flex w-full max-w-md items-center gap-4 text-sm text-muted-foreground">
        <span className="h-px flex-1 bg-muted" aria-hidden />
        <span className="shrink-0" suppressHydrationWarning>
          That's everything.{since ? ` First post: ${since}.` : ""}
        </span>
        <span className="h-px flex-1 bg-muted" aria-hidden />
      </div>
      <GalleryPostButton onClick={onPost} />
    </div>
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
    <div ref={anchor} className={cn("pointer-events-none sticky top-2 -mb-4 flex h-0 justify-center", Z.sticky)}>
      {show && (
        <Button
          variant="primary"
          onClick={() => {
            setDismissedFor(newestAt);
            anchor.current?.scrollIntoView({ behavior: "smooth", block: "start" });
            revalidator.revalidate();
          }}
          className="pointer-events-auto animate-gallery-pill shadow-[0_16px_40px_var(--color-os-shadow)]"
        >
          <ArrowUp className="size-icon" aria-hidden />
          {count === 1 ? "1 new post" : `${count} new posts`}
        </Button>
      )}
    </div>
  );
}
