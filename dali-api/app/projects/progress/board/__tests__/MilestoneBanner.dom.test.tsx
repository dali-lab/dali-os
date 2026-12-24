// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MilestoneBanner } from "../MilestoneBanner";
import type { LabMilestone } from "../../types";

let root: Root | null = null;
let host: HTMLElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  document.body.innerHTML = "";
});

const base: LabMilestone = {
  id: "m1",
  termId: "t1",
  week: 6,
  kind: "Milestone",
  title: "Bug Hunt",
  notes: "Teams swap apps and file issues for an hour.",
  startsOn: 0,
  endsOn: 0,
};

function render(m: LabMilestone, onToggleCheck?: (id: string, done: boolean) => Promise<void>) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(<MilestoneBanner milestone={m} onToggleCheck={onToggleCheck} />));
}

const banner = () => document.querySelector<HTMLElement>('[data-testid="milestone-banner"]')!;
const boxes = () => [...banner().querySelectorAll<HTMLButtonElement>('[role="checkbox"]')];
const withList = (done: boolean[]): LabMilestone => ({
  ...base,
  checklist: done.map((v, i) => ({ id: `i${i}`, title: `Step ${i + 1}`, done: v })),
});

describe("MilestoneBanner", () => {
  it("puts the notes on their own line under the title", () => {
    render(base);
    const notes = banner().querySelector("p")!;
    expect(notes.textContent).toBe("Teams swap apps and file issues for an hour.");
    expect(banner().textContent).not.toContain("·");
    expect(banner().getAttribute("data-state")).toBe("none");
  });

  it("uses the light blue accent, not amber", () => {
    render(base);
    expect(banner().className).toContain("bg-os-accent-ink/15");
    expect(banner().className).not.toContain("amber");
  });

  it("lists the checklist with progress and an open circle until everything is ticked", () => {
    render(withList([true, false]));
    expect(boxes().map((b) => b.getAttribute("aria-checked"))).toEqual(["true", "false"]);
    expect(banner().querySelector("[data-milestone-progress]")!.textContent).toBe("1 of 2 done");
    expect(banner().getAttribute("data-state")).toBe("open");
  });

  it("turns green when every item is ticked", () => {
    render(withList([true, true]));
    expect(banner().getAttribute("data-state")).toBe("done");
    expect(banner().querySelector('svg[data-state="done"]')).not.toBeNull();
  });

  it("ticks an item right away and saves it", () => {
    const onToggle = vi.fn().mockResolvedValue(undefined);
    render(withList([false, true]), onToggle);
    act(() => boxes()[0]!.click());
    expect(onToggle).toHaveBeenCalledWith("i0", true);
    expect(boxes()[0]!.getAttribute("aria-checked")).toBe("true");
    expect(banner().getAttribute("data-state")).toBe("done");
  });

  it("puts the tick back when saving fails", async () => {
    const onToggle = vi.fn().mockRejectedValue(new Error("nope"));
    render(withList([false]), onToggle);
    await act(async () => boxes()[0]!.click());
    expect(boxes()[0]!.getAttribute("aria-checked")).toBe("false");
  });

  it("is read-only for people who can't tick", () => {
    render(withList([false]));
    expect(boxes()[0]!.disabled).toBe(true);
  });
});
