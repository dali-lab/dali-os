// @vitest-environment jsdom
import { act } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { click, renderDom, typeInto } from "~/test-utils/render";

vi.mock("~/expenses/routes/page.server", () => ({}));
vi.mock("~/components/ui/toast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn() }) }));
vi.mock("~/expenses/components/ExpenseCard", () => ({ ExpenseCard: () => null }));

import { ExpensesPage } from "~/expenses/components/ExpensesPage";

const LOADER_MS = 500;
const data = {
  surface: "review", tab: "all", tabs: { approvals: true, all: true, cards: true }, rows: [], expense: null, charge: null,
  fileableCards: [], allCards: [{ id: "c1", nickname: "Design", last4: "4242" }], categories: [{ id: "cat1", label: "Food" }],
  terms: [], statusCounts: { DRAFT: 0, SUBMITTED: 0, RETURNED: 0, APPROVED: 0, PAID: 0 }, allPage: null,
} as never;

const wait = (ms: number) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));

async function open(url: string) {
  let first = true;
  const router = createMemoryRouter(
    [
      {
        path: "/",
        loader: async () => {
          if (!first) await new Promise((r) => setTimeout(r, LOADER_MS));
          first = false;
          return null;
        },
        Component: () => <ExpensesPage data={data} />,
      },
    ],
    { initialEntries: [url] },
  );
  renderDom(<RouterProvider router={router} />);
  await wait(20);
  return router;
}
const button = (start: string) => [...document.querySelectorAll("button")].find((b) => b.textContent!.trim().startsWith(start))!;
const search = () => document.querySelector<HTMLInputElement>('input[placeholder="Search expenses"]')!;

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});

describe("All expenses filters while the page is loading", () => {
  it("clears the search and the card together", async () => {
    const router = await open("/?tab=all&q=amtrak&cardId=c1");
    click(button("Clear"));
    await wait(LOADER_MS * 3);
    expect(router.state.location.search).toBe("?tab=all");
  });

  it("keeps the search when a status is picked before it has loaded", async () => {
    const router = await open("/?tab=all");
    typeInto(search(), "amtrak");
    await wait(400);
    click(button("Approved"));
    await wait(LOADER_MS * 3);
    const params = new URLSearchParams(router.state.location.search);
    expect([params.get("q"), params.get("status"), search().value]).toEqual(["amtrak", "APPROVED", "amtrak"]);
  });
});
