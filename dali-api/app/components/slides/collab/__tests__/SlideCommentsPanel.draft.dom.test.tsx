// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act } from "react";
import { DialogProvider } from "~/components/ui/dialog";
import { click, getButton, renderDom, typeInto } from "~/test-utils/render";
import type { SlideComment } from "~/lib/slide-comments";
import { SlideCommentsPanel } from "../SlideCommentsPanel";

const comment: SlideComment = {
  id: "c1",
  parentId: null,
  author: "Grace",
  authorId: "grace",
  body: "First",
  anchor: { kind: "slide", slideId: "s1" },
  createdAt: "2026-11-05T10:00:00.000Z",
};
let finish: () => void;
const onClearTarget = vi.fn();
beforeEach(() => {
  onClearTarget.mockReset();
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ users: [] })));
});
afterEach(() => vi.unstubAllGlobals());

const mount = () =>
  renderDom(
    <DialogProvider>
      <SlideCommentsPanel
        comments={[comment]}
        error={null}
        viewerId="ada"
        canComment
        canModerate={false}
        slideIds={["s1"]}
        deletedIds={[]}
        currentSlideId="s1"
        canRestore
        target={{ slideId: "s1" }}
        focusThreadId={null}
        onClearTarget={onClearTarget}
        onPost={() => new Promise<boolean>((resolve) => (finish = () => resolve(true)))}
        onDelete={vi.fn()}
        onOpenThread={vi.fn()}
        onRestoreSlide={vi.fn()}
        onClose={vi.fn()}
      />
    </DialogProvider>,
  ).container;
const box = (label: string) => document.querySelector<HTMLTextAreaElement>(`textarea[placeholder="${label}"]`);
const send = (label: string, text: string) => {
  typeInto(box(label)!, text);
  act(() => void box(label)!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })));
};

it("keeps a comment typed while the last one posts", async () => {
  mount();
  send("Add a comment…", "One");
  typeInto(box("Add a comment…")!, "Two");
  await act(async () => finish());
  expect(box("Add a comment…")!.value).toBe("Two");
  expect(onClearTarget).not.toHaveBeenCalled();
});

it("clears the comment once it is posted", async () => {
  mount();
  send("Add a comment…", "One");
  await act(async () => finish());
  expect(box("Add a comment…")!.value).toBe("");
  expect(onClearTarget).toHaveBeenCalledTimes(1);
});

it("keeps a reply typed while the last one posts, and closes the box otherwise", async () => {
  const container = mount();
  click(getButton(container, "Reply"));
  send("Reply…", "One");
  typeInto(box("Reply…")!, "Two");
  await act(async () => finish());
  expect(box("Reply…")!.value).toBe("Two");
  send("Reply…", "Two");
  await act(async () => finish());
  expect(box("Reply…")).toBeNull();
});
