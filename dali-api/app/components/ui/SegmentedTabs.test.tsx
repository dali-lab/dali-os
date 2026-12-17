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
  function mountItems(items: Parameters<typeof SegmentedTabButtons>[0]["items"]) {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root.render(
        createElement(MemoryRouter, null, createElement(SegmentedTabButtons, { items, label: "View" })),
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
    expect(tabs[0].className).toContain("bg-os-bg");
    expect(tabs[0].className).toContain("shadow-");
    expect(tabs[1].className).not.toContain("bg-os-bg");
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

describe("SegmentedTabButtons pill variant", () => {
  it("draws a rounded-full track with a solid ink thumb on the active tab", () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root.render(
        createElement(SegmentedTabButtons, {
          label: "Profile sections",
          variant: "pill",
          items: [
            { label: "Profile", active: true, onClick: () => {} },
            { label: "Activity", onClick: () => {} },
          ],
        }),
      );
    });
    const list = container.querySelector('[role="tablist"]')!;
    expect(list.className).toContain("rounded-full");
    expect(list.className).not.toContain("bg-os-well");
    const [active, idle] = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    expect(active.className).toContain("bg-foreground");
    expect(idle.className).not.toContain("bg-foreground");
    // Three tabs fit a 320px phone: 12px sides until there's room for 16.
    expect(idle.className).toContain("px-3");
    expect(idle.className).toContain("min-[360px]:px-4");
  });

  it("sizes every label to its extrabold width so the active weight can't shift neighbors", () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root.render(
        createElement(SegmentedTabButtons, {
          variant: "pill",
          items: [
            { label: "Profile", active: true, onClick: () => {} },
            { label: "Activity", onClick: () => {} },
          ],
        }),
      );
    });
    const labels = [...container.querySelectorAll<HTMLElement>('[role="tab"] [data-label]')];
    expect(labels.map((l) => l.dataset.label)).toEqual(["Profile", "Activity"]);
    for (const l of labels) expect(l.className).toContain("after:font-extrabold");
    expect(container.querySelector('[role="tab"]')?.textContent).toBe("Profile");
  });

  it("leaves the island's labels as plain text", () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root.render(createElement(SegmentedTabButtons, { items: [{ label: "Day", active: true, onClick: () => {} }] }));
    });
    expect(container.querySelector("[data-label]")).toBeNull();
  });
});

describe("SegmentedTabButtons tab and panel ids", () => {
  it("links each tab to the panel it controls when given ids", () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root.render(
        createElement(SegmentedTabButtons, {
          items: [{ label: "Profile", active: true, id: "t-profile", controls: "panel", onClick: () => {} }],
        }),
      );
    });
    const tab = container.querySelector('[role="tab"]')!;
    expect(tab.id).toBe("t-profile");
    expect(tab.getAttribute("aria-controls")).toBe("panel");
  });
});
