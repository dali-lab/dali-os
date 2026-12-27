// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoutesStub } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { click, getButton, renderDom, typeInto } from "~/test-utils/render";
import { PayrollBudgetPanel } from "../PayrollBudgetPanel";

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});

const settle = (ms = 40) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));

const budget = (revenue: number) => {
  const row = {
    entryId: revenue ? "e1" : null,
    noteId: null,
    projectId: "p1",
    chartString: "CS",
    projectType: revenue ? "DALI PATEO" : null,
    revenue,
    adjustedRevenue: revenue,
    expense: 10,
    purchases: 0,
    net: revenue - 10,
    note: null,
    isPateo: false,
  };
  return {
    groups: [{ projectId: "p1", projectName: "DALI OS", rows: [row], totalRevenue: revenue, totalAdjustedRevenue: revenue, totalExpense: 10, totalPurchases: 0, totalNet: 0 }],
    grandTotalRevenue: revenue,
    grandTotalAdjustedRevenue: revenue,
    grandTotalExpense: 10,
    grandTotalPurchases: 0,
    grandTotalNet: 0,
  };
};

function setup({ winterDelay = 0, refuse }: { winterDelay?: number; refuse?: string } = {}) {
  const store: Record<string, number> = { t26s: 5000, t26w: 0 };
  const posts: Record<string, unknown>[] = [];
  const Page = () => {
    const [term, setTerm] = useState("t26s");
    return (
      <ToastProvider>
        <DialogProvider>
          <button onClick={() => setTerm("t26w")}>26W</button>
          <PayrollBudgetPanel term={term} />
        </DialogProvider>
      </ToastProvider>
    );
  };
  const Stub = createRoutesStub([
    { path: "/", Component: Page },
    {
      path: "/admin/payroll/budget",
      loader: async ({ request }) => {
        const termId = new URL(request.url).searchParams.get("term")!;
        if (termId === "t26w") await new Promise((r) => setTimeout(r, winterDelay));
        return { ok: true, termId, budget: budget(store[termId]) };
      },
      action: async ({ request }) => {
        const form = Object.fromEntries(await request.formData());
        posts.push(form);
        if (refuse) return Response.json({ ok: false, error: refuse }, { status: 400 });
        if (form.intent === "delete-entry") store.t26s = 0;
        if (form.intent === "upsert-revenue") store[String(form.termId)] = Number(form.revenue);
        return { ok: true };
      },
    },
  ]);
  const { container } = renderDom(<Stub initialEntries={["/"]} />);
  const box = () => container.querySelector<HTMLInputElement>("input[name=revenue]");
  return {
    container,
    posts,
    store,
    box,
    type: () => container.querySelector("[aria-label^='Project type']")?.textContent,
    async tabThrough() {
      await act(async () => {
        box()!.focus();
        box()!.blur();
      });
      await settle();
    },
    async enter(value: string) {
      act(() => box()!.focus());
      typeInto(box()!, value);
      await act(async () => box()!.blur());
      await settle();
    },
  };
}

describe("PayrollBudgetPanel editing", () => {
  it("shows the new term's revenue after a term switch, and tabbing through it writes nothing", async () => {
    const { container, box, posts, store, tabThrough } = setup();
    await settle();
    expect(box()!.value).toBe("5000.00");
    click(getButton(container, "26W"));
    await settle();
    expect(box()!.value).toBe("0.00");
    await tabThrough();
    expect(posts).toEqual([]);
    expect(store.t26w).toBe(0);
  });

  it("offers no revenue box until the picked term has loaded", async () => {
    const { container, box } = setup({ winterDelay: 120 });
    await settle();
    click(getButton(container, "26W"));
    await settle(20);
    expect(box()).toBeNull();
    expect(container.querySelector("[aria-label='Loading budget']")).not.toBeNull();
    await settle(160);
    expect(box()!.value).toBe("0.00");
  });

  it("clears the amount and type of a deleted line, and tabbing through does not bring it back", async () => {
    const { container, box, posts, type, tabThrough } = setup();
    await settle();
    expect(type()).toContain("DALI PATEO");
    click(container.querySelector('[aria-label="Delete budget line"]')!);
    await settle();
    click(getButton(document.querySelector("[role=dialog]")!, "Delete"));
    await settle();
    expect(box()!.value).toBe("0.00");
    expect(type()).not.toContain("DALI PATEO");
    await tabThrough();
    expect(posts.map((p) => p.intent)).toEqual(["delete-entry"]);
  });

  it("saves a typed amount once and shows it as stored", async () => {
    const { box, posts, enter } = setup();
    await settle();
    await enter("1200");
    expect(posts).toEqual([
      { intent: "upsert-revenue", projectId: "p1", chartString: "CS", termId: "t26s", revenue: "1200" },
    ]);
    expect(box()!.value).toBe("1200.00");
  });

  it("keeps a refused amount in the box and says why until it is retyped", async () => {
    const { container, box, enter } = setup({ refuse: "Enter an amount, such as 12000." });
    await settle();
    await enter("12k");
    expect(box()!.value).toBe("12k");
    expect(box()!.getAttribute("aria-invalid")).toBe("true");
    expect(container.querySelector("[role=alert]")?.textContent).toBe("Enter an amount, such as 12000.");
    typeInto(box()!, "12000");
    expect(container.querySelector("[role=alert]")).toBeNull();
  });

  it("keeps a refused note open and shows the error", async () => {
    const { container } = setup({ refuse: "Budget update failed" });
    await settle();
    click(container.querySelector('[aria-label="Add note for CS"]')!);
    typeInto(container.querySelector<HTMLInputElement>("input[name=note]")!, "Check with finance");
    await act(async () => getButton(container, "Save").click());
    await settle();
    expect(container.querySelector<HTMLInputElement>("input[name=note]")!.value).toBe("Check with finance");
    expect(document.querySelector("[data-toasts]")!.textContent).toContain("Budget update failed");
  });

  it("closes the note once it is saved", async () => {
    const { container } = setup();
    await settle();
    click(container.querySelector('[aria-label="Add note for CS"]')!);
    await act(async () => getButton(container, "Save").click());
    await settle();
    expect(container.querySelector("input[name=note]")).toBeNull();
  });
});
