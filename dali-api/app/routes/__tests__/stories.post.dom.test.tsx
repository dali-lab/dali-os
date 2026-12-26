// @vitest-environment jsdom
import { act } from "react";
import { createRoutesStub } from "react-router";
import { expect, it, vi } from "vitest";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { renderDom } from "~/test-utils/render";

const bar = vi.hoisted(() => ({ keys: [] as string[] }));
vi.mock("~/lib/db.server", () => ({ prisma: {} }));
vi.mock("~/blog/lib/blog-post.server", () => ({}));
vi.mock("~/blog/lib/blog-engagement.server", () => ({}));
vi.mock("~/components/doc", () => ({ IMAGE_UPLOAD_ACCEPT: "", DocEditor: () => null }));
vi.mock("~/components/shell/page-bar-slot", () => ({
  PageBarPortal: ({ children }: { children: React.ReactNode }) => children,
  PageBarTitle: () => null,
  PageBarMenuItems: ({ items }: { items: (false | { key: string })[] }) => {
    bar.keys = items.flatMap((i) => (i ? [i.key] : []));
    return null;
  },
}));

import BlogPostPage from "~/routes/stories.$postId";

const settings = {
  id: "p1", title: "Crit night", summary: "", derivedExcerpt: "", customCoverUrl: null, coverImageUrl: null,
  isPublic: false, pinned: false, canPin: false, audienceLocked: false, status: "published",
};
async function mount(data: Record<string, unknown>, status = "published") {
  bar.keys = [];
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: () => <ToastProvider><DialogProvider><BlogPostPage /></DialogProvider></ToastProvider>,
      loader: () => ({
        post: { id: "p1", title: "Crit night", summary: "Show the thing.", contentJson: [], status, date: "Dec 24", author: "Marcus Bell" },
        engagement: { reactions: [], comments: [] },
        settings: null,
        canApprove: false,
        ...data,
      }),
    },
  ]);
  const { container } = renderDom(<Stub />);
  await act(async () => void (await new Promise((r) => setTimeout(r, 20))));
  return container;
}

it("gives a reader the story, reactions and the comment box, and nothing to change it with", async () => {
  const page = await mount({});
  expect(page.querySelector("h1")!.textContent).toBe("Crit night");
  expect(page.textContent).toContain("Marcus Bell, Dec 24");
  expect(page.querySelector("a[href='/stories/write/p1']")).toBeNull();
  expect(bar.keys).toEqual([]);
  expect(page.querySelector("textarea[aria-label='Write a comment']")).not.toBeNull();
  expect([...page.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Add reaction", "Comment"]);
});

it("gives the author and Core Edit in the bar and the rest in the menu", async () => {
  const page = await mount({ settings });
  expect(page.querySelector("a[href='/stories/write/p1']")!.textContent).toBe("Edit");
  expect(bar.keys).toEqual(["settings", "unpublish", "delete"]);
});

it("offers Approve to an admin only while the story waits", async () => {
  expect((await mount({ settings, canApprove: true, engagement: null }, "review")).textContent).toContain("Approve");
  expect((await mount({ settings, canApprove: true })).textContent).not.toContain("Approve");
});
