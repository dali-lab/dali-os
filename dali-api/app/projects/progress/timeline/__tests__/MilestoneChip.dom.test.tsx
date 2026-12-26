// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MilestoneChip } from "../MilestoneChip";
import type { TimelineMilestone } from "../sources";

let root: Root | null = null;
let host: HTMLElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  document.body.innerHTML = "";
});

function milestone(done: boolean[], over: Partial<TimelineMilestone> = {}): TimelineMilestone {
  const checklist = done.map((v, i) => ({ id: `i${i}`, title: `Step ${i + 1}`, done: v }));
  const state = checklist.length === 0 ? "none" : done.every(Boolean) ? "done" : "open";
  return {
    id: "m1",
    title: "Bug hunt",
    due: null,
    more: 0,
    columnKey: "26S:6",
    state,
    entries: [{ id: "m1", title: "Bug hunt", checklist }],
    hover: { kind: "milestone", kicker: "", title: "Bug hunt", dates: "", notes: null },
    ...over,
  };
}

function render(m: TimelineMilestone, onToggleCheck?: (id: string, done: boolean) => void) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(<MilestoneChip milestone={m} style={{}} compact={false} onToggleCheck={onToggleCheck} />));
  return host;
}

const icon = () => document.querySelector<SVGElement>("[data-milestone] svg[data-state]")!;
const open = () => act(() => document.querySelector<HTMLElement>("button[data-milestone]")!.click());
const boxes = () => [...document.querySelectorAll<HTMLButtonElement>('[data-milestone-checklist] [role="checkbox"]')];
const checked = (b: HTMLElement) => b.getAttribute("aria-checked") === "true";

describe("MilestoneChip", () => {
  it("shows an empty circle and no checklist for a plain milestone", () => {
    render(milestone([]));
    expect(icon().getAttribute("data-state")).toBe("none");
    expect(icon().getAttribute("class")).toContain("lucide-circle ");
    expect(icon().getAttribute("class")).toContain("text-muted-foreground");
    expect(document.querySelector("button[data-milestone]")).toBeNull();
  });

  it("shows no check mark while any item is open", () => {
    render(milestone([false, false]));
    expect(icon().getAttribute("class")).not.toContain("lucide-circle-check");
    act(() => root!.unmount());
    render(milestone([true, false]));
    expect(icon().getAttribute("class")).not.toContain("lucide-circle-check");
    expect(icon().getAttribute("class")).not.toContain("text-os-green");
    expect(document.querySelector("[data-milestone-due]")!.textContent).toBe("1 of 2 done");
  });

  it("turns green once every item is ticked", () => {
    render(milestone([true, true], { due: "Due Dec 4" }));
    expect(icon().getAttribute("class")).toContain("lucide-circle-check");
    expect(icon().getAttribute("class")).toContain("text-os-green");
    expect(document.querySelector("[data-milestone-due]")!.textContent).toBe("Due Dec 4 · 2 of 2 done");
    expect(document.querySelector("[data-milestone-due]")!.className).toContain("truncate");
  });

  it("opens the checklist and ticks items for the team", () => {
    const onToggle = vi.fn();
    render(milestone([true, false]), onToggle);
    open();
    expect(boxes().map(checked)).toEqual([true, false]);
    expect(boxes()[0]!.querySelector("svg")!.getAttribute("class")).toContain("lucide-circle-check");
    expect(boxes()[1]!.querySelector("svg")!.getAttribute("class")).not.toContain("lucide-circle-check");
    expect(boxes().every((b) => !b.disabled)).toBe(true);
    act(() => boxes()[1]!.click());
    expect(onToggle).toHaveBeenCalledWith("i1", true);
    act(() => boxes()[0]!.click());
    expect(onToggle).toHaveBeenLastCalledWith("i0", false);
  });

  it("shows the checklist read-only when the viewer can't tick", () => {
    render(milestone([false]));
    open();
    expect(boxes()).toHaveLength(1);
    expect(boxes()[0]!.disabled).toBe(true);
    expect(document.querySelector("[data-milestone-checklist]")!.textContent).not.toContain("Tick each item");
  });

  it("lists each milestone's checklist in a busy week", () => {
    render(
      milestone([false], {
        more: 1,
        entries: [
          { id: "m1", title: "Bug hunt", checklist: [{ id: "a", title: "File issues", done: false }] },
          { id: "m2", title: "Demo day", checklist: [{ id: "b", title: "Book room", done: true }] },
        ],
      }),
      vi.fn(),
    );
    open();
    const text = document.querySelector("[data-milestone-checklist]")!.textContent;
    expect(text).toContain("Bug hunt");
    expect(text).toContain("Demo day");
    expect(boxes()).toHaveLength(2);
  });
});
