import { APPLICATION_TZ } from "~/lib/timezone";
import { Link, useLoaderData } from "react-router";
import { Pencil } from "lucide-react";
import type { Route } from "./+types/stories.$postId";
import { formatDateShort, fullName } from "~/lib/display";
import { LISTS } from "~/lib/page-trails";
import { blogStatus, loadBlogPost, storySettings } from "~/blog/lib/blog-post.server";
import { StoryArticle } from "~/components/blog/StoryArticle";
import { StoryMenu, useStorySubmit } from "~/components/blog/StoryMenu";
import { EditorBar } from "~/components/shell/EditorBar";
import { PageBarTitle } from "~/components/shell/page-bar-slot";
import { buttonClasses } from "~/components/ui/Button";
import { PostComments } from "~/components/PostComments";
import { ReactionBar, useReactionToggle } from "~/components/ReactionBar";
import { BLOG_COMMENT_MAX, BLOG_EMOJI } from "~/blog/lib/blog-engagement";
import {
  blogEngagementAction,
  loadBlogEngagement,
  type BlogEngagement,
} from "~/blog/lib/blog-engagement.server";
import { requireStoriesViewer } from "~/lib/stories.server";

function reader(viewer: Awaited<ReturnType<typeof requireStoriesViewer>>) {
  return { id: viewer.user.sub, core: viewer.core, name: viewer.userName };
}

export const handle = {
  breadcrumbTrail: (data: unknown) => [
    LISTS.stories,
    { label: (data as { post?: { title?: string } }).post?.title || "Untitled" },
  ],
};

// The reading page. Editing happens on /stories/write/:postId.
export async function loader({ request, params }: Route.LoaderArgs) {
  const found = await loadBlogPost(request, params.postId!);
  const { viewer, post, canEdit, canApprove } = found;
  return {
    engagement: post.publishedAt ? await loadBlogEngagement(reader(viewer), post.id) : null,
    post: {
      id: post.id,
      title: post.title,
      summary: post.summary,
      contentJson: post.contentJson,
      status: blogStatus(post),
      date: post.publishedAt ? formatDateShort(post.publishedAt, APPLICATION_TZ) : null,
      author: fullName(post.author),
    },
    settings: canEdit ? storySettings(found, viewer) : null,
    canApprove,
  };
}

export const meta: Route.MetaFunction = ({ loaderData }) => [{ title: `${loaderData?.post.title || "Story"} · DALI OS` }];

export async function action({ request, params }: Route.ActionArgs) {
  return blogEngagementAction(request, reader(await requireStoriesViewer(request)), params.postId!);
}

export default function BlogPostPage() {
  const { post, settings, canApprove, engagement } = useLoaderData<typeof loader>();
  const { submit, pending } = useStorySubmit(post.id);

  return (
    <>
      <PageBarTitle title={post.title} />
      {settings && (
        <EditorBar
          status={post.status === "review" ? "In review" : post.status === "draft" ? "Draft" : undefined}
          publish={
            canApprove &&
            post.status === "review" && { label: "Approve", pending, onClick: () => submit({ intent: "publish", published: "1" }) }
          }
        >
          <Link to={`/stories/write/${post.id}`} className={buttonClasses("secondary")}>
            <Pencil className="size-icon" aria-hidden />
            Edit
          </Link>
        </EditorBar>
      )}
      {settings && <StoryMenu post={settings} />}
      <StoryArticle
        key={post.id}
        title={post.title}
        summary={post.summary}
        byline={[post.author, post.date].filter(Boolean).join(", ")}
        content={post.contentJson}
      >
        {engagement && <StoryResponses postId={post.id} {...engagement} />}
      </StoryArticle>
    </>
  );
}

function StoryResponses({ postId, reactions: loaded, comments }: { postId: string } & BlogEngagement) {
  const { reactions, react } = useReactionToggle(postId, loaded);
  return (
    <section aria-label="Responses" className="mt-6 flex flex-col gap-4">
      <ReactionBar reactions={reactions} palette={BLOG_EMOJI} onReact={react} labelled />
      <PostComments postId={postId} comments={comments} maxLength={BLOG_COMMENT_MAX} page />
    </section>
  );
}
