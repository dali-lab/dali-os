// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderDom } from "~/test-utils/render";

const fetcher = vi.hoisted(() => ({ state: "idle", data: undefined as unknown, load: vi.fn() }));
vi.mock("react-router", async () => ({
  ...(await vi.importActual<object>("react-router")),
  useFetcher: () => fetcher,
}));

import { PayrollBudgetPanel } from "../PayrollBudgetPanel";

const budget = {
  groups: [],
  grandTotalRevenue: 0,
  grandTotalAdjustedRevenue: 0,
  grandTotalExpense: 0,
  grandTotalPurchases: 0,
  grandTotalNet: 0,
};

describe("PayrollBudgetPanel", () => {
  beforeEach(() => {
    fetcher.state = "idle";
    fetcher.data = undefined;
  });

  it("draws the timesheet when the term has no budget lines", () => {
    fetcher.data = { ok: true, budget, termId: "t1" };
    const { container } = renderDom(<PayrollBudgetPanel term="26F" />);
    expect(container.querySelector('[data-empty-state-art="timesheet"]')).not.toBeNull();
    expect(container.textContent).toContain("No budget lines for this term yet");
  });

  it("loads as placeholder rows", () => {
    fetcher.state = "loading";
    const { container } = renderDom(<PayrollBudgetPanel term="26F" />);
    expect(container.querySelector("[aria-label='Loading budget']")).not.toBeNull();
    expect(container.querySelector("[data-empty-state-art]")).toBeNull();
  });

  it("shows an error as plain text", () => {
    fetcher.data = { ok: false, error: "Could not load the budget." };
    const { container } = renderDom(<PayrollBudgetPanel term="26F" />);
    expect(container.textContent).toContain("Could not load the budget.");
    expect(container.querySelector("[data-empty-state-art]")).toBeNull();
  });
});
