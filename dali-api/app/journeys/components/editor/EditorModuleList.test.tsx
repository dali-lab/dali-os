// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { createElement, act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { DialogProvider } from "~/components/ui/dialog";
import { ToastProvider } from "~/components/ui/toast";
import { createSlide } from "~/journeys/lib/journey-edit";
import { EditorModuleList } from "./EditorModuleList";
import type { Journey, JourneyModule } from "~/journeys/lib/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const EMPTY_DOC = { type: "doc", content: [] } as never;
const page = (id: string, title: string) => ({ id, title, content: EMPTY_DOC });

function mod(id: string, overrides: Partial<JourneyModule> = {}): JourneyModule {
  return { id, title: `Module ${id}`, summary: "", duration: "", dependsOn: [], position: { x: 0, y: 0 }, pages: [], ...overrides };
}

let container: HTMLDivElement;
let root: Root;
let journey: Journey;
function mount(modules: JourneyModule[], issues: { moduleId: string; message: string }[] = []) {
  journey = { id: "j1", title: "Journey", description: "", modules };
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  const render = () =>
    root.render(
      createElement(ToastProvider, null, createElement(DialogProvider, null, createElement(EditorModuleList, {
        journey,
        issues,
        onChange: (fn: (j: Journey) => Journey) => {
          journey = fn(journey);
          act(render);
        },
      }) as ReactElement)),
    );
  act(render);
}
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const type = (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
  act(() => void el.dispatchEvent(new Event("input", { bubbles: true })));
};
const cards = () => [...container.querySelectorAll("ol > li")] as HTMLElement[];
const button = (scope: ParentNode, text: string) =>
  [...scope.querySelectorAll("button")].find((b) => b.textContent?.includes(text) || b.getAttribute("aria-label") === text) as HTMLButtonElement;

describe("EditorModuleList", () => {
  it("renders every module as a numbered card with its fields in place", () => {
    mount([mod("a"), mod("b", { title: "Second" })]);
    expect(cards()).toHaveLength(2);
    expect((cards()[1].querySelector('[aria-label="Module title"]') as HTMLInputElement).value).toBe("Second");
    expect(cards()[1].textContent).toContain("2");
    expect(container.querySelector('[aria-label="Module sections"]')).toBeNull();
  });

  it("edits the title, summary and estimated time in place", () => {
    mount([mod("a")]);
    type(cards()[0].querySelector('[aria-label="Module title"]')!, "Renamed");
    type(cards()[0].querySelector('[aria-label="Module summary"]')!, "About it");
    type(cards()[0].querySelector('[aria-label="Estimated time"]')!, "15 min");
    expect(journey.modules[0]).toMatchObject({ title: "Renamed", summary: "About it", duration: "15 min" });
  });

  it("edits a page's title on its row and adds a page", () => {
    mount([mod("a", { pages: [page("p1", "Intro")] as JourneyModule["pages"] })]);
    type(cards()[0].querySelector('[aria-label="Page title"]')!, "Intro v2");
    expect(journey.modules[0].pages[0].title).toBe("Intro v2");
    act(() => button(cards()[0], "Add page").click());
    expect(journey.modules[0].pages).toHaveLength(2);
  });

  it("counts a module's pages, slides, lab and quiz as items", () => {
    mount([
      mod("a", {
        pages: [page("p1", "One"), page("p2", "Two")] as JourneyModule["pages"],
        slides: [{ id: "s1" }] as JourneyModule["slides"],
        lab: { title: "Lab", intro: "", files: {}, steps: [] },
        quiz: { title: "Quiz", intro: "", passingScore: 70, questions: [] },
      }),
      mod("b", { pages: [page("p", "P")] as JourneyModule["pages"] }),
    ]);
    expect(cards()[0].textContent).toContain("5 items");
    expect(cards()[1].textContent).toContain("1 item");
  });

  it("shows the lab and quiz as assignment rows, and an add button for what's missing", () => {
    mount([
      mod("a", { quiz: { title: "Check", intro: "", passingScore: 70, questions: [] } }),
    ]);
    const assignments = cards()[0].querySelector('section[aria-label="Assignments"]')!;
    expect(assignments.textContent).toContain("Quiz:");
    expect(button(assignments, "Add a lab")).toBeTruthy();
    expect(button(assignments, "Add a quiz")).toBeUndefined();
  });

  it("opens the slide editor inline from the row and closes it again", () => {
    mount([mod("a", { slides: [createSlide("title", "Welcome")] })]);
    const content = cards()[0].querySelector('section[aria-label="Content"]')!;
    const edit = button(content, "Edit");
    expect(edit.getAttribute("aria-expanded")).toBe("false");
    act(() => edit.click());
    expect(button(content, "Done").getAttribute("aria-expanded")).toBe("true");
  });

  it("marks a prerequisite and lets it be removed", () => {
    mount([mod("a"), mod("b", { dependsOn: ["a"] })]);
    expect(cards()[1].textContent).toContain("Module a");
    act(() => button(cards()[1], "Remove Module a as a prerequisite").click());
    expect(journey.modules[1].dependsOn).toEqual([]);
  });

  it("shows an issue count only on modules with issues", () => {
    mount([mod("a"), mod("b")], [{ moduleId: "b", message: "Needs a page" }, { moduleId: "b", message: "Needs a title" }]);
    expect(cards()[0].querySelector("[title]")).toBeNull();
    expect(cards()[1].querySelector("[title]")!.textContent).toBe("2");
  });

  it("collapses a card to its header", () => {
    mount([mod("a", { summary: "About a" })]);
    const toggle = cards()[0].querySelector("button[aria-expanded]") as HTMLButtonElement;
    act(() => toggle.click());
    expect(cards()[0].querySelector('[aria-label="Module summary"]')).toBeNull();
    expect(cards()[0].querySelector('[aria-label="Module title"]')).not.toBeNull();
  });

  it("explains when there are no modules", () => {
    mount([]);
    expect(cards()).toHaveLength(0);
    expect(container.textContent).toContain("No modules yet");
  });

  it("gives each module, page, slides deck and quiz a drag handle", () => {
    mount([
      mod("a", { title: "Intro", pages: [page("p1", "Welcome")], slides: [createSlide("title")], quiz: { id: "q", title: "Check", questions: [] } as never }),
      mod("b", { title: "Next" }),
    ]);
    const labels = [...container.querySelectorAll("button")].map((b) => b.getAttribute("aria-label")).filter((l) => l?.startsWith("Drag"));
    expect(labels).toEqual(["Drag to reorder Intro", "Drag to move page", "Drag to move slides", "Drag to move quiz", "Drag to reorder Next"]);
  });
});

