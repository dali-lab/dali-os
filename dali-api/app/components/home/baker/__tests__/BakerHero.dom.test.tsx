// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import BakerHero from "../BakerHero";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLDivElement | null = null;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  vi.useRealTimers();
});

async function mount(iso: string) {
  vi.setSystemTime(new Date(iso));
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root!.render(createElement(BakerHero, { now: Date.now(), greeting: "Good afternoon, Ada", detail: "Week 8 of 26F" }));
  });
  return host;
}

const nightOpacity = (el: HTMLElement) => Number(el.querySelector<SVGElement>(".baker-night")!.style.opacity);
const rotations = (el: HTMLElement) =>
  [...el.querySelectorAll(".baker-hands line")].map((l) => l.getAttribute("transform"));

describe("BakerHero", () => {
  it("shows the day art with Hanover's time on the clock and in the overline", async () => {
    const el = await mount("2026-11-11T21:10:00Z");
    expect(nightOpacity(el)).toBe(0);
    expect(el.querySelector(".baker-hero")!.hasAttribute("data-night")).toBe(false);
    expect(rotations(el)).toEqual(["rotate(125)", "rotate(60)", "rotate(125)", "rotate(60)"]);
    expect(el.textContent).toContain("Hanover · Wednesday 4:10 PM");
    expect(el.textContent).toContain("Good afternoon, Ada");
    expect(el.textContent).toContain("Week 8 of 26F");
  });

  it("fades to the night art and turns the hands as the clock runs", async () => {
    const el = await mount("2026-11-11T21:10:00Z");
    await act(async () => {
      vi.setSystemTime(new Date("2026-11-11T23:30:00Z"));
      vi.advanceTimersByTime(30_000);
    });
    expect(nightOpacity(el)).toBe(1);
    expect(rotations(el)).toEqual(["rotate(195)", "rotate(180)", "rotate(195)", "rotate(180)"]);
    expect(el.querySelector(".baker-hero")!.hasAttribute("data-night")).toBe(true);
    expect(el.textContent).toContain("6:30 PM");
  });

  it("shows both arts part way through dusk", async () => {
    const el = await mount("2026-11-11T22:00:00Z");
    expect(nightOpacity(el)).toBeGreaterThan(0);
    expect(nightOpacity(el)).toBeLessThan(1);
    expect([...el.querySelectorAll("image")].map((i) => i.getAttribute("href"))).toEqual([
      expect.stringContaining("day.png"),
      expect.stringContaining("night.png"),
    ]);
  });

  it("lays its children over the art, after the greeting", async () => {
    vi.setSystemTime(new Date("2026-11-11T17:00:00Z"));
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(createElement(BakerHero, { now: Date.now(), greeting: "Hi, Ada" }, createElement("p", { id: "block" }, "Block")));
    });
    const layout = host.querySelector(".baker-layout")!;
    expect([...layout.children].map((c) => c.id || c.className)).toEqual(["baker-copy", "block"]);
    expect(host.querySelector(".baker-ground")!.contains(host.querySelector("#block"))).toBe(false);
  });
});
