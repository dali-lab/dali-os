// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { DialogProvider } from "~/components/ui/dialog";
import { click, getButton, renderDom, typeInto } from "~/test-utils/render";
import { CommentsRail } from "../CommentsRail";

afterEach(() => vi.unstubAllGlobals());

const mount = async (canComment: boolean, fetched: () => Promise<Response>) => {
  vi.stubGlobal("fetch", vi.fn(fetched));
  const { container } = renderDom(
    <DialogProvider>
      <CommentsRail targetType="file" targetId="f1" currentUserId="u1" canComment={canComment} />
    </DialogProvider>,
  );
  await act(async () => {});
  return container;
};
const none = () => Promise.resolve(new Response(JSON.stringify({ comments: [] })));

describe("CommentsRail with no comments", () => {
  it("says so to someone who can only view, once loaded", async () => {
    expect((await mount(false, none)).textContent).toContain("No comments yet.");
    expect((await mount(false, () => new Promise(() => {}))).textContent).not.toContain("No comments yet.");
  });

  it("leaves it to the comment box for someone who can write", async () => {
    expect((await mount(true, none)).textContent).not.toContain("No comments yet.");
  });
});

describe("CommentsRail while a comment posts", () => {
  const box = (label: string) => document.querySelector<HTMLTextAreaElement>(`textarea[placeholder="${label}"]`);
  const enter = (el: Element, init: KeyboardEventInit = {}) =>
    act(async () => void el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, ...init })));
  const root = { id: "c1", parentId: null, author: "Grace", authorId: "g", body: "First", bodyJson: null, anchor: null, createdAt: "2026-11-05T10:00:00.000Z" };
  const setup = async () => {
    let finish!: () => void;
    const posted = new Promise<Response>((resolve) => (finish = () => resolve(new Response("{}"))));
    const container = await mount(true, () => Promise.resolve(new Response(JSON.stringify({ comments: [root] }))));
    const list = fetch;
    const posts = vi.fn();
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) => (init?.method === "POST" ? (posts(), posted) : list(url, init)));
    return { container, posts, finish: () => act(async () => finish()) };
  };

  it("keeps what is typed after sending, and clears what was sent", async () => {
    const { finish } = await setup();
    typeInto(box("Add a comment…")!, "First thought");
    await enter(box("Add a comment…")!);
    typeInto(box("Add a comment…")!, "Second thought");
    await finish();
    expect(box("Add a comment…")!.value).toBe("Second thought");
    await enter(box("Add a comment…")!);
    await act(async () => {});
    expect(box("Add a comment…")!.value).toBe("");
  });

  it("keeps a reply open when its text changed after sending", async () => {
    const { container, finish } = await setup();
    click(getButton(container, "Reply"));
    typeInto(box("Reply…")!, "One");
    await enter(box("Reply…")!);
    typeInto(box("Reply…")!, "Two");
    await finish();
    expect(box("Reply…")!.value).toBe("Two");
    await enter(box("Reply…")!);
    await act(async () => {});
    expect(box("Reply…")).toBeNull();
  });

  it("doesn't post on the Enter that accepts a composed word", async () => {
    const { posts } = await setup();
    typeInto(box("Add a comment…")!, "かん");
    await enter(box("Add a comment…")!, { isComposing: true });
    expect(posts).not.toHaveBeenCalled();
    await enter(box("Add a comment…")!);
    expect(posts).toHaveBeenCalledTimes(1);
  });
});
