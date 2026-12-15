// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createMemoryRouter, RouterProvider } from "react-router";
import { ModuleListView } from "./ModuleListView";
import type { Journey, JourneyModule } from "~/journeys/lib/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const doc = { type: "doc", content: [] } as never;
const mod = (over: Partial<JourneyModule> & { id: string }): JourneyModule => ({
  title: over.id,
  summary: "",
  duration: "10 min",
  dependsOn: [],
  position: { x: 0, y: 0 },
  pages: [],
  ...over,
});

const JOURNEY: Journey = {
  id: "j1",
  title: "Full-stack",
  description: "",
  modules: [
    mod({
      id: "m1",
      title: "Welcome",
      summary: "Just getting started",
      pages: [{ id: "p1", title: "Hello World", content: doc }],
      slides: [{ id: "s1" }, { id: "s2" }] as never,
      quiz: { title: "Check in", intro: "", passingScore: 70, questions: [{}, {}] as never },
    }),
    mod({ id: "m2", title: "Web as Material", dependsOn: ["m1"], pages: [{ id: "p2", title: "HTML", content: doc }] }),
  ],
};

let container: HTMLDivElement;
let root: Root;
function mount(completed: string[] = [], openAll = false) {
  const router = createMemoryRouter(
    [
      {
        path: "*",
        element: createElement(ModuleListView, { journey: JOURNEY, basePath: "/journeys/fs/j1", completed: new Set(completed), openAll }),
      },
    ],
    { initialEntries: ["/"] },
  );
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(createElement(RouterProvider, { router })));
}
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("ModuleListView", () => {
  it("outlines each module with its number, title and item count", () => {
    mount();
    const cards = container.querySelectorAll("ol > li");
    expect(cards).toHaveLength(2);
    expect(cards[0].textContent).toContain("Welcome");
    expect(cards[0].textContent).toContain("3 items");
    expect(cards[1].textContent).toContain("1 item");
  });

  it("splits a module into labelled Content and Assignments sections", () => {
    mount();
    const first = container.querySelector("ol > li")!;
    expect(first.querySelector('section[aria-label="Content"]')!.textContent).toContain("Page:");
    expect(first.querySelector('section[aria-label="Content"]')!.textContent).toContain("2 slides");
    expect(first.querySelector('section[aria-label="Assignments"]')!.textContent).toContain("Quiz: Check in");
    expect(first.textContent).toContain("Just getting started");
  });

  it("omits a section the module has nothing for", () => {
    mount();
    const second = container.querySelectorAll("ol > li")[1];
    expect(second.querySelector('section[aria-label="Assignments"]')).toBeNull();
  });

  it("links rows into the module, and leaves a locked module's rows unlinked", () => {
    mount();
    const [first, second] = [...container.querySelectorAll("ol > li")];
    expect(first.querySelector("a")!.getAttribute("href")).toBe("/journeys/fs/j1/m1?page=0");
    expect(second.querySelector("a")).toBeNull();
    expect(second.textContent).toContain("Locked");
  });

  it("shows a locked module as locked: a lock in place of its number, folded away, rows unlinked", () => {
    mount();
    const second = container.querySelectorAll("ol > li")[1];
    expect(second.querySelector("svg.lucide-lock")).not.toBeNull();
    expect(second.querySelector("button")!.getAttribute("aria-expanded")).toBe("false");
    expect(second.querySelector("section")).toBeNull();
    act(() => (second.querySelector("button") as HTMLButtonElement).click());
    expect(second.querySelector('[aria-disabled="true"]')).not.toBeNull();
    expect(second.querySelector("a")).toBeNull();
  });

  it("unlocks everything when all modules are open", () => {
    mount([], true);
    expect(container.querySelectorAll("ol > li")[1].querySelector("a")).not.toBeNull();
  });

  it("marks a finished quiz Completed", () => {
    mount(["m1#quiz"]);
    expect(container.querySelector('section[aria-label="Assignments"]')!.textContent).toContain("Completed");
  });

  it("collapses a module from its header", () => {
    mount();
    const header = container.querySelector("ol > li button")!;
    expect(header.getAttribute("aria-expanded")).toBe("true");
    act(() => (header as HTMLButtonElement).click());
    expect(header.getAttribute("aria-expanded")).toBe("false");
    expect(container.querySelector("ol > li")!.querySelector("section")).toBeNull();
  });
});
