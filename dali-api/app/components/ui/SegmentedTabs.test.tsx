// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router";
import { Sun } from "lucide-react";
import { SegmentedTabButtons } from "./SegmentedTabs";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("SegmentedTabButtons", () => {
  it("renders a tablist with aria-selected on the active tab and fires onClick", () => {
    const onClick = vi.fn();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root.render(
        createElement(SegmentedTabButtons, {
          label: "View",
          items: [
            { label: "Day", active: true, onClick: () => {} },
            { label: "Week", onClick },
          ],
        }),
      );
    });
    const list = container.querySelector('[role="tablist"]');
    expect(list?.getAttribute("aria-label")).toBe("View");
    const tabs = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    expect(tabs.map((t) => t.getAttribute("aria-selected"))).toEqual(["true", "false"]);
    act(() => tabs[1].click());
    expect(onClick).toHaveBeenCalledOnce();
  });
});

describe("SegmentedTabButtons island", () => {
  function mountItems(
    items: Parameters<typeof SegmentedTabButtons>[0]["items"],
    size?: Parameters<typeof SegmentedTabButtons>[0]["size"],
  ) {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root.render(
        createElement(MemoryRouter, null, createElement(SegmentedTabButtons, { items, label: "View", size })),
      );
    });
    return [...container.querySelectorAll<HTMLElement>('[role="tab"], a')];
  }

  it("sits on a recessed well and raises the open tab", () => {
    const tabs = mountItems([
      { label: "Day", active: true, onClick: () => {} },
      { label: "Week", onClick: () => {} },
    ]);
    expect(container.querySelector('[role="tablist"]')!.className).toContain("bg-os-well");
    expect(container.querySelector('[role="tablist"]')!.classList.contains("rounded-sm")).toBe(true);
    expect(tabs.every((t) => t.classList.contains("rounded-xs"))).toBe(true);
    expect(tabs[0].className).toContain("bg-os-bg");
    expect(tabs[0].className).toContain("shadow-");
    expect(tabs[1].className).not.toContain("bg-os-bg");
  });

  it("grows each tab to a fingertip-sized height on touch screens", () => {
    const tabs = mountItems([
      { label: "Day", active: true, onClick: () => {} },
      { label: "Week", onClick: () => {} },
    ]);
    expect(tabs.every((t) => t.className.split(" ").includes("touch:h-[40px]"))).toBe(true);
  });

  it("keeps small tabs at least 40px tall on touch screens", () => {
    const tabs = mountItems([{ label: "Day", active: true, onClick: () => {} }], "sm");
    expect(tabs[0].className.split(" ")).toContain("touch:min-h-[40px]");
  });

  it("renders an icon beside the label", () => {
    const tabs = mountItems([{ label: "Day", icon: Sun, active: true, onClick: () => {} }]);
    expect(tabs[0].querySelector("svg")).not.toBeNull();
  });

  it("renders real links with aria-current when every tab has an href", () => {
    const tabs = mountItems([
      { label: "One", href: "/one", active: true },
      { label: "Two", href: "/two" },
    ]);
    expect(container.querySelector('[role="tablist"]')).toBeNull();
    expect(container.querySelector("nav")!.getAttribute("aria-label")).toBe("View");
    expect(tabs.map((t) => t.getAttribute("href"))).toEqual(["/one", "/two"]);
    expect(tabs.map((t) => t.getAttribute("aria-current"))).toEqual(["page", null]);
  });

  it("moves between ARIA tabs with the arrow keys, wrapping at the ends", () => {
    const onA = vi.fn();
    const onB = vi.fn();
    const onC = vi.fn();
    const tabs = mountItems([
      { label: "A", active: true, onClick: onA },
      { label: "B", onClick: onB },
      { label: "C", onClick: onC },
    ]);
    expect(tabs.map((t) => t.tabIndex)).toEqual([0, -1, -1]);
    const key = (el: HTMLElement, k: string) =>
      act(() => {
        el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
      });
    key(tabs[0], "ArrowRight");
    expect(onB).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(tabs[1]);
    key(tabs[0], "ArrowLeft");
    expect(onC).toHaveBeenCalledOnce();
    key(tabs[0], "End");
    expect(onC).toHaveBeenCalledTimes(2);
    key(tabs[2], "Home");
    expect(onA).toHaveBeenCalledOnce();
  });
});

describe("SegmentedTabButtons overflow", () => {
  const TAB_WIDTH = 100;
  const TRACK_WIDTH = 250;

  let restoreLayout: (() => void) | null = null;
  afterEach(() => {
    vi.unstubAllGlobals();
    restoreLayout?.();
    restoreLayout = null;
  });

  function stubLayout() {
    const spies = [
      vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(function (this: HTMLElement) {
        return this.getAttribute("role") === "tablist" || this.tagName === "NAV" ? this.querySelectorAll('[role="tab"], a').length * TAB_WIDTH : 0;
      }),
      vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (this: HTMLElement) {
        return this.getAttribute("role") === "tablist" || this.tagName === "NAV" ? TRACK_WIDTH : 0;
      }),
      vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (this: HTMLElement) {
        return this.getAttribute("role") === "tab" || this.tagName === "A" ? TAB_WIDTH : 0;
      }),
      vi.spyOn(HTMLElement.prototype, "offsetLeft", "get").mockImplementation(function (this: HTMLElement) {
        const tabs = [...(this.parentElement?.querySelectorAll('[role="tab"], a') ?? [])];
        return Math.max(0, tabs.indexOf(this)) * TAB_WIDTH;
      }),
    ];
    restoreLayout = () => spies.forEach((s) => s.mockRestore());
  }

  function mount(active: number, links = false) {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    const items = ["Progress", "Drive", "Details", "Mentorship"].map((label, i) => ({
      label,
      active: i === active,
      ...(links ? { href: `/${label}` } : { onClick: () => {} }),
    }));
    act(() => {
      root.render(createElement(MemoryRouter, null, createElement(SegmentedTabButtons, { items, label: "Sections" })));
    });
    return container.querySelector<HTMLElement>('[role="tablist"], nav')!;
  }

  it("scrolls a tab that opens past the edge into view", () => {
    stubLayout();
    const track = mount(3);
    expect(track.scrollLeft).toBe(150);
  });

  it("keeps the active tab visible when the pane narrows without snapping back on manual scroll", () => {
    stubLayout();
    const callbacks = new Set<() => void>();
    vi.stubGlobal("ResizeObserver", class {
      constructor(private callback: () => void) {}
      observe() { callbacks.add(this.callback); }
      disconnect() { callbacks.delete(this.callback); }
    });
    const track = mount(3);
    act(() => {
      track.scrollLeft = 0;
      track.dispatchEvent(new Event("scroll"));
    });
    expect(track.scrollLeft).toBe(0);
    act(() => callbacks.forEach((measure) => measure()));
    expect(track.scrollLeft).toBe(150);
    expect(track.hasAttribute("data-overflow-start")).toBe(true);
  });

  it("does the same for a strip of links", () => {
    stubLayout();
    const track = mount(3, true);
    expect(track.scrollLeft).toBe(150);
  });

  it("leaves the strip alone when the open tab is already on screen", () => {
    stubLayout();
    const track = mount(0);
    expect(track.scrollLeft).toBe(0);
  });

  it("fades the edge that has more tabs past it, and updates as the strip scrolls", () => {
    stubLayout();
    const track = mount(0);
    expect(track.hasAttribute("data-overflow-start")).toBe(false);
    expect(track.hasAttribute("data-overflow-end")).toBe(true);
    expect(track.style.getPropertyValue("--os-edge-mask")).toMatch(/^linear-gradient\(to right, #000, #000, #000 calc\(100% - 24px\), transparent\)$/);
    act(() => {
      track.scrollLeft = 150;
      track.dispatchEvent(new Event("scroll"));
    });
    expect(track.hasAttribute("data-overflow-start")).toBe(true);
    expect(track.hasAttribute("data-overflow-end")).toBe(false);
    expect(track.style.getPropertyValue("--os-edge-mask")).toMatch(/^linear-gradient\(to right, transparent, #000 24px, #000, #000\)$/);
  });

  it("measures again when tabs are added to a strip already at full width", () => {
    stubLayout();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    const items = (labels: string[]) => labels.map((label, i) => ({ label, active: i === 0, onClick: () => {} }));
    act(() => root.render(createElement(SegmentedTabButtons, { items: items(["A", "B"]), label: "Sections" })));
    const track = container.querySelector<HTMLElement>('[role="tablist"]')!;
    expect(track.hasAttribute("data-overflow-end")).toBe(false);
    act(() => root.render(createElement(SegmentedTabButtons, { items: items(["A", "B", "C", "D"]), label: "Sections" })));
    expect(track.hasAttribute("data-overflow-end")).toBe(true);
  });

  it("ignores overflow caused only by the animated thumb", () => {
    stubLayout();
    const track = mount(3);
    Object.defineProperty(track, "clientWidth", { value: 400 });
    Object.defineProperty(track, "scrollWidth", { value: 470 });
    act(() => {
      track.scrollLeft = 0;
      track.dispatchEvent(new Event("scroll"));
    });
    expect(track.hasAttribute("data-overflow-end")).toBe(false);
    expect(track.hasAttribute("data-overflow-start")).toBe(false);
  });

  it("shows no fade when every tab fits", () => {
    const track = mount(0);
    expect(track.hasAttribute("data-overflow-start")).toBe(false);
    expect(track.hasAttribute("data-overflow-end")).toBe(false);
    expect(track.getAttribute("style")).toBeNull();
  });
});
