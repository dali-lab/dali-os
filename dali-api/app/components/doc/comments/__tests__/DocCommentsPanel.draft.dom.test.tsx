// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act } from "react";
import { DialogProvider } from "~/components/ui/dialog";
import { click, getButton, renderDom, typeInto } from "~/test-utils/render";
import { DocCommentsPanel } from "../DocCommentsPanel";

const root = { id: "c1", parentId: null, author: "Grace", authorId: "g", body: "First", bodyJson: null, anchor: null, createdAt: "2026-11-05T10:00:00.000Z" };
let finish: () => void;
beforeEach(() => {
  vi.stubGlobal("fetch", (_url: string, init?: RequestInit) =>
    init?.method === "POST"
      ? new Promise<Response>((resolve) => (finish = () => resolve(new Response("{}"))))
      : Promise.resolve(Response.json({ comments: [root], users: [] })),
  );
});
afterEach(() => vi.unstubAllGlobals());

const mount = async () => {
  const { container } = renderDom(
    <DialogProvider>
      <DocCommentsPanel pageId="p1" currentUserId="u1" canComment open onClose={vi.fn()} variant="inline" />
    </DialogProvider>,
  );
  await act(async () => {});
  return container;
};
const box = (label: string) => document.querySelector<HTMLTextAreaElement>(`textarea[placeholder="${label}"]`);
const send = (label: string, text: string) => {
  typeInto(box(label)!, text);
  act(() => void box(label)!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })));
};

it("keeps a comment typed while the last one posts, and clears one that was sent", async () => {
  await mount();
  send("Add a comment…", "One");
  typeInto(box("Add a comment…")!, "Two");
  await act(async () => finish());
  expect(box("Add a comment…")!.value).toBe("Two");
  send("Add a comment…", "Two");
  await act(async () => finish());
  expect(box("Add a comment…")!.value).toBe("");
});

it("keeps a reply typed while the last one posts, and closes the box otherwise", async () => {
  const container = await mount();
  click(getButton(container, "Reply"));
  send("Reply…", "One");
  typeInto(box("Reply…")!, "Two");
  await act(async () => finish());
  expect(box("Reply…")!.value).toBe("Two");
  send("Reply…", "Two");
  await act(async () => finish());
  expect(box("Reply…")).toBeNull();
});
