// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { NoteShareModal } from "~/members/components/NoteShareModal";
import { DialogProvider } from "~/components/ui/dialog";
import type { NoteSummary } from "~/members/lib/personal-notes.server";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const note: NoteSummary = {
  id: "n1",
  title: "Weekly prep",
  iconEmoji: null,
  kind: "Document",
  parentPageId: null,
  visibility: "public",
  labListing: "Listed",
  updatedAt: "2026-10-01T00:00:00Z",
  tags: [],
  shareCount: 0,
  owner: null,
};

let container: HTMLDivElement;
let root: Root;

const flush = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 300));
  });

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

describe("NoteShareModal member picker", () => {
  it("searches members and shares the note with the one picked", async () => {
    const bodies: Record<string, string>[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: { body: FormData }) => {
        const body = Object.fromEntries(init.body.entries()) as Record<string, string>;
        bodies.push(body);
        if (body.intent === "share-options" && body.q) return { json: async () => ({ members: [{ id: "u1", label: "Ada Example" }] }) };
        return { json: async () => ({}) };
      }),
    );
    const Stub = createRoutesStub([
      {
        path: "/",
        Component: () =>
          createElement(DialogProvider, null, createElement(NoteShareModal, { note, open: true, onClose: vi.fn(), onChanged: vi.fn() })),
      },
    ]);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root.render(createElement(Stub, { initialEntries: ["/"] }));
    });
    await flush();

    const input = document.querySelector<HTMLInputElement>('input[role="combobox"]')!;
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      set.call(input, "Ad");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await flush();

    const option = document.querySelector<HTMLElement>('[role="option"]');
    expect(option?.textContent).toContain("Ada Example");
    await act(async () => {
      option!.click();
    });
    await flush();

    expect(bodies).toContainEqual({ intent: "share-add", pageId: "n1", principalType: "User", principalId: "u1" });
  });
});
