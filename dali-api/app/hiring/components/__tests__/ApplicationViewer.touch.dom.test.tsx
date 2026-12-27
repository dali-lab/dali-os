// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ApplicationViewer, TOUCH_SELECTION_SETTLE_MS } from "../ApplicationViewer";
import { DialogProvider } from "~/components/ui/dialog";
import type { Question } from "~/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const essayQ: Question = { key: "essay", type: "textarea", required: false, data: { label: "Why DALI?" } };

let host: HTMLDivElement;
let root: Root;

function stubHover(hoverNone: boolean) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      matches: query === "(hover: none)" ? hoverNone : false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })),
  );
}

async function mount(readOnly = false) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root.render(
      createElement(
        DialogProvider,
        null,
        createElement(ApplicationViewer, {
          application: {
            answers: { essay: "I love building things." },
            generalChallengeVersion: { questions: [essayQ] },
            domainApplications: [],
          },
          questionLabels: { essay: "Why DALI?" },
          readOnly,
        }),
      ),
    );
  });
}

function selectWord(word: string) {
  const textNode = host.querySelector(".select-text span")!.firstChild!;
  const at = textNode.textContent!.indexOf(word);
  const range = document.createRange();
  range.setStart(textNode, at);
  range.setEnd(textNode, at + word.length);
  const sel = window.getSelection()!;
  sel.removeAllRanges();
  sel.addRange(range);
  document.dispatchEvent(new Event("selectionchange"));
}

const addDialog = () => document.querySelector('[role="dialog"][aria-label="Add annotation"]');

beforeEach(() => {
  vi.useFakeTimers();
  Range.prototype.getBoundingClientRect = () => new DOMRect(10, 10, 40, 16);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("ApplicationViewer touch highlights", () => {
  it("opens Add annotation once a touch selection settles, with no mouseup", async () => {
    stubHover(true);
    await mount();
    selectWord("building");
    expect(addDialog()).toBeNull();
    await act(async () => vi.advanceTimersByTime(TOUCH_SELECTION_SETTLE_MS));
    expect(addDialog()).not.toBeNull();
    expect(document.querySelector("mark")?.textContent).toBe("building");
  });

  it("leaves a mouse device on the mouseup path", async () => {
    stubHover(false);
    await mount();
    selectWord("building");
    await act(async () => vi.advanceTimersByTime(TOUCH_SELECTION_SETTLE_MS * 2));
    expect(addDialog()).toBeNull();
    const field = host.querySelector(".select-text")!;
    await act(async () => field.dispatchEvent(new MouseEvent("mouseup", { bubbles: true })));
    expect(addDialog()).not.toBeNull();
  });

  it("does not open on touch in the read-only viewer", async () => {
    stubHover(true);
    await mount(true);
    selectWord("building");
    await act(async () => vi.advanceTimersByTime(TOUCH_SELECTION_SETTLE_MS));
    expect(addDialog()).toBeNull();
  });
});
