// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

const desktop = vi.hoisted(() => ({ version: null as string | null }));
vi.mock("~/lib/desktop", () => ({ useDesktopVersion: () => desktop.version }));
vi.mock("~/components/ui/floating", () => {
  const Menu = { Item: ({ children, onSelect }: { children: React.ReactNode; onSelect: () => void }) => (
    <button type="button" onClick={onSelect}>{children}</button>
  ) };
  const ContextMenu = ({ children, items }: { children: React.ReactNode; items: React.ReactNode }) => (
    <div data-context-menu>
      {children}
      {items}
    </div>
  );
  return { Menu, ContextMenu };
});

import { GalleryImageMenu } from "../GalleryImageMenu";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const mount = () =>
  act(() =>
    root.render(
      <GalleryImageMenu postId="p1">
        <img alt="Demo day" />
      </GalleryImageMenu>,
    ),
  );

describe("GalleryImageMenu", () => {
  it("leaves the browser's own right-click menu alone outside the desktop app", () => {
    desktop.version = null;
    mount();
    expect(container.querySelector("[data-context-menu]")).toBeNull();
    expect(container.querySelector("img")).not.toBeNull();
  });

  it("saves the original from its own right-click menu in the desktop app", () => {
    desktop.version = "1.4.0";
    const assign = vi.fn();
    const original = window.location;
    Object.defineProperty(window, "location", { configurable: true, value: { ...original, assign } });
    mount();
    expect(container.querySelector("[data-context-menu] img")).not.toBeNull();
    act(() => [...container.querySelectorAll("button")].find((b) => b.textContent === "Save image")!.click());
    expect(assign).toHaveBeenCalledWith("/community/gallery/p1/download");
    Object.defineProperty(window, "location", { configurable: true, value: original });
  });
});
