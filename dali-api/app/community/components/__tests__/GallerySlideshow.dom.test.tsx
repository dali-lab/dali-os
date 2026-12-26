// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { lockPageScroll } from "~/lib/page-scroll-lock";
import { GallerySlideshow, type SlideshowPhoto } from "../GallerySlideshow";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const photos: SlideshowPhoto[] = ["a", "b", "c"].map((id) => ({
  id,
  displayUrl: `/img/${id}`,
  caption: `Photo ${id}`,
  author: { name: "Ada", classYear: 2027 },
}));

let container: HTMLDivElement;
let root: Root;
const onClose = vi.fn();
const onNeedMore = vi.fn();

function show(props: Partial<React.ComponentProps<typeof GallerySlideshow>> = {}) {
  act(() =>
    root.render(
      <GallerySlideshow
        title="Technigala 26F"
        total={3}
        photos={photos}
        hasMore={false}
        loadingMore={false}
        onNeedMore={onNeedMore}
        onClose={onClose}
        {...props}
      />,
    ),
  );
}
const key = (k: string) => act(() => void document.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true })));
const label = (name: string) => document.querySelector<HTMLButtonElement>(`[aria-label="${name}"]`);
const shownImage = () => document.querySelector("img")!.getAttribute("src");

beforeEach(() => {
  vi.useFakeTimers();
  onClose.mockReset();
  onNeedMore.mockReset();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

describe("GallerySlideshow", () => {
  it("labels its controls and shows the position", () => {
    show();
    for (const name of ["Pause", "Close", "Previous photo", "Next photo"]) expect(label(name)).not.toBeNull();
    expect(document.body.textContent).toContain("1 of 3");
    expect(shownImage()).toBe("/img/a");
  });

  it("steps with the arrow keys, and Previous stops at the first photo", () => {
    show();
    key("ArrowRight");
    expect(shownImage()).toBe("/img/b");
    key("ArrowLeft");
    key("ArrowLeft");
    expect(shownImage()).toBe("/img/a");
    expect(label("Previous photo")!.disabled).toBe(true);
  });

  it("closes on Escape and from the Close button", () => {
    show();
    key("Escape");
    act(() => label("Close")!.click());
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("advances every 5 seconds until Space pauses it", () => {
    show();
    act(() => void vi.advanceTimersByTime(5000));
    expect(shownImage()).toBe("/img/b");
    key(" ");
    expect(label("Play")).not.toBeNull();
    act(() => void vi.advanceTimersByTime(20000));
    expect(shownImage()).toBe("/img/b");
    key(" ");
    expect(label("Pause")).not.toBeNull();
  });

  it("preloads the next two photos", () => {
    const made: string[] = [];
    vi.stubGlobal(
      "Image",
      class {
        set src(v: string) {
          made.push(v);
        }
      },
    );
    show();
    expect(made).toEqual(["/img/b", "/img/c"]);
    vi.unstubAllGlobals();
  });

  it("ends on the last photo with Next disabled and Play again", () => {
    show();
    key("ArrowRight");
    key("ArrowRight");
    expect(document.body.textContent).toContain("3 of 3");
    expect(label("Next photo")!.disabled).toBe(true);
    const again = [...document.querySelectorAll("button")].find((b) => b.textContent === "Play again")!;
    act(() => void vi.advanceTimersByTime(20000));
    expect(shownImage()).toBe("/img/c");
    act(() => again.click());
    expect(shownImage()).toBe("/img/a");
  });

  it("asks for more near the end, and keeps Next available while more is coming", () => {
    show({ hasMore: true, total: 10 });
    expect(onNeedMore).toHaveBeenCalled();
    key("ArrowRight");
    key("ArrowRight");
    expect(label("Next photo")!.disabled).toBe(false);
    expect(document.body.textContent).not.toContain("Play again");
  });

  it("asks for a page once however often it re-renders or moves, and again after the page arrives", () => {
    show({ hasMore: true, total: 10 });
    show({ hasMore: true, total: 10, onNeedMore: () => onNeedMore() });
    key("ArrowRight");
    key("ArrowLeft");
    expect(onNeedMore).toHaveBeenCalledTimes(1);
    show({ hasMore: true, total: 10, photos: [...photos, ...photos.map((p) => ({ ...p, id: `${p.id}2` }))] });
    key("ArrowRight");
    key("ArrowRight");
    key("ArrowRight");
    expect(onNeedMore).toHaveBeenCalledTimes(2);
  });

  it("hides its controls after 2 seconds idle and brings them back on mouse move", () => {
    show();
    const top = () => label("Close")!.closest("div.flex.items-center.gap-3")!;
    expect(top().className).toContain("opacity-100");
    act(() => void vi.advanceTimersByTime(2100));
    expect(top().className).toContain("opacity-0");
    act(() => void document.querySelector("[role=dialog]")!.dispatchEvent(new MouseEvent("mousemove", { bubbles: true })));
    expect(top().className).toContain("opacity-100");
  });

  it("gives the page its scroll back when a dialog opened under it closes first", () => {
    const unlockDialog = lockPageScroll();
    show();
    unlockDialog();
    expect(document.body.style.overflow).toBe("hidden");
    act(() => root.render(null));
    expect(document.body.style.overflow).toBe("");
  });
});
