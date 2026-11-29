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

describe("MedalCard", () => {
  it("shows the medal's title, what it took, and that it's unlocked", () => {
    render(createElement(MedalCard, { achievement: mentor }));
    expect(container.textContent).toContain("Passing the Torch");
    expect(container.textContent).toContain("Mentored another member.");
    expect(container.textContent).toContain("Unlocked");
  });
});

describe("AchievementsBlock for Admin and Self", () => {
  it("adds the locked medals after the earned ones with an unlocked count", () => {
    render(createElement(AchievementsBlock, { achievements: [locked, mentor], showLocked: true }));
    expect([...container.querySelectorAll("li")].map((li) => li.textContent)).toEqual(["Passing the Torch", "Four Terms"]);
    expect(container.textContent).toContain("1 of 2 unlocked");
  });

  it("tags a locked medal's card as locked", () => {
    render(createElement(MedalCard, { achievement: locked }));
    expect(container.textContent).toContain("Locked");
    expect(container.textContent).not.toContain("Unlocked");
  });
});
