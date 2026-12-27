import { LISTS } from "~/lib/page-trails";
import { fullName } from "~/lib/display";
import { PageTitle } from "~/components/PageTitle";
import { Button } from "~/components/ui/Button";
import { useEffect, useRef, useState } from "react";
import { redirect, useLoaderData } from "react-router";
import type { Route } from "./+types/stories.write.$postId";
import { DocEditor, type DocEditorInstance, type DocSyncState } from "~/components/doc";
import type { DocBlock } from "~/components/doc/schema/build";
import { blogPostRoomName } from "~/collab/roomName";
import { isAiEnabled } from "~/lib/ai.server";
import {
  canChangeBlogAudience,
  deleteBlogPosts,
  loadBlogPost,
  pinBlogPostToTop,
  publishBlogPost,
  storySettings,
  unpinBlogPost,
  unpublishBlogPost,
  updateBlogPostDetails,
} from "~/blog/lib/blog-post.server";
import { getCollabToken } from "~/lib/collab-token.server";
import { useOsChrome } from "~/components/os-chrome";
import { BlogAiMenu } from "~/components/blog/BlogAiMenu";
import { StoryArticle } from "~/components/blog/StoryArticle";
import { StoryMenu, useStorySubmit } from "~/components/blog/StoryMenu";
import { EditorBar } from "~/components/shell/EditorBar";
import { PageBarTitle } from "~/components/shell/page-bar-slot";
import { TextArea } from "~/components/ui/TextArea";
import { isComposing } from "~/components/ui/composing";
import { CoinBadge } from "~/components/alumni-game/CoinBadge";

export const handle = {
  breadcrumbTrail: (data: unknown) => [
    LISTS.stories,
    { label: (data as { post?: { title?: string } }).post?.title || "Untitled" },
  ],
};

export const meta: Route.MetaFunction = () => [{ title: "Write · DALI OS" }];

export async function loader({ request, params }: Route.LoaderArgs) {
  const found = await loadBlogPost(request, params.postId!);
  const { viewer, post, canEdit, canApprove } = found;
  if (!canEdit) throw new Response("Not found", { status: 404 });
  return {
    post: storySettings(found, viewer),
    author: fullName(post.author),
    canApprove,
    aiEnabled: isAiEnabled(),
    collabToken: await getCollabToken(request),
    currentUserId: viewer.user.sub,
    userName: viewer.userName,
  };
}

export async function action({ request, params }: Route.ActionArgs) {
  const { viewer, post, canEdit, canApprove } = await loadBlogPost(request, params.postId!);
  if (!canEdit) throw new Response("Forbidden", { status: 403 });
  const form = await request.formData();

  switch (form.get("intent")) {
    case "title": {
      const title = String(form.get("title") ?? "").trim();
      if (!title) return Response.json({ error: "Title is required" }, { status: 400 });
      await updateBlogPostDetails(post.id, { title }, viewer.user.sub, { request });
      return { ok: true };
    }
    case "summary":
      await updateBlogPostDetails(
        post.id,
        { summary: String(form.get("summary") ?? "").trim() || null },
        viewer.user.sub,
        { request },
      );
      return { ok: true };
    case "cover": {
      const url = String(form.get("url") ?? "");
      // Only the app's own upload redirect, never an arbitrary URL.
      if (url && !url.startsWith("/api/upload/raw?key=uploads%2F")) {
        return Response.json({ error: "Invalid image" }, { status: 400 });
      }
      await updateBlogPostDetails(post.id, { customCoverUrl: url || null }, viewer.user.sub, { request });
      return { ok: true };
    }
    case "visibility":
      if (!canChangeBlogAudience(post, canApprove)) {
        return Response.json({ error: "Move it back to a draft first." }, { status: 400 });
      }
      await updateBlogPostDetails(
        post.id,
        { visibility: form.get("public") === "1" ? "Public" : "Internal" },
        viewer.user.sub,
        { request },
      );
      return { ok: true };
    case "publish": {
      if (form.get("published") !== "1") {
        await unpublishBlogPost(post.id, viewer.user.sub, { request });
        return { ok: true };
      }
      const status = await publishBlogPost(post, { id: viewer.user.sub, canApprove }, { request });
      return { ok: true, submitted: status === "review" };
    }
    case "pin":
      if (!viewer.core) throw new Response("Forbidden", { status: 403 });
      if (form.get("pinned") === "1") await pinBlogPostToTop(post.id, viewer.user.sub, { request });
      else await unpinBlogPost(post.id, viewer.user.sub, { request });
      return { ok: true };
    case "delete":
      await deleteBlogPosts([post.id], viewer.user.sub, { request });
      return redirect("/stories");
    default:
      throw new Response("Bad request", { status: 400 });
  }
}

// A long title wraps and the field grows with it, as the headline does on the
// read page, instead of running off the end of one line.
function TitleField({ title, onSave }: { title: string; onSave: (title: string) => void }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const fit = () => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  };
  useEffect(() => {
    fit();
    // The heading face can land after first paint and re-wrap the line.
    void document.fonts?.ready.then(fit);
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);

  const shown = title === "Untitled" ? "" : title;
  useEffect(() => {
    const el = ref.current;
    if (!el || el === document.activeElement || el.value === shown) return;
    el.value = shown;
    fit();
  }, [shown]);

  return (
    <TextArea
      ref={ref}
      variant="bare"
      rows={1}
      aria-label="Title"
      defaultValue={shown}
      placeholder="Title"
      onInput={fit}
      onKeyDown={(e) => {
        if (isComposing(e)) return;
        if (e.key === "Enter") {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
      onBlur={(e) => {
        const next = e.target.value.replace(/\s+/g, " ").trim();
        if (next && next !== title) onSave(next);
      }}
      // Same inline gutter as the editor below (its block-handle column),
      // so the title sits flush with the body text.
      className="overflow-hidden px-3 sm:px-[54px] text-3xl font-semibold leading-tight text-foreground"
    />
  );
}

export default function BlogWritePage() {
  const { post } = useLoaderData<typeof loader>();
  return <StoryEditor key={post.id} />;
}

function StoryEditor() {
  const { post, author, canApprove, aiEnabled, collabToken, currentUserId, userName } = useLoaderData<typeof loader>();
  const chrome = useOsChrome();
  const { submit, pending } = useStorySubmit(post.id);
  const { submit: submitTitle } = useStorySubmit(post.id);
  const saveTitle = (title: string) => submitTitle({ intent: "title", title });
  const [sync, setSync] = useState<DocSyncState>("saved");
  const [editor, setEditor] = useState<DocEditorInstance | null>(null);
  const [preview, setPreview] = useState<DocBlock[] | null>(null);
  const published = post.status === "published";
  if (published && preview) setPreview(null);

  if (!collabToken) {
    return <p className="text-sm text-muted-foreground">Sign in again to write.</p>;
  }

  const waiting = post.status === "review";
  const publishLabel =
    published ? null : canApprove ? (waiting ? "Approve" : "Publish") : waiting ? null : "Submit for review";

  return (
    <>
      <PageBarTitle title={post.title} onRename={saveTitle} />
      <EditorBar
        status={published ? "Live" : waiting ? "In review" : "Draft"}
        save={sync}
        preview={
          !published &&
          editor && { on: preview !== null, onClick: () => setPreview(preview ? null : editor.document) }
        }
        publish={publishLabel && { label: publishLabel, pending, onClick: () => submit({ intent: "publish", published: "1" }) }}
      >
        {aiEnabled && !preview && <BlogAiMenu editor={editor} />}
        {publishLabel && <CoinBadge reason="story" />}
        {waiting && !canApprove && (
          <Button variant="secondary" pending={pending} onClick={() => submit({ intent: "publish", published: "0" })}>
            Withdraw
          </Button>
        )}
      </EditorBar>
      <StoryMenu post={post} viewLive />
      {preview && <StoryArticle title={post.title} summary={post.summary} byline={author} content={preview} />}
      <div hidden={preview !== null} className={`${chrome.panel} px-2 py-6 sm:py-12`}>
        <PageTitle hidden>{post.title}</PageTitle>
        <div className="mx-auto max-w-[828px]">
          <TitleField title={post.title} onSave={saveTitle} />
          <DocEditor
            features="resource"
            aiEnabled
            collab={{
              documentName: blogPostRoomName(post.id),
              token: collabToken,
              userName,
              userId: currentUserId,
            }}
            onSyncStateChange={setSync}
            onEditorReady={setEditor}
            placeholder="Tell your story, or press '/' for blocks"
            className="mt-2 min-h-[65vh]"
          />
        </div>
      </div>
    </>
  );
}
