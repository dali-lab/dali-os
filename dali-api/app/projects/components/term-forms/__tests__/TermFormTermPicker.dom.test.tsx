// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createMemoryRouter, RouterProvider } from "react-router";
import { TermFormTermPicker, type PickerData } from "../TermFormTermPicker";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLDivElement;
let router: ReturnType<typeof createMemoryRouter>;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const picker: PickerData = {
  upcoming: { id: "t2", code: "27W" },
  collected: [{ term: { id: "t1", code: "26F" }, state: "open", counts: { responded: 3, expected: 5, levelUp: null } }],
};

function render(selected: { id: string; code: string } | null, url = "/") {
  router = createMemoryRouter([
    { path: "*", element: createElement(TermFormTermPicker, { slot: "level-up", selected, picker }) },
  ], { initialEntries: [url] });
  act(() => root.render(createElement(RouterProvider, { router })));
  return container.querySelector("button") as HTMLButtonElement;
}

describe("TermFormTermPicker", () => {
  it("names the selected term, or asks for one", () => {
    expect(render({ id: "t1", code: "26F" }).textContent).toBe("26F");
    expect(render(null).textContent).toBe("Pick a term");
  });

  it("says how each term went, and opens the one picked", async () => {
    const button = render({ id: "t1", code: "26F" });
    await act(async () => button.click());
    const rows = [...document.querySelectorAll<HTMLElement>("[role=option]")];
    expect(rows.map((r) => r.textContent)).toEqual(["27WWinter 2027Not open", "26FFall 2026" + "3 of 5"]);
    await act(async () => rows[0].click());
    expect(router.state.location.pathname + router.state.location.search).toBe("/core/term-forms/level-up?term=t2");
  });

  it("keeps the tab you're on, and nothing else from the last term", async () => {
    const button = render({ id: "t1", code: "26F" }, "/core/term-forms/level-up?term=t1&view=missing&side=response:u1");
    await act(async () => button.click());
    await act(async () => document.querySelector<HTMLElement>("[role=option]")!.click());
    expect(router.state.location.search).toBe("?term=t2&view=missing");
  });
});
