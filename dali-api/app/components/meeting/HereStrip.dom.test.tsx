// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi, type Mock } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { HereStrip } from "./HereStrip";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ROWS = [
  { userId: "a", name: "Ada Lovelace", present: true },
  { userId: "b", name: "Bo Diddley", present: false },
];

let container: HTMLDivElement;
let root: Root;
let onToggle: Mock<(userId: string, next: boolean) => void>;
let onOpenRoster: Mock<() => void>;

function mount({ canMark = true, rows = ROWS, count = { here: 1, of: 2 } } = {}) {
  onToggle = vi.fn();
  onOpenRoster = vi.fn();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(createElement(HereStrip, { rows, count, canMark, onToggle, onOpenRoster })));
}
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const chips = () => [...container.querySelectorAll<HTMLButtonElement>('[role="checkbox"]')];

describe("HereStrip", () => {
  it("shows the summarized count, not the number of chips", () => {
    mount({ count: { here: 1, of: 1 } });
    expect(container.textContent).toContain("1/1");
    expect(container.textContent).not.toContain("1/2");
  });

  it("shows the tally and one first-name chip per person", () => {
    mount();
    expect(container.textContent).toContain("Who’s here");
    expect(container.textContent).toContain("1/2");
    // Initials from the avatar placeholder prefix the visible first name.
    expect(chips().map((c) => c.textContent)).toEqual(["ALAda", "BDBo"]);
    expect(chips().map((c) => c.getAttribute("aria-checked"))).toEqual(["true", "false"]);
  });

  it("tapping a chip marks that person with the flipped state", () => {
    mount();
    act(() => chips()[1].click());
    expect(onToggle).toHaveBeenCalledWith("b", true);
    act(() => chips()[0].click());
    expect(onToggle).toHaveBeenCalledWith("a", false);
  });

  it("opens the full roster", () => {
    mount();
    const btn = [...container.querySelectorAll("button")].find((b) => b.textContent?.includes("Full roster"))!;
    act(() => btn.click());
    expect(onOpenRoster).toHaveBeenCalledTimes(1);
  });

  it("renders read-only chips for a viewer who cannot mark", () => {
    mount({ canMark: false });
    expect(chips()).toHaveLength(0);
    expect(container.textContent).toContain("Ada");
  });
});
