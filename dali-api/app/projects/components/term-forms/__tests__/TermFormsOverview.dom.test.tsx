// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createMemoryRouter, RouterProvider } from "react-router";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

import { TermFormsOverview, type TermFormsOverviewProps } from "../TermFormsOverview";

let root: Root;
let container: HTMLDivElement;
let router: ReturnType<typeof createMemoryRouter>;

const binding = (over: Record<string, unknown> = {}) => ({
  bindingId: "b",
  cycleId: "c",
  formId: "f",
  formName: "Form",
  published: false,
  publicToken: "tok",
  opensAt: null,
  closesAt: null,
  openedAt: null,
  closedAt: null,
  hasMapping: true,
  ...over,
});
const row = (slot: string, over: Record<string, unknown> = {}) => ({
  slot,
  label: slot,
  term: { id: "t27w", code: "27W" },
  nextTermMissing: false,
  termStarted: false,
  state: "not-open",
  stillOpen: false,
  collecting: false,
  binding: null,
  counts: null,
  ...over,
});

const endOfFall = (): TermFormsOverviewProps => ({
  rows: [
    row("intent-to-work", {
      state: "closed",
      collecting: true,
      binding: binding({ closedAt: "2026-11-14T12:00:00.000Z" }),
      counts: { responded: 58, expected: 61, missing: 3, missingUserIds: [], levelUp: null },
    }),
    row("level-up", {
      state: "open",
      collecting: true,
      binding: binding({ published: true }),
      counts: { responded: 12, expected: null, missing: null, missingUserIds: [], levelUp: { decided: 8, pending: 4, unmapped: 0 } },
    }),
    row("project-bids"),
  ] as never,
  terms: [{ id: "t27s", code: "27S" }, { id: "t27w", code: "27W", isCurrent: true }],
  termId: null,
  needsCore: {
    count: 4,
    items: [
      { kind: "level-up-undecided", slot: "level-up", slotLabel: "Level Up", term: { id: "t27w", code: "27W" }, count: 4, text: "4 level-up requests for 27W to decide", href: "/core/term-forms/level-up?term=t27w" },
      { kind: "closed-missing", slot: "intent-to-work", slotLabel: "Intent to Work", term: { id: "t27w", code: "27W" }, count: 1, text: "Intent to Work for 27W closed with 3 members missing", href: "/core/term-forms/intent-to-work?term=t27w" },
    ],
  },
  reuse: { "project-bids": "26F" },
});

async function mount(props: TermFormsOverviewProps) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  router = createMemoryRouter([{ path: "/core/term-forms", element: createElement(TermFormsOverview, props) }], {
    initialEntries: ["/core/term-forms"],
  });
  await act(async () => {
    root.render(createElement(RouterProvider, { router }));
  });
  return container;
}

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const rowsOf = (el: HTMLElement) => [...el.querySelectorAll("section[aria-label='Forms'] li")] as HTMLElement[];
const hrefs = (el: Element) => [...el.querySelectorAll("a")].map((a) => a.getAttribute("href"));

describe("the end of fall", () => {
  it("lists Needs Core first, each item linking to its form with the term", async () => {
    const el = await mount(endOfFall());
    const needs = el.querySelector("section[aria-label='Needs Core']")!;
    expect(needs.textContent).toContain("4 level-up requests for 27W to decide");
    expect(hrefs(needs)).toEqual([
      "/core/term-forms/level-up?term=t27w",
      "/core/term-forms/intent-to-work?term=t27w&view=missing",
    ]);
    expect([...needs.querySelectorAll("a")].map((a) => a.textContent)).toEqual(["Review", "See who"]);
  });

  it("shows the three forms in order with their term and state", async () => {
    const rows = rowsOf(await mount(endOfFall()));
    expect(rows).toHaveLength(3);
    expect(rows[0].textContent).toContain("Intent to work");
    expect(rows[0].textContent).toContain("For Winter 2027 · Closed Nov 14");
    expect(rows[0].textContent).toContain("58 of 61 responded");
    expect(rows[1].textContent).toContain("Level up");
    expect(rows[1].textContent).toContain("For Winter 2027 · Open, no close date");
    expect(rows[1].textContent).toContain("8 of 12 decided");
    expect(rows[2].textContent).toContain("Project bids");
    expect(rows[2].textContent).toContain("Reuses the fall form");
    expect(rows[2].textContent).toContain("Not open yet");
  });

  it("keeps the five-column row when it has the room and drops to three columns when it does not", async () => {
    const rows = rowsOf(await mount(endOfFall()));
    const cls = rows[0].className.split(" ");
    expect(cls).toContain("@4xl:grid-cols-[28px_minmax(0,1fr)_240px_96px_150px]");
    expect(cls).toContain("grid-cols-[28px_minmax(0,1fr)_auto]");
    expect(cls).not.toContain("grid-cols-[28px_minmax(0,1fr)_240px_96px_150px]");
  });

  it("has no primary button while an earlier form is still collecting", async () => {
    const rows = rowsOf(await mount(endOfFall()));
    const bidsButton = rows[2].querySelector("a.dali-btn")!;
    expect(bidsButton.textContent).toBe("Open for winter");
    expect(bidsButton.classList.contains("dali-btn--secondary")).toBe(true);
    expect(bidsButton.getAttribute("href")).toBe("/core/term-forms/project-bids?term=t27w&action=open");
  });

  it("starts on the latest round of each form, and puts a picked term in the address", async () => {
    const el = await mount(endOfFall());
    const bar = el.querySelector<HTMLElement>("[data-slot='filter-bar']")!;
    expect(bar.textContent).toContain("3 forms");
    const picker = bar.querySelector<HTMLElement>("button")!;
    expect(picker.textContent).toBe("Latest forms");
    await act(async () => picker.click());
    await act(async () => [...document.querySelectorAll<HTMLElement>("[role='option']")].find((o) => o.textContent!.includes("27W"))!.click());
    expect(router.state.location.search).toBe("?term=t27w");
  });

  it("with a term picked, leaves the term out of each row and offers nothing for a form that never ran", async () => {
    const props = { ...endOfFall(), termId: "t27w" };
    props.rows[2] = row("project-bids", { tooLate: true }) as never;
    const rows = rowsOf(await mount(props));
    expect(rows[0].textContent).toContain("Closed Nov 14");
    expect(rows[0].textContent).not.toContain("For Winter 2027");
    expect(rows[2].textContent).toContain("Never opened");
    expect(rows[2].querySelector("a.dali-btn")).toBeNull();
  });

  it("links each row to its form page with the term", async () => {
    const rows = rowsOf(await mount(endOfFall()));
    expect(hrefs(rows[0])).toContain("/core/term-forms/intent-to-work?term=t27w");
    expect(hrefs(rows[1])).toContain("/core/term-forms/level-up?term=t27w");
  });
});

describe("the start of winter", () => {
  const startOfWinter = (): TermFormsOverviewProps => ({
    rows: [
      row("intent-to-work", { term: { id: "t27s", code: "27S" } }),
      row("level-up", {
        state: "open",
        stillOpen: true,
        termStarted: true,
        collecting: true,
        binding: binding({ published: true }),
        counts: { responded: 12, expected: null, missing: null, missingUserIds: [], levelUp: { decided: 12, pending: 0, unmapped: 0 } },
      }),
      row("project-bids", { term: { id: "t27s", code: "27S" } }),
    ] as never,
    terms: [{ id: "t27s", code: "27S" }],
    termId: null,
    needsCore: { count: 0, items: [] },
    reuse: { "intent-to-work": "27W", "project-bids": "27W" },
  });

  it("says nothing needs Core", async () => {
    const el = await mount(startOfWinter());
    expect(el.textContent).toContain("Nothing needs Core.");
    expect(el.querySelector("section[aria-label='Needs Core']")).toBeNull();
  });

  it("gives only the first form to open a primary button, and offers Close on a still-open one", async () => {
    const rows = rowsOf(await mount(startOfWinter()));
    const open = rows[0].querySelector("a.dali-btn")!;
    expect(open.textContent).toBe("Open for spring");
    expect(open.classList.contains("dali-btn--primary")).toBe(true);
    expect(rows[0].textContent).toContain("For Spring 2027 · Reuses the winter form");
    expect(rows[1].textContent).toContain("Still open, no close date");
    const close = rows[1].querySelector("a.dali-btn")!;
    expect(close.textContent).toBe("Close");
    expect(close.getAttribute("href")).toBe("/core/term-forms/level-up?term=t27w&action=close");
    expect(rows[2].querySelector("a.dali-btn")!.classList.contains("dali-btn--secondary")).toBe(true);
  });

  it("says when there is no next term and offers no action", async () => {
    const props = startOfWinter();
    props.rows[2] = row("project-bids", { term: null, nextTermMissing: true }) as never;
    const rows = rowsOf(await mount(props));
    expect(rows[2].textContent).toContain("Next term isn't set up yet");
    expect(rows[2].querySelector("a.dali-btn")).toBeNull();
  });
});
