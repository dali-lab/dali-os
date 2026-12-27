// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router";
import { Sun } from "lucide-react";
import { Tabs, type PanelTabItem, type TabItem, type TabsProps } from "./Tabs";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("Tabs", () => {
  it("renders a tablist with aria-selected on the active tab and fires onClick", () => {
    const onClick = vi.fn();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root.render(
        createElement(Tabs, {
          label: "View",
          size: "sm",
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

describe("Tabs look", () => {
  function mountTabs(props: Omit<TabsProps, "label">) {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root.render(createElement(MemoryRouter, null, createElement(Tabs, { ...props, label: "View" } as TabsProps)));
    });
    return [...container.querySelectorAll<HTMLElement>('[role="tab"], a')];
  }
  const page = (items: Omit<TabItem, "icon">[]) => mountTabs({ items: items.map((i) => ({ ...i, icon: Sun })) });
  const panel = (items: PanelTabItem[]) => mountTabs({ size: "sm", items });
  const classes = (el: Element) => el.className.split(" ");

  it("tints only the open tab and marks it on the line", () => {
    const [open, other] = page([{ label: "Day", active: true, href: "/x" }, { label: "Week", href: "/x" }]);
    expect(classes(open)).toEqual(expect.arrayContaining(["bg-os-tab", "font-bold", "after:h-[2px]", "after:bg-[var(--os-accent-ink)]"]));
    expect(classes(other)).toEqual(expect.arrayContaining(["text-muted-foreground", "font-medium", "hover:bg-os-tab-hover"]));
    expect(classes(other)).not.toContain("bg-os-tab");
  });

  it("draws the line across the container unless the row around it does", () => {
    page([{ label: "Day", active: true, href: "/x" }]);
    expect(classes(container.firstElementChild!)).toContain("before:bg-muted");
    act(() => root.unmount());
    container.remove();
    mountTabs({ line: false, items: [{ label: "Day", icon: Sun, href: "/x" }] });
    expect(classes(container.firstElementChild!)).not.toContain("before:bg-muted");
  });

  it("is 38px in a page and 34px in a panel, and 40px on touch in both", () => {
    expect(classes(page([{ label: "Day", href: "/x" }])[0])).toEqual(expect.arrayContaining(["h-[38px]", "touch:h-[40px]"]));
    act(() => root.unmount());
    container.remove();
    expect(classes(panel([{ label: "Day", onClick: () => {} }])[0])).toEqual(expect.arrayContaining(["h-[34px]", "touch:h-[40px]"]));
  });

  it("puts an icon before the label on a page row and none in a panel", () => {
    expect(page([{ label: "Day", href: "/x" }])[0].firstElementChild!.tagName).toBe("svg");
    act(() => root.unmount());
    container.remove();
    expect(panel([{ label: "Day", onClick: () => {} }])[0].querySelector("svg")).toBeNull();
  });

  it("writes a count as plain text and leaves zero off", () => {
    const tabs = page([
      { label: "Open", count: 3, href: "/x" },
      { label: "Closed", count: 0, href: "/x" },
      { label: "Stuck", count: 2, countTone: "warning", href: "/x" },
    ]);
    expect(tabs.map((t) => t.textContent)).toEqual(["Open3", "Closed", "Stuck2"]);
    expect(tabs[2].innerHTML).toContain("text-os-amber");
    expect(tabs[0].innerHTML).not.toContain("text-os-amber");
  });

  it("says where a phase stands in words as well as a mark", () => {
    const tabs = page([
      { label: "Setup", mark: "done", href: "/x" },
      { label: "Review", mark: "overdue", href: "/x" },
      { label: "Interviews", mark: "current", href: "/x" },
      { label: "Decisions", href: "/x" },
    ]);
    expect(tabs.map((t) => t.textContent)).toEqual(["Setup Done", "Review Overdue", "Interviews Current", "Decisions"]);
    expect(tabs[3].querySelector("[data-mark]")).toBeNull();
  });

  it("draws a page's tabs as links, with the open one marked", () => {
    const tabs = page([{ label: "One", href: "/one", active: true }, { label: "Two", href: "/two" }]);
    expect(container.querySelector('[role="tablist"]')).toBeNull();
    expect(container.querySelector("nav")!.getAttribute("aria-label")).toBe("View");
    expect(tabs.map((t) => t.getAttribute("href"))).toEqual(["/one", "/two"]);
    expect(tabs.map((t) => t.getAttribute("aria-current"))).toEqual(["page", null]);
    expect(tabs.every((t) => t.tabIndex === 0)).toBe(true);
  });

  it("moves along page tabs with the arrow keys, Home and End without opening them", () => {
    const tabs = page([{ label: "A", href: "/a", active: true }, { label: "B", href: "/b" }, { label: "C", href: "/c" }]);
    const key = (k: string) =>
      act(() => {
        document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
      });
    act(() => tabs[0].focus());
    const visited = ["ArrowRight", "ArrowLeft", "ArrowLeft", "Home", "End"].map((k) => {
      key(k);
      return document.activeElement!.textContent;
    });
    expect(visited).toEqual(["B", "A", "C", "A", "C"]);
    expect(tabs[0].getAttribute("aria-current")).toBe("page");
  });

  it("moves between ARIA tabs with the arrow keys, wrapping at the ends", () => {
    const onA = vi.fn();
    const onB = vi.fn();
    const onC = vi.fn();
    const tabs = panel([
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

describe("Tabs overflow", () => {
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
      icon: Sun,
      active: i === active,
      href: `/${label}`,
    }));
    const panelItems = items.map(({ label, active: on }) => ({ label, active: on, onClick: () => {} }));
    act(() => {
      root.render(createElement(MemoryRouter, null, createElement(Tabs, { ...(links ? { items } : { size: "sm" as const, items: panelItems }), label: "Sections" })));
    });
    return container.querySelector<HTMLElement>('[role="tablist"], nav')!;
  }

  it("scrolls a tab that opens past the edge into view", () => {
    stubLayout();
    const track = mount(3);
    expect(track.scrollLeft).toBe(150);
  });

  it("keeps the open tab visible when the pane narrows, without snapping back on a manual scroll", () => {
    stubLayout();
    const callbacks = new Set<() => void>();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(private callback: () => void) {}
        observe() {
          callbacks.add(this.callback);
        }
        disconnect() {
          callbacks.delete(this.callback);
        }
      },
    );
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

  it("shows no fade when the last tab fits, whatever scrollWidth says", () => {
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
    act(() => root.render(createElement(Tabs, { size: "sm", items: items(["A", "B"]), label: "Sections" })));
    const track = container.querySelector<HTMLElement>('[role="tablist"]')!;
    expect(track.hasAttribute("data-overflow-end")).toBe(false);
    act(() => root.render(createElement(Tabs, { size: "sm", items: items(["A", "B", "C", "D"]), label: "Sections" })));
    expect(track.hasAttribute("data-overflow-end")).toBe(true);
  });

  it("shows no fade when every tab fits", () => {
    const track = mount(0);
    expect(track.hasAttribute("data-overflow-start")).toBe(false);
    expect(track.hasAttribute("data-overflow-end")).toBe(false);
    expect(track.getAttribute("style")).toBeNull();
  });
});
