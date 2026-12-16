// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { StaffingPlanSubtitle } from "../StaffingPlanCard";
import type { StaffingPlan } from "~/projects/lib/staffing-plan";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLDivElement;

const plan: StaffingPlan = {
  spots: [
    { domainId: "ios", name: "iOS", slots: 2 },
    { domainId: "pm", name: "PM", slots: 1 },
  ],
  total: 3,
  pi: "Ada Lovelace",
  funding: { type: "DALI_PTAEO", feeCents: 800_000 },
  note: "Hardware heavy",
};

async function mount(p: StaffingPlan | undefined, onParentDown = vi.fn()) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(
      createElement(
        "div",
        { onPointerDown: onParentDown, onMouseDown: onParentDown },
        createElement(StaffingPlanSubtitle, {
          projectName: "Alpha",
          assignedCount: 1,
          assignedByDomain: new Map([["ios", 1]]),
          plan: p,
        }),
      ),
    );
  });
  return onParentDown;
}

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
});

const trigger = () => [...container.querySelectorAll("button")].find((b) => /planned|Planning/.test(b.textContent ?? ""));

describe("StaffingPlanSubtitle", () => {
  it("shows only the assigned count when Planning has nothing for the project", async () => {
    await mount(undefined);
    expect(container.textContent).toBe("1 assigned");
    expect(trigger()).toBeUndefined();
  });

  it("opens the plan on click: spots against assignments, team size, PI, funding and note", async () => {
    await mount(plan);
    expect(container.textContent).toContain("1 assigned ·");
    expect(trigger()!.textContent).toBe("3 planned");
    await act(async () => trigger()!.click());
    const text = document.body.textContent ?? "";
    expect(text).toContain("Planned for this term");
    expect(text).toContain("iOS1 of 2");
    expect(text).toContain("PM0 of 1");
    expect(text).toContain("Team size3");
    expect(text).toContain("PIAda Lovelace");
    expect(text).toContain("FundingDALI PTAEO · $8,000");
    expect(text).toContain("Hardware heavy");
  });

  it("keeps a press on the trigger from starting a column drag", async () => {
    const parent = await mount(plan);
    await act(async () => {
      trigger()!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
      trigger()!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    });
    expect(parent).not.toHaveBeenCalled();
  });

  it("keeps the possible hires count before the plan", async () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root.render(
        createElement(StaffingPlanSubtitle, {
          projectName: "Alpha",
          assignedCount: 2,
          possibleHires: 1,
          assignedByDomain: new Map(),
          plan,
        }),
      );
    });
    expect(container.textContent).toBe("2 assigned · 1 possible hire ·3 planned");
  });

  it("labels a plan with no spots and leaves out what wasn't set", async () => {
    await mount({ spots: [], total: 0, pi: null, funding: null, note: "Waiting on the partner" });
    expect(trigger()!.textContent).toBe("Planning");
    await act(async () => trigger()!.click());
    const text = document.body.textContent ?? "";
    expect(text).toContain("No spots planned.");
    expect(text).not.toContain("Funding");
    expect(text).not.toContain("PI");
  });
});
