// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { click, renderDom } from "~/test-utils/render";
import { ExpenseQueue, ExpenseTable } from "../ExpenseList";
import { row } from "./fixtures";

const rows = [
  row({ id: "e1", merchant: "Amtrak", purpose: "Partner visit", submitterName: "Mira Chen", categoryLabel: "Travel", paidWith: "OWN_CARD", cardLabel: null, status: "RETURNED", purchasedAt: "2026-12-23", totalCents: 7470 }),
  row({ id: "e2", merchant: null, noReceipt: true, resubmitted: true, status: "SUBMITTED", totalCents: null }),
];
const headers = (el: Element) => [...el.querySelectorAll("th")].map((th) => th.textContent);

describe("ExpenseTable", () => {
  it("puts every fact in its own column", () => {
    const { container } = renderDom(<ExpenseTable rows={rows} onOpen={vi.fn()} showFiler empty={null} />);
    expect(headers(container)).toEqual(["Expense", "Filed by", "Category", "Paid with", "Status", "Bought", "Amount"]);
    const cells = [...container.querySelectorAll("tbody tr")[0]!.querySelectorAll("td")].map((td) => td.textContent);
    expect(cells.slice(1)).toEqual(["Mira Chen", "Travel", "Personal card", "Needs changes", "Dec 23", "$74.70"]);
  });

  it("leaves out who filed it on your own list", () => {
    const { container } = renderDom(<ExpenseTable rows={rows} onOpen={vi.fn()} empty={null} />);
    expect(headers(container)).not.toContain("Filed by");
  });

  it("repeats the status under the name on a phone, where its column is hidden", () => {
    const { container } = renderDom(<ExpenseTable rows={rows} onOpen={vi.fn()} showFiler empty={null} />);
    const under = container.querySelector("tbody td .md\\:hidden")!;
    expect(under.textContent).toBe("Needs changesMira ChenDec 23");
  });

  it("says when an expense has no receipt or came back again", () => {
    const { container } = renderDom(<ExpenseTable rows={[rows[1]!]} onOpen={vi.fn()} empty={null} />);
    expect(container.textContent).toContain("Untitled expense");
    expect(container.textContent).toContain("Resubmitted");
    expect(container.textContent).toContain("No receipt");
  });

  it("opens the expense from its name", () => {
    const onOpen = vi.fn();
    const { container } = renderDom(<ExpenseTable rows={rows} onOpen={onOpen} empty={null} />);
    click(container.querySelector("tbody button")!);
    expect(onOpen).toHaveBeenCalledExactlyOnceWith("e1");
  });
});

describe("ExpenseQueue", () => {
  it("marks the expense being reviewed", () => {
    const { container } = renderDom(<ExpenseQueue rows={rows} onOpen={vi.fn()} selectedId="e2" empty={null} />);
    expect([...container.querySelectorAll("button")].map((b) => b.getAttribute("aria-current"))).toEqual(["false", "true"]);
    expect(container.textContent).toContain("Mira Chen, Dec 23");
  });
});
