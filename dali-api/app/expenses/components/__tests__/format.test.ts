import { describe, expect, it, vi } from "vitest";
import { cardLabel, dayInputValue, formatDay, paidWithLabel, statusPill } from "../format";
import { TAB_LABELS, allPageSummary, expenseStats, filterRows, nextInQueue, pageHref } from "../page-model";
import { exportHref } from "../export-link";
import { row } from "./fixtures";

vi.setSystemTime(new Date("2026-12-10T16:00:00Z"));

describe("statusPill", () => {
  it.each([
    ["DRAFT", "OWN_CARD", false, "Draft"],
    ["SUBMITTED", "OWN_CARD", false, "In review"],
    ["RETURNED", "OWN_CARD", false, "Needs changes"],
    ["PAID", "OWN_CARD", false, "Paid"],
    ["APPROVED", "OWN_CARD", false, "Approved"],
    ["SUBMITTED", "STAFF_CARD", false, "In review"],
    ["APPROVED", "STAFF_CARD", false, "Reviewed"],
    ["APPROVED", "STAFF_CARD", true, "Matched"],
  ] as const)("%s on %s (matched %s) reads %s", (status, paidWith, matched, label) => {
    expect(statusPill({ status, paidWith, matched }).label).toBe(label);
  });
});

describe("dates and labels", () => {
  it("formats a day without shifting time zones", () => {
    expect(formatDay("2026-11-17")).toBe("Nov 17");
    expect(formatDay(new Date("2026-01-01T00:00:00Z"))).toBe("Jan 1, 2026");
  });
  it("handles missing and bad dates", () => {
    expect(formatDay(null)).toBe("No date");
    expect(formatDay("soon")).toBe("No date");
    expect(dayInputValue(null)).toBe("");
    expect(dayInputValue("2026-11-17T00:00:00.000Z")).toBe("2026-11-17");
  });
  it("labels cards and payment", () => {
    expect(cardLabel({ nickname: "Programs Visa", last4: "4821" })).toBe("Programs Visa ··4821");
    expect(paidWithLabel("OWN_CARD", null)).toBe("Personal card");
    expect(paidWithLabel("STAFF_CARD", { nickname: "P", last4: "1" })).toBe("P ··1");
    expect(paidWithLabel(null, null)).toBe("Not chosen");
  });
});

describe("page model", () => {
  it("labels the tabs in order", () => {
    expect(Object.keys(TAB_LABELS)).toEqual(["yours", "approvals", "all", "cards"]);
  });
  it("picks the next expense still waiting, skipping the open one", () => {
    const rows = [row({ id: "open", status: "SUBMITTED" }), row({ id: "done", status: "RETURNED" }), row({ id: "next", status: "SUBMITTED" })];
    expect(nextInQueue(rows, "open")).toBe("next");
    expect(nextInQueue([row({ id: "open", status: "SUBMITTED" })], "open")).toBeNull();
  });
  it("filters by how it was paid", () => {
    const rows = [row({ id: "a", paidWith: "OWN_CARD" }), row({ id: "b", paidWith: "STAFF_CARD" })];
    expect(filterRows(rows, "all")).toHaveLength(2);
    expect(filterRows(rows, "STAFF_CARD").map((r) => r.id)).toEqual(["b"]);
  });
  it("counts waiting expenses and what is owed on personal cards", () => {
    const stats = expenseStats([
      row({ status: "SUBMITTED" }),
      row({ status: "APPROVED", paidWith: "OWN_CARD", totalCents: 1000 }),
      row({ status: "APPROVED", paidWith: "OWN_CARD", totalCents: 250 }),
      row({ status: "APPROVED", paidWith: "STAFF_CARD", totalCents: 9999 }),
      row({ status: "PAID", paidWith: "OWN_CARD", totalCents: 5000 }),
    ]);
    expect(stats).toEqual({ waiting: 1, owedCents: 1250 });
  });
});

describe("all expenses paging", () => {
  it("says which expenses are on the page out of the total", () => {
    expect(allPageSummary({ page: 1, pageSize: 50, total: 136 }, 50)).toBe("1-50 of 136 expenses");
    expect(allPageSummary({ page: 3, pageSize: 50, total: 136 }, 36)).toBe("101-136 of 136 expenses");
    expect(allPageSummary({ page: 1, pageSize: 50, total: 1 }, 1)).toBe("1-1 of 1 expense");
  });
  it("falls back to the total past the last page, and says nothing with no matches", () => {
    expect(allPageSummary({ page: 9, pageSize: 50, total: 136 }, 0)).toBe("136 expenses");
    expect(allPageSummary({ page: 1, pageSize: 50, total: 0 }, 0)).toBe("");
  });
  it("keeps the filters, drops the open expense, and leaves page 1 out of the URL", () => {
    const params = new URLSearchParams("tab=all&status=PAID&expense=e1&page=2");
    expect(pageHref(params, 3)).toBe("?tab=all&status=PAID&page=3");
    expect(pageHref(params, 1)).toBe("?tab=all&status=PAID");
  });
});

describe("exportHref", () => {
  it("carries only the filters that are set", () => {
    const href = exportHref("csv", "all", new URLSearchParams("tab=all&status=APPROVED&cardId=k1&junk=1&expense=e1"));
    const url = new URL(href, "https://os.example");
    expect(url.pathname).toBe("/expenses/export");
    expect(Object.fromEntries(url.searchParams)).toEqual({ format: "csv", scope: "all", status: "APPROVED", cardId: "k1" });
  });
  it("builds the pdf link", () => {
    expect(exportHref("pdf", "all", new URLSearchParams())).toBe("/expenses/export?format=pdf&scope=all");
  });
});
