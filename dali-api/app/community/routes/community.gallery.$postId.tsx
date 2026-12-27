import { formatDateShort } from "~/lib/display";
import { LISTS } from "~/lib/page-trails";
import { PageTitle } from "~/components/PageTitle";
import { useState } from "react";
import { HuntSpot } from "~/components/activities/HuntSpot";
import {
  Link,
  useFetcher,
  useLoaderData,
  type ShouldRevalidateFunctionArgs,
} from "react-router";
import { EyeOff, Layers } from "lucide-react";
import type { Route } from "./+types/community.gallery.$postId";
import {
  galleryAction,
  loadGalleryPost,
  loadSimilarPosts,
  requireGalleryViewer,
  type GalleryPostDetail,
} from "~/community/lib/gallery.server";
import {
  GALLERY_COMMENT_MAX,
  GALLERY_EMOJI,
  GALLERY_REPORTS_TO_HIDE,
  galleryByline,
  galleryFeedHref,
} from "~/community/lib/gallery";
import { relativeTime } from "~/lib/relative-time";
import { cn } from "~/lib/cn";
import { Avatar } from "~/components/ui/Avatar";
import { PostComments } from "~/components/PostComments";
import { ReactionBar, useReactionToggle } from "~/components/ReactionBar";
import { GalleryMasonry } from "~/community/components/GalleryMasonry";
import { GallerySimilarStrip } from "~/community/components/GallerySimilarStrip";
import { GalleryNavRow } from "~/community/components/GalleryNavRow";
import { GalleryPostMenu } from "~/community/components/GalleryPostMenu";
import { GalleryImageMenu } from "~/community/components/GalleryImageMenu";
import { NewGalleryPostsDialog } from "~/community/components/NewGalleryPostsDialog";
import { useOsChrome } from "~/components/os-chrome";
import { useUserTimeZone } from "~/hooks/useUserTimeZone";

export const meta: Route.MetaFunction = ({ data }) => [
  { title: `${data?.post.caption ?? "Photo"} · Gallery · DALI OS` },
];

export const handle = {
  breadcrumbTrail: (data: unknown) => [
    LISTS.gallery,
    { label: (data as { post?: { author: { name: string } } } | undefined)?.post?.author.name ?? "Post" },
  ],
};

export async function loader({ request, params }: Route.LoaderArgs) {
  const viewer = await requireGalleryViewer(request);
  const post = await loadGalleryPost(viewer, params.postId);
  if (!post) throw new Response("Not found", { status: 404 });
  const similar = await loadSimilarPosts(viewer, params.postId);
  return {
    post,
    strip: similar?.strip ?? null,
    similar: similar?.similar ?? [],
    matched: similar?.matched ?? false,
    userId: viewer.id,
  };
}

export async function action({ request }: Route.ActionArgs) {
  return galleryAction(request, await requireGalleryViewer(request));
}

// After deleting or reporting the post this page shows, reloading it would 404 on the way out.
export function shouldRevalidate({
  formData,
  formAction,
  currentUrl,
  defaultShouldRevalidate,
}: ShouldRevalidateFunctionArgs) {
  const intent = formData?.get("intent");
  if ((intent === "delete" || intent === "report") && formAction === currentUrl.pathname) return false;
  return defaultShouldRevalidate;
}

export default function GalleryPostPage() {
  const { post, strip, similar, matched, userId } = useLoaderData<typeof loader>();
  const [composing, setComposing] = useState(false);
  const chrome = useOsChrome();

  return (
    <div className="flex flex-col gap-4">
      <PageTitle hidden>Gallery post</PageTitle>
      <section className="flex flex-col gap-6">
        <GalleryNavRow userId={userId} onPost={() => setComposing(true)} />

        <PostCloseup key={post.id} post={post} />

        {strip && <GallerySimilarStrip strip={strip} />}

        {similar.length > 0 && (
          <div id="similar" className={`${chrome.sectionShell} scroll-mt-4`}>
            <h2 className={chrome.sectionTitle}>{matched ? "More like this" : "More to explore"}</h2>
            <GalleryMasonry posts={similar} />
          </div>
        )}
      </section>
      {composing && <NewGalleryPostsDialog userId={userId} onClose={() => setComposing(false)} />}
    </div>
  );
}

function PostCloseup({ post }: { post: GalleryPostDetail }) {
  const { reactions, react } = useReactionToggle(post.id, post.reactions);
  const restore = useFetcher();
  const timeZone = useUserTimeZone();
  const portrait = post.height > post.width;

  return (
    <article className="mx-auto grid w-full max-w-[1040px] overflow-hidden rounded-os-card bg-card md:grid-cols-[minmax(0,1.25fr)_minmax(320px,1fr)] border border-border">
      <div
        className="flex items-center justify-center"
        style={{ backgroundColor: post.color }}
      >
        {/* The tile's thumbnail is already cached from the feed, so it shows at
            once underneath while the full image loads over it. */}
        <GalleryImageMenu postId={post.id}>
          <img
            src={post.fullImageUrl}
            alt={post.caption ?? `Photo by ${post.author.name}`}
            className={cn("w-full object-contain", portrait ? "max-h-[78vh]" : "max-h-[70vh]")}
            style={{
              aspectRatio: `${post.width} / ${post.height}`,
              background: `url("${post.imageUrl}") center / contain no-repeat`,
            }}
          />
        </GalleryImageMenu>
      </div>

      <div className="flex min-h-0 flex-col gap-4 p-5 md:max-h-[78vh]">
        <header className="flex items-center gap-3">
          <Avatar size="md" name={post.author.name} photoUrl={post.author.photoUrl} />
          <div className="min-w-0 flex-1">
            <Link
              to={galleryFeedHref({ by: post.author.id })}
              className="block truncate text-sm font-semibold text-foreground hover:underline"
            >
              {galleryByline(post.author.name, post.author.classYear)}
            </Link>
            <p className="text-xs text-muted-foreground" suppressHydrationWarning>
              {post.takenAt
                ? `Taken ${formatDateShort(post.takenAt, timeZone)} · Posted ${relativeTime(post.createdAt)}`
                : relativeTime(post.createdAt)}
            </p>
          </div>
          <GalleryPostMenu post={post} leaveOnDelete />
        </header>

        {post.hidden && (
          <div className="flex items-start gap-2.5 rounded-os-item bg-muted px-3 py-2.5 text-sm text-foreground">
            <EyeOff className="mt-0.5 size-icon shrink-0 text-muted-foreground" aria-hidden />
            <p className="min-w-0 flex-1">
              {post.reportCount >= GALLERY_REPORTS_TO_HIDE
                ? `Hidden after ${post.reportCount} reports.`
                : "Hidden by Core."}{" "}
              Only Core and the poster can see it.
            </p>
            {post.canModerate && (
              <button
                type="button"
                onClick={() =>
                  restore.submit({ intent: "restore", postId: post.id }, { method: "post" })
                }
                className="shrink-0 font-semibold text-os-accent-ink hover:underline"
              >
                Restore
              </button>
            )}
          </div>
        )}

        {post.caption && (
          <p className="whitespace-pre-wrap break-words text-base text-foreground">{post.caption}</p>
        )}

        {post.albumId && post.albumTitle && (
          <Link
            to={galleryFeedHref({ album: post.albumId })}
            className="inline-flex items-center gap-1.5 self-start text-sm text-os-accent-ink hover:underline"
          >
            <Layers className="size-icon" aria-hidden />
            {post.albumTitle}
          </Link>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <ReactionBar reactions={reactions} palette={GALLERY_EMOJI} onReact={react} />
          <HuntSpot spot="gallery-react" />
        </div>

        <PostComments
          postId={post.id}
          comments={post.comments}
          maxLength={GALLERY_COMMENT_MAX}
          avatarSize="compact"
          fill
          renderAuthor={(c) => (
            <Link
              to={galleryFeedHref({ by: c.author.id })}
              className="font-semibold text-foreground hover:underline"
            >
              {galleryByline(c.author.name, c.author.classYear)}
            </Link>
          )}
        />
      </div>
    </article>
  );
}
