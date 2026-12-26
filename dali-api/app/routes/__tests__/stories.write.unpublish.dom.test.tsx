// @vitest-environment jsdom
import { act } from "react";
import { createRoutesStub } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { getButton, renderDom, typeInto } from "~/test-utils/render";

const bar = vi.hoisted(() => ({ rename: (_: string) => {}, items: [] as { key: string; group: string; label: string; to?: string; destructive?: boolean; onSelect?: () => void }[] }));
vi.mock("~/blog/lib/blog-post.server", () => ({}));
vi.mock("~/lib/ai.server", () => ({ isAiEnabled: vi.fn() }));
vi.mock("~/lib/collab-token.server", () => ({ getCollabToken: vi.fn() }));
vi.mock("~/components/doc", async () => {
  const { useEffect } = await import("react");
  return {
    IMAGE_UPLOAD_ACCEPT: "",
    DocEditor: ({ onEditorReady, initialContent }: { onEditorReady?: (e: unknown) => void; initialContent?: unknown }) => {
      useEffect(() => onEditorReady?.({ document: ["the words so far"] }), []);
      return <div data-testid="doc">{JSON.stringify(initialContent ?? "live")}</div>;
    },
  };
});
vi.mock("~/components/blog/BlogAiMenu", () => ({ BlogAiMenu: () => null }));
vi.mock("~/components/alumni-game/CoinBadge", () => ({ CoinBadge: () => null }));
vi.mock("~/components/shell/page-bar-slot", () => ({
  PageBarPortal: ({ children }: { children: React.ReactNode }) => children,
  PageBarTitle: ({ onRename }: { onRename: (title: string) => void }) => {
    bar.rename = onRename;
    return null;
  },
  PageBarMenuItems: ({ items }: { items: (false | (typeof bar.items)[number])[] }) => {
    bar.items = items.filter((i) => !!i) as typeof bar.items;
    return null;
  },
}));

import BlogWritePage from "~/routes/stories.write.$postId";

const posts: unknown[] = [];
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));
const click = async (scope: ParentNode, label: string) => {
  await act(async () => getButton(scope, label).click());
  await settle();
};
const choose = async (key: string) => {
  await act(async () => bar.items.find((i) => i.key === key)!.onSelect!());
  await settle();
};
async function mount(post: Record<string, unknown>, data: Record<string, unknown> = {}, answer?: (form: Record<string, unknown>) => unknown) {
  const action = async ({ request }: { request: Request }) => {
    const form = Object.fromEntries(await request.formData());
    posts.push(form);
    await answer?.(form);
    return { ok: true };
  };
  const Stub = createRoutesStub([
    {
      path: "/stories/write/:id",
      Component: () => <ToastProvider><DialogProvider><BlogWritePage /></DialogProvider></ToastProvider>,
      loader: () => ({
        post: { id: "p1", title: "Launch", summary: "", derivedExcerpt: "", customCoverUrl: null, coverImageUrl: null, isPublic: false, pinned: false, canPin: false, audienceLocked: false, ...post },
        author: "Ada", canApprove: true, aiEnabled: false, collabToken: "t", currentUserId: "u1", userName: "Ada", ...data,
      }),
      action,
    },
  ]);
  const { container } = renderDom(<Stub initialEntries={["/stories/write/p1"]} />);
  await settle();
  return container;
}
const dialog = () => document.querySelector("[role=dialog]")!;
const labels = (page: HTMLElement) => [...page.querySelectorAll("button")].map((b) => b.textContent);

beforeEach(() => void (posts.length = 0));

it("asks before unpublishing, naming the website for a public story", async () => {
  const page = await mount({ status: "published", isPublic: true });
  expect(labels(page)).toEqual([]);
  await choose("unpublish");
  expect(dialog().textContent).toContain("comes off Stories and the DALI website");
  await click(dialog(), "Cancel");
  expect(posts).toEqual([]);
  await choose("unpublish");
  await click(dialog(), "Unpublish");
  expect(posts).toEqual([{ intent: "publish", published: "0" }]);
});

it("publishes a draft without asking", async () => {
  await click(await mount({ status: "draft" }), "Publish");
  expect(posts).toEqual([{ intent: "publish", published: "1" }]);
});

it("sends a member's draft for review, and lets them take it back while it waits", async () => {
  await click(await mount({ status: "draft" }, { canApprove: false }), "Submit for review");
  expect(posts).toEqual([{ intent: "publish", published: "1" }]);
  posts.length = 0;
  const waiting = await mount({ status: "review" }, { canApprove: false });
  expect(waiting.textContent).toContain("In review");
  await click(waiting, "Withdraw");
  expect(posts).toEqual([{ intent: "publish", published: "0" }]);
});

it("has the same menu rows as the story page, with Delete last and red", async () => {
  await mount({ status: "published" });
  expect(bar.items.map((i) => i.key)).toEqual(["view-live", "settings", "unpublish", "delete"]);
  expect(bar.items[0]!.to).toBe("/stories/p1");
  expect(bar.items.filter((i) => i.destructive).map((i) => i.key)).toEqual(["delete"]);
  await mount({ status: "draft" });
  expect(bar.items.map((i) => i.key)).toEqual(["settings", "delete"]);
});

it("previews what is written now, and keeps the editor open underneath", async () => {
  const page = await mount({ status: "draft" });
  await click(page, "Preview");
  const docs = [...page.querySelectorAll("[data-testid=doc]")];
  expect(docs.map((d) => d.textContent)).toEqual(['["the words so far"]', '"live"']);
  expect(docs[1]!.closest("[hidden]")).not.toBeNull();
  await click(page, "Keep editing");
  expect(page.querySelectorAll("[data-testid=doc]")).toHaveLength(1);
  expect(page.querySelector("[hidden]")).toBeNull();
});

it("saves the summary when the settings panel closes", async () => {
  await mount({ status: "draft" });
  await choose("settings");
  const field = dialog().querySelector("textarea")!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field, "Short and true");
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => dialog().querySelector<HTMLElement>("[aria-label=Close]")!.click());
  await settle();
  expect(posts).toEqual([{ intent: "summary", summary: "Short and true" }]);
});

it("brings the editor back when the story is published from Preview", async () => {
  const post = { status: "draft" };
  const page = await mount({ get status() { return post.status; } }, {}, () => (post.status = "published"));
  await click(page, "Preview");
  await click(page, "Publish");
  const live = [...page.querySelectorAll("[data-testid=doc]")].find((d) => d.textContent === '"live"')!;
  expect(live.closest("[hidden]")).toBeNull();
  post.status = "draft";
  await choose("unpublish");
  await click(dialog(), "Unpublish");
  expect(page.querySelector("[hidden]")).toBeNull();
});

describe("the title field", () => {
  const field = (page: HTMLElement) => page.querySelector<HTMLTextAreaElement>("textarea[aria-label=Title]")!;
  const edit = (page: HTMLElement, text: string) => {
    act(() => field(page).focus());
    typeInto(field(page), text);
  };

  it("leaves Publish ready while a title is saving", async () => {
    let finish = () => {};
    const page = await mount({ status: "draft" }, {}, (form) => form.intent === "title" && new Promise<void>((r) => (finish = r)));
    edit(page, "Launch day");
    act(() => field(page).blur());
    expect(getButton(page, "Publish").disabled).toBe(false);
    await click(page, "Publish");
    expect(posts).toEqual([{ intent: "title", title: "Launch day" }, { intent: "publish", published: "1" }]);
    finish();
    await settle();
  });

  it("keeps words typed while the last save lands, and takes a rename from the page bar", async () => {
    const post = { title: "Launch" };
    let finish = () => {};
    const page = await mount({ status: "draft", get title() { return post.title; } }, {}, async (form) => {
      await new Promise<void>((r) => (finish = r));
      post.title = String(form.title);
    });
    edit(page, "Launch day");
    act(() => field(page).blur());
    await settle();
    edit(page, "Launch day at last");
    finish();
    await settle();
    expect(field(page).value).toBe("Launch day at last");
    expect(document.activeElement).toBe(field(page));

    act(() => field(page).blur());
    await settle();
    finish();
    await settle();
    act(() => void bar.rename("Lift off"));
    await settle();
    finish();
    await settle();
    expect(field(page).value).toBe("Lift off");
  });

  it("stays put when Enter accepts a composed word", async () => {
    const page = await mount({ status: "draft" });
    edit(page, "Launch day");
    act(() => void field(page).dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, isComposing: true })));
    expect(document.activeElement).toBe(field(page));
  });
});
