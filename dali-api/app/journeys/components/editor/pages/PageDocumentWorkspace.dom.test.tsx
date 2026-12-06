// @vitest-environment jsdom
import { beforeAll, describe, expect, it, vi } from "vitest";
import { act, useState } from "react";
import { renderDom, click } from "~/test-utils/render";
import type { LessonPage } from "~/journeys/lib/types";

vi.mock("~/components/doc", () => ({ DocEditor: () => null }));

import { PageDocumentWorkspace } from "./PageDocumentWorkspace";

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

const doc = { type: "doc", content: [] } as unknown as LessonPage["content"];
const PAGES: LessonPage[] = [
  { id: "a", title: "Intro", content: doc },
  { id: "b", title: "Setup", content: doc },
  { id: "c", title: "Wrap up", content: doc },
];

let latest: LessonPage[] = [];
function Harness({ onDeletePage = async () => true }: { onDeletePage?: (p: LessonPage) => Promise<boolean> }) {
  const [pages, setPages] = useState(PAGES);
  latest = pages;
  return (
    <PageDocumentWorkspace
      pages={pages}
      initialPageId="b"
      onChangePages={(fn) => setPages(fn)}
      onDeletePage={onDeletePage}
    />
  );
}

const mobileBar = (container: HTMLElement) => container.querySelector<HTMLElement>("div.md\\:hidden")!;
const titleInput = (container: HTMLElement) => container.querySelector<HTMLInputElement>('input[aria-label="Page title"]')!;
const menuItem = (label: string) =>
  [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((b) => b.textContent === label)!;

describe("PageDocumentWorkspace on small screens", () => {
  it("hides the page sidebar below md and shows a page bar in its place", () => {
    const { container } = renderDom(<Harness />);
    expect(container.querySelector('aside[aria-label="Pages"]')!.className).toContain("hidden");
    expect(mobileBar(container)).not.toBeNull();
    expect(mobileBar(container).querySelector('button[aria-label="Page"]')!.textContent).toContain("2. Setup");
  });

  it("switches pages from the page picker", () => {
    const { container } = renderDom(<Harness />);
    click(mobileBar(container).querySelector('button[aria-label="Page"]')!);
    const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((o) => o.textContent?.includes("Wrap up"))!;
    click(option);
    expect(titleInput(container).value).toBe("Wrap up");
  });

  it("adds a page and opens it", () => {
    const { container } = renderDom(<Harness />);
    click(mobileBar(container).querySelector('button[aria-label="Add page"]')!);
    expect(latest).toHaveLength(4);
    expect(titleInput(container).value).toBe(latest[3].title);
  });

  it("moves the open page up and down from the page menu", () => {
    const { container } = renderDom(<Harness />);
    click(mobileBar(container).querySelector('button[aria-label="Page actions"]')!);
    click(menuItem("Move page up"));
    expect(latest.map((p) => p.id)).toEqual(["b", "a", "c"]);
    click(mobileBar(container).querySelector('button[aria-label="Page actions"]')!);
    expect(menuItem("Move page up").disabled).toBe(true);
    click(menuItem("Move page down"));
    expect(latest.map((p) => p.id)).toEqual(["a", "b", "c"]);
  });

  it("deletes the open page after the confirm and opens the first remaining page", async () => {
    const onDeletePage = vi.fn(async () => true);
    const { container } = renderDom(<Harness onDeletePage={onDeletePage} />);
    click(mobileBar(container).querySelector('button[aria-label="Page actions"]')!);
    await act(async () => menuItem("Delete page").click());
    expect(onDeletePage).toHaveBeenCalledWith(PAGES[1]);
    expect(titleInput(container).value).toBe("Intro");
  });
});
