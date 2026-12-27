// @vitest-environment jsdom
import { act, createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { createRoutesStub } from "react-router";
import { renderDom } from "~/test-utils/render";

vi.mock("~/signing/routes/core.agreements", () => ({}));
vi.mock("~/signing/components/IssueTermAgreementsButton", () => ({ IssueTermAgreementsButton: (p: { label: string; variant: string }) => `${p.label}:${p.variant}` }));
vi.mock("~/components/TermPicker", () => ({ TermPicker: () => <span>term picker</span> }));

import { AgreementsConsole } from "./AgreementsConsole";

async function mount(data: Record<string, unknown>) {
  const Stub = createRoutesStub([{ path: "/", Component: AgreementsConsole as never, loader: () => data }]);
  const r = renderDom(createElement(Stub, { initialEntries: ["/"] }));
  await act(async () => {
    await new Promise((res) => setTimeout(res, 0));
  });
  return r.container;
}

const base = { agreements: [], activity: [], termId: "t1", termCode: "26W", terms: [], selected: "t1", needsCore: null };

describe("AgreementsConsole empty states", () => {
  it("pictures nothing in force, no signatures and no agreements with the seal art", async () => {
    const el = await mount(base);
    expect(el.querySelectorAll('[data-empty-state-art="page-seal"]')).toHaveLength(3);
    expect(el.textContent).toContain("Nothing in force for 26W yet");
    expect(el.textContent).toContain("Agreements published in the Drive and put in force for this term show up here.");
    expect(el.textContent).toContain("No signatures yet");
    expect(el.textContent).toContain("No agreements yet");
  });
});

const agreement = {
  id: "a1", name: "Lab agreement", audience: "Members", cadence: "PerTerm", gateScope: "App",
  draftPending: false, needsActivation: false, bindings: [] as unknown[],
};
const binding = {
  bindingId: "b1", versionNumber: 2, scopeLabel: "26W", termId: "t1", isCurrent: true, signedCount: 1, total: 4,
  outstanding: ["Mira Chen", "Theo Abernathy", "Jo Park"], lastRemindedAt: null,
};
const headers = (table: Element) => [...table.querySelectorAll("th")].map((th) => th.textContent || th.getAttribute("aria-label"));

describe("AgreementsConsole rows", () => {
  it("lists every agreement in a table whose name opens it", async () => {
    const el = await mount({ ...base, agreements: [agreement] });
    const link = el.querySelector<HTMLAnchorElement>('a[href="/documents/agreement/a1"]')!;
    expect(headers(link.closest("table")!)).toEqual(["Name", "For", "Asked", "Gate", "Status", "Open"]);
    expect(link.closest("tr")!.textContent).toBe("Lab agreementReturningPer termApp gate");
  });

  it("shows how many signed, who is left, and a reminder", async () => {
    const el = await mount({ ...base, agreements: [{ ...agreement, bindings: [binding] }] });
    const row = el.querySelector("table tbody tr")!;
    expect(row.textContent).toContain("26W");
    expect(row.textContent).toContain("v2");
    expect(row.textContent).toContain("1 of 4");
    expect(row.textContent).toContain("3 still to sign");
    expect(row.textContent).toContain("Theo Abernathy");
    expect(row.querySelector("button")!.textContent).toBe("Remind");
  });

  it("names a hiring cycle by its code and shows a plain count when the audience isn't a list", async () => {
    const hiring = { ...binding, scopeLabel: "Fall 2026", termId: null, total: null, signedCount: 5, outstanding: [] };
    const el = await mount({ ...base, agreements: [{ ...agreement, bindings: [hiring] }] });
    const row = el.querySelector("table tbody tr")!;
    expect(row.textContent).toBe("Lab agreementHiring 26Fv25");
    expect(row.querySelector("button")).toBeNull();
  });

  it("puts the term first and Issue all as the one filled button", async () => {
    const el = await mount({ ...base, terms: [{ id: "t1", code: "26W" }] });
    const bar = el.querySelector('[data-slot="filter-bar"]')!;
    expect(bar.firstElementChild!.textContent).toBe("term picker");
    expect(bar.textContent).toBe("term picker Open in DriveIssue all for 26W:primary");
    expect(bar.querySelector("a")!.getAttribute("href")).toBe("/drive?scope=core&type=agreement");
  });
});
