// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { click, renderDom } from "~/test-utils/render";
import { AllExpensesFilters, expenseFilterChanges, expenseFilterState } from "../AllExpensesFilters";

const cards = [{ id: "c1", nickname: "Design", last4: "4242" }] as never[];
const categories = [{ id: "cat1", label: "Food" }] as never[];
const terms = [{ id: "t1", code: "26F" }];

function mount(query: string) {
  const onChange = vi.fn();
  const { container } = renderDom(
    <AllExpensesFilters params={new URLSearchParams(query)} onChange={onChange} cards={cards} categories={categories} terms={terms} total={12} />,
  );
  return { container, onChange };
}

const byText = (sel: string, text: string) =>
  Array.from(document.querySelectorAll<HTMLElement>(sel)).find((e) => e.textContent?.trim().startsWith(text))!;

describe("AllExpensesFilters", () => {
  it("says how many expenses match", () => {
    expect(mount("").container.textContent).toContain("12 expenses");
  });
});

describe("expenseFilterState", () => {
  it("turns the params into one filter per column", () => {
    expect(expenseFilterState(new URLSearchParams("status=DRAFT,PAID&cardId=c1&termId=t1&noReceipt=1"))).toEqual([
      { columnKey: "status", values: ["DRAFT", "PAID"] },
      { columnKey: "card", values: ["c1"] },
      { columnKey: "term", values: ["t1"] },
      { columnKey: "flag", values: ["noReceipt"] },
    ]);
  });

  it("shows the purchase dates as one range filter", () => {
    expect(expenseFilterState(new URLSearchParams("from=2026-01-01&to=2026-02-01"))).toEqual([
      { columnKey: "purchased", values: ["from:2026-01-01", "to:2026-02-01"] },
    ]);
  });

  it("ignores params that aren't filters", () => {
    expect(expenseFilterState(new URLSearchParams("tab=all&expense=e1"))).toEqual([]);
  });
});

describe("expenseFilterChanges", () => {
  it("adds a status without touching other params", () => {
    const params = new URLSearchParams("status=RETURNED&cardId=c1");
    const next = [
      { columnKey: "status", values: ["RETURNED", "PAID"] },
      { columnKey: "card", values: ["c1"] },
    ];
    expect(expenseFilterChanges(next, params)).toEqual({ status: "RETURNED,PAID" });
  });

  it("keeps the newest pick for a single-value column", () => {
    expect(expenseFilterChanges([{ columnKey: "category", values: ["cat1", "cat2"] }], new URLSearchParams("categoryId=cat1"))).toEqual({
      categoryId: "cat2",
    });
  });

  it("clears a param when its column is removed", () => {
    expect(expenseFilterChanges([], new URLSearchParams("termId=t1&outstanding=1"))).toEqual({ termId: null, outstanding: null });
  });

  it("sets and clears the date bounds from the range filter", () => {
    expect(expenseFilterChanges([{ columnKey: "purchased", values: ["from:2026-03-01"] }], new URLSearchParams("from=2026-01-01&to=2026-02-01"))).toEqual({
      from: "2026-03-01",
      to: null,
    });
  });

  it("turns flags on and off", () => {
    expect(expenseFilterChanges([{ columnKey: "flag", values: ["noReceipt", "outstanding"] }], new URLSearchParams("noReceipt=1"))).toEqual({
      outstanding: "1",
    });
  });
});

describe("AllExpensesFilters", () => {
  it("shows each active filter as a pill", () => {
    const { container } = mount("status=RETURNED&termId=t1");
    expect(container.querySelector("button[aria-label^='Status: Needs changes']")).not.toBeNull();
    expect(container.querySelector("button[aria-label^='Term: 26F']")).not.toBeNull();
  });

  it("changes only the picked column", () => {
    const { container, onChange } = mount("status=RETURNED");
    click(container.querySelector("button[aria-haspopup='dialog']")!);
    click(byText("[data-column]", "Category"));
    click(byText("[role='option']", "Food"));
    expect(onChange).toHaveBeenCalledExactlyOnceWith({ categoryId: "cat1" });
  });

  it("keeps the export links carrying the current filters", () => {
    const { container } = mount("status=PAID");
    const csv = Array.from(container.querySelectorAll("a")).find((a) => a.textContent?.includes("Export CSV"))!;
    expect(csv.getAttribute("href")).toContain("status=PAID");
  });
});
