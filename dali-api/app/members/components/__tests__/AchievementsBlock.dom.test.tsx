// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { AchievementsBlock, MedalCard } from "../AchievementsBlock";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function render(el: ReturnType<typeof createElement>) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(el));
}

const mentor = { key: "mentor", title: "Passing the Torch", description: "Mentored another member.", earned: true } as const;
const locked = { key: "veteran", title: "Four Terms", description: "Active for four terms.", earned: false } as const;

describe("AchievementsBlock", () => {
  it("lists earned medals only, each named under its badge", () => {
    render(createElement(AchievementsBlock, { achievements: [mentor, locked] }));
    expect(container.querySelectorAll("li")).toHaveLength(1);
    expect(container.textContent).toContain("Passing the Torch");
    expect(container.textContent).not.toContain("Four Terms");
  });

  it("gives each medal a focusable label that explains it", () => {
    render(createElement(AchievementsBlock, { achievements: [mentor] }));
    expect(container.querySelector('[tabindex="0"]')?.getAttribute("aria-label")).toBe(
      "Passing the Torch: Mentored another member.",
    );
  });
});

describe("AchievementsBlock on touch", () => {
  const press = (el: Element, pointerType: string) =>
    act(() => {
      const down = new MouseEvent("pointerdown", { bubbles: true });
      Object.defineProperty(down, "pointerType", { value: pointerType });
      el.dispatchEvent(down);
      el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
  const tip = () => document.querySelector('[role="tooltip"]')?.textContent ?? null;

  it("shows what a medal means when it is tapped", () => {
    render(createElement(AchievementsBlock, { achievements: [mentor] }));
    press(container.querySelector('[tabindex="0"]')!, "touch");
    expect(tip()).toContain("Mentored another member.");
  });

  it("leaves mouse clicks to the hover tip", () => {
    render(createElement(AchievementsBlock, { achievements: [mentor] }));
    press(container.querySelector('[tabindex="0"]')!, "mouse");
    expect(tip()).toBeNull();
  });
});

describe("MedalCard", () => {
  it("shows the medal's title and what it took, with no Unlocked tag", () => {
    render(createElement(MedalCard, { achievement: mentor }));
    expect(container.textContent).toBe("Passing the TorchMentored another member.");
  });
});

describe("AchievementsBlock for Admin and Self", () => {
  it("adds the locked medals after the earned ones, with no unlocked count", () => {
    render(createElement(AchievementsBlock, { achievements: [locked, mentor], showLocked: true }));
    expect([...container.querySelectorAll("li")].map((li) => li.textContent)).toEqual(["Passing the Torch", "Four Terms"]);
    expect(container.textContent).not.toContain("unlocked");
  });

  it("renders nothing when a visitor has no earned medals to see", () => {
    render(createElement(AchievementsBlock, { achievements: [locked] }));
    expect(container.textContent).toBe("");
  });
});

describe("AchievementsBlock one-row view", () => {
  it("offers See more only when medals wrap past the first row, and toggles", () => {
    const desc = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetTop");
    Object.defineProperty(HTMLElement.prototype, "offsetTop", {
      configurable: true,
      get(this: HTMLElement) {
        const li = this.tagName === "LI" ? this : null;
        return li ? [...li.parentElement!.children].indexOf(li) * 100 : 0;
      },
    });
    try {
      render(createElement(AchievementsBlock, { achievements: [mentor, locked], showLocked: true }));
      const more = [...container.querySelectorAll("button")].find((b) => b.textContent === "See more")!;
      expect(more.getAttribute("aria-expanded")).toBe("false");
      expect(more.dataset.alt).toBe("See less");
      expect(more.className).toContain("touch:before:-inset-y-[13px]");
      act(() => more.click());
      expect(more.textContent).toBe("See less");
      expect(more.dataset.alt).toBe("See more");
      expect(more.getAttribute("aria-expanded")).toBe("true");
    } finally {
      if (desc) Object.defineProperty(HTMLElement.prototype, "offsetTop", desc);
    }
  });

  it("collapses to the first row's own height with room for the ring, so no sliver of the next row shows", () => {
    const top = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetTop");
    const height = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetHeight");
    Object.defineProperty(HTMLElement.prototype, "offsetTop", {
      configurable: true,
      get(this: HTMLElement) {
        return this.tagName === "LI" ? 2 + [...this.parentElement!.children].indexOf(this) * 80 : 0;
      },
    });
    Object.defineProperty(HTMLElement.prototype, "offsetHeight", { configurable: true, get: () => 64 });
    try {
      render(createElement(AchievementsBlock, { achievements: [mentor, locked], showLocked: true }));
      const list = container.querySelector<HTMLElement>("#achievements-list")!;
      expect(list.style.maxHeight).toBe("68px");
      expect(list.className).toContain("p-0.5");
      act(() => [...container.querySelectorAll("button")].find((b) => b.textContent === "See more")!.click());
      expect(list.style.maxHeight).toBe("");
    } finally {
      if (top) Object.defineProperty(HTMLElement.prototype, "offsetTop", top);
      if (height) Object.defineProperty(HTMLElement.prototype, "offsetHeight", height);
    }
  });

  it("has no See more when everything fits on one row", () => {
    render(createElement(AchievementsBlock, { achievements: [mentor] }));
    expect(container.textContent).not.toContain("See more");
  });
});
