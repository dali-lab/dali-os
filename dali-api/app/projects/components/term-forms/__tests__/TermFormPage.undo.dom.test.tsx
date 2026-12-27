// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createMemoryRouter, RouterProvider, useLoaderData } from "react-router";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const toast = Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn() });
vi.mock("~/components/ui/toast", () => ({ useToast: () => toast }));
vi.mock("~/components/ui/dialog", () => ({ useDialog: () => ({ confirm: async () => true }), useConfirmSubmit: () => () => () => undefined }));
vi.mock("~/components/shell/page-bar-slot", () => ({
  usePageBarSlot: () => null,
  PageBarPortal: () => null,
  PageBarMenuItems: () => null,
}));
vi.mock("~/projects/components/StaffingBoardPage", () => ({
  StaffingBoardPage: ({ label }: { label: string }) => createElement("div", { "data-testid": "board" }, `${label} board`),
}));

import { TermFormPage, type TermFormPageData } from "~/projects/components/term-forms/TermFormPage";
import { skipClientOnlySearchChange } from "~/lib/should-revalidate";

let undone = false;

const makeData = (): TermFormPageData => {
  const open = !undone;
  return {
    slot: "intent-to-work",
    row: {
      slot: "intent-to-work",
      label: "Intent to Work",
      term: { id: "t27w", code: "27W" },
      nextTermMissing: false,
      termStarted: false,
      state: open ? "open" : "not-open",
      stillOpen: false,
      tooLate: false,
      collecting: open,
      binding: open
        ? {
            bindingId: "b1", cycleId: "c1", formId: "f1", formName: "Winter intent form", published: true, publicToken: "tok",
            opensAt: null, closesAt: null, openedAt: "2026-11-01T12:00:00.000Z", closedAt: null, hasMapping: true, otherBidFormIds: [],
          }
        : null,
      counts: open ? { responded: 0, expected: 3, missing: 3, missingUserIds: ["u2"], levelUp: null } : null,
    },
    picker: { upcoming: null, collected: [] },
    canManage: true,
    board: open ? { gate: "ok", cycle: { id: "c1" }, binding: { gateAudience: null } } : null,
    formMeta: { lastRemindedAt: null },
    missing: [],
    reuse: null,
    forms: [],
  } as unknown as TermFormPageData;
};

let root: Root;
let container: HTMLDivElement;
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

function Page() {
  return createElement(TermFormPage, { data: useLoaderData() as TermFormPageData });
}

describe("undo opening from the settings tab", () => {
  it("shows the form as not open afterwards", async () => {
    vi.stubGlobal("fetch", vi.fn(async (_u: string, init?: RequestInit) => {
      if ((init?.body as FormData)?.get("intent") === "undo-open") undone = true;
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }));
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    const router = createMemoryRouter(
      [
        {
          path: "/core/term-forms/:slot",
          loader: async () => {
            await new Promise((r) => setTimeout(r, 20));
            return makeData();
          },
          shouldRevalidate: (args) => skipClientOnlySearchChange(args, ["term"]),
          element: createElement(Page),
        },
      ],
      { initialEntries: ["/core/term-forms/intent-to-work?term=t27w&view=settings"] },
    );
    await act(async () => {
      root.render(createElement(RouterProvider, { router }));
      await new Promise((r) => setTimeout(r, 60));
    });
    expect(container.textContent).toContain("Undo opening");
    const btn = [...document.querySelectorAll("button")].find((b) => b.textContent === "Undo opening")!;
    await act(async () => {
      btn.click();
      await new Promise((r) => setTimeout(r, 200));
    });
    expect(undone).toBe(true);
    expect(router.state.location.search).toBe("?term=t27w");
    expect(container.textContent).toContain("isn't open for");
  });
});
