// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createMemoryRouter, RouterProvider } from "react-router";
import { fieldTriggerClass } from "~/components/ui/field-styles";
import { TermPicker, type PickerData } from "../TermPicker";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLDivElement;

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
  upcoming: null,
  collected: [{ term: { id: "t1", code: "26F" }, state: "open", counts: { responded: 3, expected: 5, levelUp: null } }],
};

function render(selected: { id: string; code: string } | null) {
  const router = createMemoryRouter([
    { path: "/", element: createElement(TermPicker, { slot: "level-up", selected, picker }) },
  ]);
  act(() => root.render(createElement(RouterProvider, { router })));
  return container.querySelector("button") as HTMLButtonElement;
}

describe("TermPicker trigger", () => {
  it("uses the shared select trigger dress", () => {
    const button = render({ id: "t1", code: "26F" });
    expect(button.className).toContain(fieldTriggerClass("sm"));
  });

  it("keeps the chevron on the same line as the term", () => {
    const { classList } = render({ id: "t1", code: "26F" });
    expect(classList.contains("inline-flex")).toBe(true);
    expect(classList.contains("whitespace-nowrap")).toBe(true);
  });

  it("names the selected term, or asks for one", () => {
    expect(render({ id: "t1", code: "26F" }).textContent).toBe("For Fall 2026");
    expect(render(null).textContent).toBe("Pick a term");
  });

  it("flips the chevron while the menu is open", () => {
    const button = render({ id: "t1", code: "26F" });
    expect(button.querySelector("svg")?.getAttribute("class")).not.toContain("rotate-180");
    act(() => button.click());
    expect(button.querySelector("svg")?.getAttribute("class")).toContain("rotate-180");
  });
});
