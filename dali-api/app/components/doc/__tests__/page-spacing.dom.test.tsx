// @vitest-environment jsdom
import { beforeAll, describe, expect, it } from "vitest";
import { createMemoryRouter, RouterProvider } from "react-router";
import { ToastProvider } from "~/components/ui/toast";
import { DialogProvider } from "~/components/ui/dialog";
import { renderDom } from "~/test-utils/render";
import DocEditorImpl from "../DocEditorImpl";
import type { EditorPresetName } from "../features";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  window.matchMedia ??= ((media: string) => ({ matches: false, media, addEventListener() {}, removeEventListener() {} })) as never;
});

function hasPageSpacing(features: EditorPresetName) {
  const router = createMemoryRouter([
    { path: "*", element: <ToastProvider><DialogProvider><DocEditorImpl features={features} editable={false} /></DialogProvider></ToastProvider> },
  ]);
  renderDom(<RouterProvider router={router} />);
  const docs = document.querySelectorAll(".dali-doc");
  return docs[docs.length - 1]!.classList.contains("dali-doc--page");
}

describe("page spacing", () => {
  it("is the same on documents and resource pages, and off on small editors", () => {
    expect(hasPageSpacing("document")).toBe(true);
    expect(hasPageSpacing("resource")).toBe(true);
    expect(hasPageSpacing("notes")).toBe(false);
  });
});
