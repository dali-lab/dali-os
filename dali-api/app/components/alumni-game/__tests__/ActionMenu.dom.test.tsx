// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { ActionMenu, LIST_GAP, fitShift, listSide } from "../ActionMenu";
import type { SocialTarget } from "../social";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const onPick = vi.fn();
const onClose = vi.fn();
const grace: SocialTarget = { kind: "player", id: "u2", name: "Grace" };

beforeEach(() => {
  onPick.mockClear();
  onClose.mockClear();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const render = (target: SocialTarget = grace) =>
  act(() => root.render(createElement(ActionMenu, { target, at: { x: 400, y: 300 }, onPick, onClose })));
const items = () => [...host.querySelectorAll<HTMLButtonElement>("[role=menuitem]")];

describe("listSide", () => {
  it("lists to the right of the person when there's room", () => {
    expect(listSide(400, 200, 1000)).toBe("right");
  });

  it("flips to the left near the right edge of the window", () => {
    expect(listSide(1000 - LIST_GAP - 100, 200, 1000)).toBe("left");
  });

  it("stays right when neither side has room", () => {
    expect(listSide(100, 900, 1000)).toBe("right");
  });
});

describe("ActionMenu", () => {
  it("lists the options beside where you clicked, naming the person for screen readers only", () => {
    render();
    expect(host.querySelector<HTMLElement>(".ag-pie")!.style.left).toBe("400px");
    expect(host.querySelector("[role=menu]")?.getAttribute("aria-label")).toBe("Things to do with Grace");
    expect(host.querySelector(".ag-pie-list")?.getAttribute("data-side")).toBe("right");
    expect(items().map((b) => b.textContent)).toEqual(["Talk", "Shake hands", "High five", "Hug", "Dance", "Leave a note", "Follow"]);
    expect(items().every((b) => b.querySelector("img"))).toBe(true);
  });

  it("doesn't name you when you click yourself", () => {
    render({ kind: "self", id: "u1", name: "Ada" });
    expect(host.querySelector("[role=menu]")?.getAttribute("aria-label")).toBe("Things to do");
  });

  it("hands back the picked action", () => {
    render();
    act(() => items()[3].click());
    expect(onPick).toHaveBeenCalledWith({ key: "gesture", gesture: "hug" });
  });

  it("focuses the first option and moves with the arrow keys, wrapping around", () => {
    render();
    expect(document.activeElement).toBe(items()[0]);
    act(() => items()[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true })));
    expect(document.activeElement).toBe(items().at(-1));
    act(() => items().at(-1)!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })));
    expect(document.activeElement).toBe(items()[0]);
  });

  it("closes on Escape or a click outside, but not a click on an option", () => {
    render();
    act(() => items()[0].dispatchEvent(new Event("pointerdown", { bubbles: true })));
    expect(onClose).not.toHaveBeenCalled();
    act(() => document.body.dispatchEvent(new Event("pointerdown", { bubbles: true })));
    act(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

describe("fitShift", () => {
  const view = { width: 1000, height: 800 };
  it("leaves a ring that fits where it is", () => {
    expect(fitShift({ left: 100, top: 100, right: 400, bottom: 300 }, view)).toEqual({ dx: 0, dy: 0 });
  });

  it("slides a ring off the right or bottom edge back in", () => {
    expect(fitShift({ left: 800, top: 650, right: 1100, bottom: 850 }, view)).toEqual({ dx: -108, dy: -58 });
  });

  it("slides a ring off the left or top edge back in", () => {
    expect(fitShift({ left: -50, top: -20, right: 250, bottom: 180 }, view)).toEqual({ dx: 58, dy: 28 });
  });

  it("centers a ring wider than the window", () => {
    expect(fitShift({ left: -100, top: 0, right: 1200, bottom: 200 }, view).dx).toBe(-50);
  });
});
