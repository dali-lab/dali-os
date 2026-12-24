// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { WeekBanner } from "../taskboard/WeekBanner";
import type { ThisWeek } from "~/core/lib/this-week.server";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const week: ThisWeek = {
  termCode: "26S",
  week: 6,
  startsOnMs: Date.UTC(2026, 11, 14),
  endsOnMs: Date.UTC(2026, 11, 20),
  milestones: [{ id: "m1", title: "Demo day" }],
};

let host: HTMLDivElement;
let unmount: () => void;

function render(thisWeek: ThisWeek | null) {
  host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  unmount = () => root.unmount();
  act(() =>
    root.render(
      <MemoryRouter>
        <WeekBanner thisWeek={thisWeek} />
      </MemoryRouter>,
    ),
  );
}

afterEach(() => {
  act(() => unmount());
  host.remove();
});

describe("WeekBanner", () => {
  it("shows the week, its dates and its milestones", () => {
    render(week);
    expect(host.querySelector("header p.text-\\[32px\\]")!.textContent).toBe("Week 6 · Dec 14 – Dec 20");
    expect(host.textContent).toContain("26S");
    expect(host.textContent).not.toContain("Taskboard");
    expect(host.querySelector("li")!.textContent).toBe("Demo day");
    expect(host.querySelector("a")!.getAttribute("href")).toBe("/core/milestones");
  });

  it("says when the week has no milestone", () => {
    render({ ...week, milestones: [] });
    expect(host.textContent).toContain("No milestone set for this week.");
  });

  it("says so outside the term weeks", () => {
    render(null);
    expect(host.querySelector("header p.text-\\[32px\\]")!.textContent).toBe("Outside the term weeks");
  });
});
