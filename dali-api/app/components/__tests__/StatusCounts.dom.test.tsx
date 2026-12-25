// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { StatusCounts, type StatusCount } from "~/components/StatusCounts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const COUNTS: StatusCount[] = [
  { value: "Submitted", label: "In review", dot: "waiting", count: 4 },
  { value: "Paid", label: "Paid", dot: "done", count: 0 },
];

let root: Root;
let container: HTMLDivElement;

function mount(value: string | null, onChange = vi.fn(), total?: number) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(<StatusCounts counts={COUNTS} value={value} onChange={onChange} total={total} />));
  return { onChange, chips: [...container.querySelectorAll("button")] };
}

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("StatusCounts", () => {
  it("counts everything, then each status with its dot, zero included", () => {
    const { chips } = mount(null);
    expect(chips.map((c) => c.textContent)).toEqual(["All4", "In review4", "Paid0"]);
    expect(chips.map((c) => c.querySelector("[data-meaning]")?.getAttribute("data-meaning"))).toEqual([undefined, "waiting", "done"]);
    expect(chips[2].className).toContain("text-muted-foreground");
  });

  it("takes a total of its own", () => {
    expect(mount(null, undefined, 9).chips[0].textContent).toBe("All9");
  });

  it("marks the one picked, and All when none is", () => {
    expect(mount("Submitted").chips.map((c) => c.getAttribute("aria-pressed"))).toEqual(["false", "true", "false"]);
  });

  it("picks a status, and goes back to all from All or a second press", () => {
    const first = mount(null);
    act(() => first.chips[1].click());
    expect(first.onChange).toHaveBeenLastCalledWith("Submitted");
    act(() => root.unmount());
    const second = mount("Submitted");
    act(() => second.chips[1].click());
    act(() => second.chips[0].click());
    expect(second.onChange.mock.calls).toEqual([[null], [null]]);
  });
});
