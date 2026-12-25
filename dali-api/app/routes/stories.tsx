import { PageTitle } from "~/components/PageTitle";
import { Button } from "~/components/ui/Button";
import { useState } from "react";
import { Outlet, redirect, useFetcher, useRouteLoaderData } from "react-router";
import { Check, PenLine, Pencil } from "lucide-react";
import type { Route } from "./+types/stories";
import type { loader as frontPageLoader } from "./stories._index";
import { prisma } from "~/lib/db.server";
import { requireStoriesViewer } from "~/lib/stories.server";
import { UNTOUCHED_DRAFT, createBlogPost, deleteBlogPosts } from "~/blog/lib/blog-post.server";

export const meta: Route.MetaFunction = () => [{ title: "Stories · DALI OS" }];

// Edge to edge: Stories is a paper sheet, not cards on a tinted wash.
export const handle = { bleedPane: true };

export async function loader({ request }: Route.LoaderArgs) {
  await requireStoriesViewer(request);
  return null;
}

export async function action({ request }: Route.ActionArgs) {
  const { user } = await requireStoriesViewer(request);
  const form = await request.formData();
  const intent = form.get("intent");

  if (intent === "createPost") {
    // An untouched draft is never kept: Write reopens one if it exists and
    // clears any others, instead of leaving an empty row behind per click.
    const [reuse, ...stale] = await prisma.blogPost.findMany({
      where: { authorId: user.sub, ...UNTOUCHED_DRAFT },
      orderBy: { createdAt: "desc" },
      select: { id: true },
    });
    if (stale.length > 0) {
      await deleteBlogPosts(
        stale.map((p) => p.id),
        user.sub,
        { request },
      );
    }
    const post =
      reuse ??
      (await createBlogPost({ title: UNTOUCHED_DRAFT.title, authorId: user.sub, request }));
    return redirect(`/stories/write/${post.id}`);
  }

  throw new Response("Bad request", { status: 400 });
}

export type StoriesOutletContext = { editing: boolean };

export default function StoriesLayout() {
  const fetcher = useFetcher();
  // Core arranges the front page from here, beside Write, once something is published.
  const front = useRouteLoaderData<typeof frontPageLoader>("routes/stories._index");
  const canCurate = !!front?.canCurate && front.published.length > 0;
  const [editingFront, setEditing] = useState(false);
  const editing = editingFront && canCurate;

  return (
    <div className="min-h-dvh bg-card px-6 pb-16 sm:px-10">
      <PageTitle hidden>Stories</PageTitle>
      <div className="flex flex-wrap items-center gap-2 border-b border-border py-4">
        <p className="mr-auto text-xs font-semibold text-muted-foreground">
          {new Date().toLocaleDateString("en-US", {
            weekday: "long",
            month: "long",
            day: "numeric",
            year: "numeric",
            timeZone: "America/New_York",
          })}
        </p>
          {canCurate && (
            <Button
              variant="secondary"
              onClick={() => setEditing((on) => !on)}
              aria-pressed={editing}
            >
              {editing ? <Check className="size-icon" /> : <Pencil className="size-icon" />}
              {editing ? "Done" : "Edit"}
            </Button>
          )}
          <Button
            variant="primary"
            onClick={() =>
              fetcher.submit({ intent: "createPost" }, { method: "post", action: "/stories" })
            }
            disabled={fetcher.state !== "idle"}
          >
            <PenLine className="size-icon" />
            Write
          </Button>
      </div>
      <Outlet context={{ editing } satisfies StoriesOutletContext} />
    </div>
  );
}
