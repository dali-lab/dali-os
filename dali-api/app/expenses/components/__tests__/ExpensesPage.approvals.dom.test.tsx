// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createRoutesStub } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ExpensesLoaderData } from "../../routes/page.server";
import { row } from "./fixtures";

vi.mock("../../routes/page.server", () => ({}));
vi.mock("~/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn() }) }));
vi.mock("../ExpenseCard", () => ({ ExpenseCard: () => null }));

import { ExpensesPage } from "../ExpensesPage";

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const show = (rows: ExpensesLoaderData["rows"]) => {
  const data = {
    surface: "review",
    tab: "approvals",
    tabs: { approvals: true, all: true, cards: true },
    rows,
    expense: null,
    charge: null,
    fileableCards: [],
    allCards: [],
    categories: [],
    terms: [],
  } as unknown as ExpensesLoaderData;
  const Stub = createRoutesStub([{ path: "/", Component: () => <ExpensesPage data={data} /> }]);
  act(() => root.render(<Stub />));
};

describe("expense approvals", () => {
  it("shows one empty state and no detail panel when nothing waits", () => {
    show([]);
    expect(host.textContent).toContain("Nothing is waiting on you");
    expect(host.textContent).not.toContain("Pick an expense to review.");
    expect(host.querySelector('[aria-label="In review"]')).toBeNull();
  });

  it("shows the queue beside the detail panel once there is something to review", () => {
    show([row()]);
    expect(host.querySelector('[aria-label="In review"]')).not.toBeNull();
    expect(host.textContent).toContain("Pick an expense to review.");
    expect(host.textContent).not.toContain("Nothing is waiting on you");
  });
});
