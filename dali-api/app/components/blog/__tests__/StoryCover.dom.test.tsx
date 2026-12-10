// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { StoryCover } from "../StoryCover";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const COVER = "/api/upload/raw?key=uploads%2Fdoc-images%2Fu1-head.jpeg";
const THUMB = "/api/upload/raw?key=uploads%2Fdoc-images%2Fthumbs%2Fu1-head.jpeg";

let root: Root | null = null;
let host: HTMLDivElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

function render(props: Parameters<typeof StoryCover>[0]) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(createElement(StoryCover, props)));
  return () => host!.querySelector("img")!;
}

describe("StoryCover", () => {
  it("loads the small copy of an editor upload", () => {
    const img = render({ src: COVER, small: true, className: "h-20" });
    expect(img().getAttribute("src")).toBe(THUMB);
    expect(img().className).toBe("h-20");
  });

  it("falls back to the full image when the small copy is missing", () => {
    const img = render({ src: COVER, small: true });
    act(() => {
      img().dispatchEvent(new Event("error"));
    });
    expect(img().getAttribute("src")).toBe(COVER);
  });

  it("falls back when the small copy failed before the page hydrated", () => {
    const proto = HTMLImageElement.prototype;
    const complete = Object.getOwnPropertyDescriptor(proto, "complete")!;
    Object.defineProperty(proto, "complete", { configurable: true, get: () => true });
    try {
      expect(render({ src: COVER, small: true }).call(null).getAttribute("src")).toBe(COVER);
    } finally {
      Object.defineProperty(proto, "complete", complete);
    }
  });

  it("loads the full image when not asked for a small one", () => {
    expect(render({ src: COVER }).call(null).getAttribute("src")).toBe(COVER);
  });

  it("loads an outside image as it is", () => {
    const img = render({ src: "https://example.com/a.png", small: true });
    expect(img().getAttribute("src")).toBe("https://example.com/a.png");
  });

  it("shows the default cover when the story has none", () => {
    expect(render({ src: null, small: true }).call(null).getAttribute("src")).toBe(
      "/blog-default-cover.svg",
    );
  });

  it("uses a small copy the loader already signed, falling back to the cover", () => {
    const img = render({ src: "https://s3/cover", thumb: "https://s3/thumb" });
    expect(img().getAttribute("src")).toBe("https://s3/thumb");
    act(() => {
      img().dispatchEvent(new Event("error"));
    });
    expect(img().getAttribute("src")).toBe("https://s3/cover");
  });

  it("loads the cover itself when the loader found no small copy", () => {
    expect(render({ src: COVER, small: true, thumb: null }).call(null).getAttribute("src")).toBe(COVER);
  });

  it("passes loading hints to the image", () => {
    const img = render({ src: COVER, loading: "lazy", fetchPriority: "high" })();
    expect(img.getAttribute("loading")).toBe("lazy");
    expect(img.getAttribute("fetchpriority")).toBe("high");
    expect(img.getAttribute("decoding")).toBe("async");
  });
});
