// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import { click, renderDom } from "~/test-utils/render";
import { AllExpensesFilters, expenseFilterChanges, expenseFilterState } from "../AllExpensesFilters";

const cards = [{ id: "c1", nickname: "Design", last4: "4242" }] as never[];
const categories = [{ id: "cat1", label: "Food" }] as never[];
const terms = [{ id: "t1", code: "26F", isCurrent: true }, { id: "t0", code: "26X" }];
const counts = { DRAFT: 0, SUBMITTED: 4, RETURNED: 2, APPROVED: 3, PAID: 3 };

function mount(query: string) {
  const onChange = vi.fn();
  const { container } = renderDom(
    <MemoryRouter>
      <AllExpensesFilters params={new URLSearchParams(query)} onChange={onChange} cards={cards} categories={categories} terms={terms} counts={counts} />
    </MemoryRouter>,
  );
  return { container, onChange };
}

const byText = (sel: string, text: string) =>
  Array.from(document.querySelectorAll<HTMLElement>(sel)).find((e) => e.textContent?.trim().startsWith(text))!;

describe("AllExpensesFilters", () => {
  it("counts each status in the order people work through them, zeros included", () => {
    const chips = [...mount("").container.querySelectorAll("[role=group][aria-label=Status] button")];
    expect(chips.map((c) => c.textContent)).toEqual(["All12", "In review4", "Needs changes2", "Approved3", "Paid3", "Draft0"]);
    expect(chips.map((c) => c.getAttribute("aria-pressed"))).toEqual(["true", "false", "false", "false", "false", "false"]);
  });

  it("picks one status from the chips, and All clears it", () => {
    const { container, onChange } = mount("status=SUBMITTED");
    const chip = (label: string) => [...container.querySelectorAll<HTMLElement>("[role=group] button")].find((c) => c.textContent!.startsWith(label))!;
    click(chip("Approved"));
    click(chip("All"));
    expect(onChange.mock.calls).toEqual([[{ status: "APPROVED" }], [{ status: null }]]);
  });

  it("keeps Status and Term out of the Filter menu", () => {
    const { container } = mount("");
    click([...container.querySelectorAll("button")].find((b) => b.textContent!.startsWith("Filter"))!);
    expect([...document.querySelectorAll("[data-column]")].map((c) => c.textContent)).toEqual(["Card", "Category", "Purchased", "Needs attention"]);
  });

  it("shows a day that isn't one as it came instead of failing", () => {
    expect(mount("from=nope").container.textContent).toContain("From nope");
  });

  it("puts the term first, and All terms takes it out of the address", () => {
    const { container, onChange } = mount("termId=t1");
    const picker = container.querySelector<HTMLElement>('[data-slot="filter-bar"]')!.querySelector<HTMLElement>("button")!;
    expect(picker.textContent).toContain("26F (current)");
    click(picker);
    click(byText("[role='option']", "All terms"));
    expect(onChange).toHaveBeenCalledExactlyOnceWith({ termId: null });
  });
});

describe("expenseFilterState", () => {
  it("turns the params into one filter per column", () => {
    expect(expenseFilterState(new URLSearchParams("status=DRAFT,PAID&cardId=c1&termId=t1&noReceipt=1"))).toEqual([
      { columnKey: "card", values: ["c1"] },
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
  it("adds a category without touching the status, the term or other params", () => {
    const params = new URLSearchParams("status=RETURNED&termId=t1&cardId=c1");
    const next = [
      { columnKey: "category", values: ["cat1"] },
      { columnKey: "card", values: ["c1"] },
    ];
    expect(expenseFilterChanges(next, params)).toEqual({ categoryId: "cat1" });
  });

  it("keeps the newest pick for a single-value column", () => {
    expect(expenseFilterChanges([{ columnKey: "category", values: ["cat1", "cat2"] }], new URLSearchParams("categoryId=cat1"))).toEqual({
      categoryId: "cat2",
    });
  });

  it("clears a param when its column is removed", () => {
    expect(expenseFilterChanges([], new URLSearchParams("cardId=c1&outstanding=1"))).toEqual({ cardId: null, outstanding: null });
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
    const { container } = mount("cardId=c1&noReceipt=1");
    expect(container.querySelector("button[aria-label^='Card: Design ··4242']")).not.toBeNull();
    expect(container.querySelector("button[aria-label^='Needs attention: No receipt']")).not.toBeNull();
  });

  it("changes only the picked column", () => {
    const { container, onChange } = mount("status=RETURNED");
    click([...container.querySelectorAll("button")].find((b) => b.textContent!.startsWith("Filter"))!);
    click(byText("[data-column]", "Category"));
    click(byText("[role='option']", "Food"));
    expect(onChange).toHaveBeenCalledExactlyOnceWith({ categoryId: "cat1" });
  });

  it("keeps the export links carrying the current filters", () => {
    const { container } = mount("status=PAID&q=amtrak");
    const csv = Array.from(container.querySelectorAll("a")).find((a) => a.textContent?.includes("Export CSV"))!;
    expect(csv.getAttribute("href")).toBe("/expenses/export?format=csv&scope=all&q=amtrak&status=PAID");
  });
});
