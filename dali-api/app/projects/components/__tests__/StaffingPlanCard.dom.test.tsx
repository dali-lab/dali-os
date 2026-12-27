// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { renderDom, click } from "~/test-utils/render";
import type { StaffingPlan } from "~/projects/lib/staffing-plan";
import { StaffingPlanCount } from "../StaffingPlanCard";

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

const mount = (p: StaffingPlan | undefined) =>
  renderDom(
    <StaffingPlanCount projectName="Alpha" assignedCount={1} assignedByDomain={new Map([["ios", 1]])} plan={p} />,
  ).container;

describe("StaffingPlanCount", () => {
  it("is plain text when Planning has nothing for the project", () => {
    const container = mount(undefined);
    expect(container.textContent).toBe("1 placed");
    expect(container.querySelector("button")).toBeNull();
  });

  it("opens the plan: spots against placements, team size, PI, funding and note", () => {
    const trigger = mount(plan).querySelector("button")!;
    expect(trigger.textContent).toBe("1 of 3");
    expect(trigger.getAttribute("aria-label")).toBe("1 of 3 placed on Alpha, see the plan");
    click(trigger);
    const text = document.body.textContent ?? "";
    expect(text).toContain("Planned for this term");
    expect(text).toContain("iOS1 of 2");
    expect(text).toContain("PM0 of 1");
    expect(text).toContain("Team size3");
    expect(text).toContain("PIAda Lovelace");
    expect(text).toContain("FundingDALI PTAEO · $8,000");
    expect(text).toContain("Hardware heavy");
  });

  it("counts people when the plan has no spots, and leaves out what wasn't set", () => {
    const trigger = mount({ spots: [], total: 0, pi: null, funding: null, note: "Waiting on the partner" }).querySelector("button")!;
    expect(trigger.textContent).toBe("1 placed");
    click(trigger);
    const text = document.body.textContent ?? "";
    expect(text).toContain("No spots planned.");
    expect(text).not.toContain("Funding");
    expect(text).not.toContain("PI");
  });
});
