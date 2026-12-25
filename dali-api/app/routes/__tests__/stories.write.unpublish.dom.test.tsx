// @vitest-environment jsdom
import { act } from "react";
import { createRoutesStub } from "react-router";
import { beforeEach, expect, it, vi } from "vitest";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { getButton, renderDom } from "~/test-utils/render";

vi.mock("~/blog/lib/blog-post.server", () => ({}));
vi.mock("~/lib/ai.server", () => ({ isAiEnabled: vi.fn() }));
vi.mock("~/lib/collab-token.server", () => ({ getCollabToken: vi.fn() }));
vi.mock("~/components/doc", () => ({ DocEditor: () => null, IMAGE_UPLOAD_ACCEPT: "" }));
vi.mock("~/components/blog/BlogAiMenu", () => ({ BlogAiMenu: () => null }));
vi.mock("~/components/alumni-game/CoinBadge", () => ({ CoinBadge: () => null }));

import BlogWritePage from "~/routes/stories.write.$postId";

const posts: unknown[] = [];
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));
const click = async (scope: ParentNode, label: string) => {
  await act(async () => getButton(scope, label).click());
  await settle();
};
async function mount(post: Record<string, unknown>) {
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: () => <ToastProvider><DialogProvider><BlogWritePage /></DialogProvider></ToastProvider>,
      loader: () => ({
        post: { id: "p1", title: "Launch", summary: "", derivedExcerpt: "", customCoverUrl: null, coverImageUrl: null, isPublic: false, pinned: false, ...post },
        canPin: false, canApprove: true, aiEnabled: false, collabToken: "t", currentUserId: "u1", userName: "Ada",
      }),
      action: async ({ request }) => {
        posts.push(Object.fromEntries(await request.formData()));
        return { ok: true };
      },
    },
  ]);
  const { container } = renderDom(<Stub />);
  await settle();
  return container;
}
const dialog = () => document.querySelector("[role=dialog]")!;

beforeEach(() => void (posts.length = 0));

it("asks before unpublishing, naming the website for a public story", async () => {
  const page = await mount({ status: "published", isPublic: true });
  await click(page, "Unpublish");
  expect(dialog().textContent).toContain("comes off Stories and the DALI website");
  await click(dialog(), "Cancel");
  expect(posts).toEqual([]);
  await click(page, "Unpublish");
  await click(dialog(), "Unpublish");
  expect(posts).toEqual([{ intent: "publish", published: "0" }]);
});

it("publishes a draft without asking", async () => {
  await click(await mount({ status: "draft" }), "Publish");
  expect(posts).toEqual([{ intent: "publish", published: "1" }]);
});
