// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createMemoryRouter, RouterProvider, useLocation } from "react-router";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("~/components/ui/floating", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/components/ui/floating")>()),
  Popover: ({ trigger, children }: { trigger: React.ReactElement | ((open: boolean) => React.ReactElement); children: React.ReactNode | ((close: () => void) => React.ReactNode) }) =>
    createElement("div", null, typeof trigger === "function" ? trigger(false) : trigger, typeof children === "function" ? children(() => {}) : children),
  Tooltip: ({ children }: { children: React.ReactNode }) => children,
  MultiSelect: ({ values, options, onChange, renderTrigger }: { values: string[]; options: { value: string; label: string }[]; onChange: (next: string[]) => void; renderTrigger: (s: { chosen: unknown[]; open: boolean }) => React.ReactNode }) =>
    createElement(
      "div",
      { "data-testid": "member-columns" },
      renderTrigger({ chosen: options.filter((o) => values.includes(o.value)), open: false }),
      options.map((o) =>
        createElement("button", {
          key: o.value,
          type: "button",
          onClick: () => onChange(values.includes(o.value) ? values.filter((v) => v !== o.value) : [...values, o.value]),
        }, o.label),
      ),
    ),
  Select: ({ options }: { options: { value: string; label: string }[] }) =>
    createElement("ul", { "aria-label": "slots" }, options.map((o) => createElement("li", { key: o.value }, o.label))),
}));
vi.mock("~/components/os-chrome", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/components/os-chrome")>()),
  useOsChrome: () => ({ iconBtn: "" }),
}));
vi.mock("~/components/Modal", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/components/Modal")>()),
  Modal: () => null,
}));

const zone = vi.hoisted(() => ({ name: "America/New_York" }));
vi.mock("~/hooks/useUserTimeZone", () => ({ useUserTimeZone: () => zone.name }));

import { VersionResults } from "~/forms/components/VersionResults";
import { DialogProvider } from "~/components/ui/dialog";
import { SidePanelSlotProvider } from "~/components/side-panel/slot";
import { ToastProvider } from "~/components/ui/toast";

let container: HTMLDivElement;
let root: Root;

const response = (i: number) => ({
  id: `s${i}`,
  createdAt: "2026-05-20T10:00:00.000Z",
  name: `Person ${i}`,
  email: null,
  slot: null,
  submitterIp: null,
  partnerApplication: null,
  rows: [],
  deleteEffects: [],
});

const results = (over: Record<string, unknown> = {}) =>
  ({
    versionId: "v1",
    isPartnerApplicationForm: false,
    totalCount: 120,
    matchCount: 120,
    page: 1,
    hasNext: true,
    columns: [],
    hiddenColumns: [],
    slotOptions: ["Mon 9am", "Tue 3pm"],
    filterQuestions: [],
    responses: [response(1), response(2)],
    ...over,
  }) as never;

const FILTER_QUESTIONS = [
  { key: "k", label: "Role", type: "select", primary: "is", options: [{ value: "A", label: "Alpha" }] },
  { key: "n", label: "Age", type: "number", primary: "range" },
];

function Where() {
  const loc = useLocation();
  return createElement("output", null, loc.search);
}

async function mount(entry: string, data: unknown, loader?: () => Promise<null>) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  const router = createMemoryRouter(
    [
      {
        path: "/forms/edit/f1",
        loader,
        element: (
          <ToastProvider>
            <DialogProvider>
              <SidePanelSlotProvider>
                <VersionResults formId="f1" versionNumber={2} results={data as never} />
                <Where />
              </SidePanelSlotProvider>
            </DialogProvider>
          </ToastProvider>
        ),
      },
    ],
    { initialEntries: [entry] },
  );
  await act(async () => {
    root.render(createElement(RouterProvider, { router }));
  });
  return router;
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

describe("VersionResults", () => {
  it("states the true total and offers every slot from the whole version", async () => {
    await mount("/forms/edit/f1?tab=responses&version=2", results());
    expect(container.textContent).toContain("120 responses");
    expect(container.textContent).not.toContain("most recent");
  });

  it("says how many match when a search narrows the list", async () => {
    await mount("/forms/edit/f1?tab=responses&version=2&q=ada", results({ matchCount: 3, hasNext: false }));
    expect(container.textContent).toContain("3 of 120 responses");
    expect(container.textContent).toContain("Respondent (3)");
  });

  it("puts the search in the URL after a pause and returns to page one", async () => {
    await mount("/forms/edit/f1?tab=responses&version=2&page=3", results({ page: 3 }));
    const input = container.querySelector("input")!;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(input, "ada");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(container.querySelector("output")!.textContent).toContain("page=3");
    await act(async () => void vi.advanceTimersByTime(400));
    const search = new URLSearchParams(container.querySelector("output")!.textContent!);
    expect(search.get("q")).toBe("ada");
    expect(search.get("page")).toBeNull();
    expect(search.get("tab")).toBe("responses");
    expect(search.get("version")).toBe("2");
  });

  it("links to the next and previous pages, keeping the filters", async () => {
    await mount("/forms/edit/f1?tab=responses&version=2&q=ada&page=2", results({ page: 2, hasNext: true }));
    const hrefs = [...container.querySelectorAll("a")].map((a) => a.getAttribute("href"));
    expect(hrefs).toContain("/forms/edit/f1?tab=responses&version=2&q=ada");
    expect(hrefs).toContain("/forms/edit/f1?tab=responses&version=2&q=ada&page=3");
  });

  it("shows no pager when everything fits on one page", async () => {
    await mount("/forms/edit/f1?tab=responses&version=2", results({ hasNext: false, totalCount: 2, matchCount: 2 }));
    expect(container.querySelector('nav[aria-label="Responses pagination"]')).toBeNull();
  });

  it("keeps the CSV export pointed at the whole version when nothing narrows it", async () => {
    await mount("/forms/edit/f1?tab=responses&version=2", results());
    const csv = [...container.querySelectorAll<HTMLAnchorElement>("a")].find((a) => a.textContent === "Export")!;
    expect(csv.getAttribute("href")).toBe("/forms/responses/f1/export.csv?version=2");
  });

  it("exports the matching responses, carrying the search, slot and answer filters", async () => {
    await mount(
      "/forms/edit/f1?tab=responses&version=2&q=ada&slot=Tue%203pm&a=k:is:A&a=n:min:3",
      results({ matchCount: 7, filterQuestions: FILTER_QUESTIONS }),
    );
    const csv = [...container.querySelectorAll<HTMLAnchorElement>("a")].find((a) => a.textContent === "Export 7")!;
    expect(csv).toBeTruthy();
    const href = new URL(csv.getAttribute("href")!, "http://os.test");
    expect(href.searchParams.get("version")).toBe("2");
    expect(href.searchParams.get("q")).toBe("ada");
    expect(href.searchParams.get("slot")).toBe("Tue 3pm");
    expect(href.searchParams.getAll("a")).toEqual(["k:is:A", "n:min:3"]);
  });

  it("says the search covers answers", async () => {
    await mount("/forms/edit/f1?tab=responses&version=2", results());
    expect(container.querySelector("input")!.getAttribute("placeholder")).toBe("Search by name, email or answer");
  });

  it("clears the search, slot and answer filters from the empty state and goes back to page one", async () => {
    await mount(
      "/forms/edit/f1?tab=responses&version=2&q=zzz&slot=Mon%209am&a=k:is:A&page=2",
      results({ matchCount: 0, responses: [], filterQuestions: FILTER_QUESTIONS, page: 2 }),
    );
    expect(container.textContent).toContain("No responses match");
    expect(container.querySelector("[data-no-results]")).not.toBeNull();
    const clear = [...container.querySelectorAll("button")].find((b) => b.textContent === "Clear filters")!;
    await act(async () => void clear.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(container.querySelector("output")!.textContent).toBe("?tab=responses&version=2");
    expect(container.querySelector("input")!.value).toBe("");
  });

  const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
  const search = () => new URLSearchParams(container.querySelector("output")!.textContent!);
  const type = (text: string) =>
    act(async () => {
      const input = container.querySelector("input")!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  const press = (label: string) =>
    act(async () => [...document.querySelectorAll("button")].find((b) => b.textContent === label)!.click());

  it.each([
    ["the filter row", "Clear", results({ filterQuestions: FILTER_QUESTIONS })],
    ["the empty state", "Clear filters", results({ filterQuestions: FILTER_QUESTIONS, matchCount: 0, responses: [] })],
  ])("stays clear after Clear in %s, even with a search half typed", async (_, label, data) => {
    await mount("/forms/edit/f1?tab=responses&version=2&q=ada&slot=Mon%209am&a=k:is:A", data);
    await type("ada l");
    await press(label);
    await pass(1000);
    expect(container.querySelector("output")!.textContent).toBe("?tab=responses&version=2");
  });

  it("keeps a response open when it's opened before the search has loaded", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
    await mount("/forms/edit/f1?tab=responses&version=2", results(), () => new Promise((r) => setTimeout(() => r(null), 250)));
    await pass(300);
    for (const pause of [50, 400]) {
      await type(`person ${pause}`);
      await pass(pause);
      await press("Person 2");
      await pass(1500);
      expect(search().get("side")).toBe("response:s2");
      expect(search().get("q")).toBe(`person ${pause}`);
      await act(async () => document.querySelector<HTMLElement>("aside [aria-label^='Close']")!.click());
      await pass(500);
    }
    vi.unstubAllGlobals();
  });

  it("shows when a response came in on the viewer's clock", async () => {
    zone.name = "America/Los_Angeles";
    await mount(
      "/forms/edit/f1?tab=responses&version=2&side=response:s1",
      results({ responses: [{ ...response(1), createdAt: "2026-12-25T06:30:00Z" }] }),
    );
    zone.name = "America/New_York";
    expect(container.querySelector("tbody")!.textContent).toContain("Dec 24");
    expect(document.querySelector("aside[data-side-panel=response]")!.textContent).toContain("10:30 PM");
  });

  it("offers no Clear filters when nothing is narrowing the list", async () => {
    await mount("/forms/edit/f1?tab=responses&version=2", results({ matchCount: 0, responses: [] }));
    expect([...container.querySelectorAll("button")].some((b) => b.textContent === "Clear filters")).toBe(false);
  });
});
