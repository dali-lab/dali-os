// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { createElement, act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { EditorModuleList } from "./EditorModuleList";
import type { Journey, JourneyModule } from "~/journeys/lib/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function mod(id: string, overrides: Partial<JourneyModule> = {}): JourneyModule {
  return {
    id,
    title: `Module ${id}`,
    summary: "",
    duration: "",
    dependsOn: [],
    position: { x: 0, y: 0 },
    pages: [],
    ...overrides,
  };
}

function journey(modules: JourneyModule[]): Journey {
  return { id: "j1", title: "Journey", description: "", modules };
}

let container: HTMLDivElement;
let root: Root;
let selections: string[];
function mount(j: Journey, selectedId: string | null = null, issueCounts: Record<string, number> = {}) {
  selections = [];
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() =>
    root.render(
      createElement(EditorModuleList, {
        journey: j,
        selectedId,
        issueCounts,
        onSelect: (id: string, tab?: string) => selections.push(tab ? `${id}:${tab}` : id),
      }),
    ),
  );
}
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const rows = () => [...container.querySelectorAll("ol > li button[aria-pressed]")] as HTMLButtonElement[];

describe("EditorModuleList", () => {
  it("renders a numbered row per module in journey order", () => {
    mount(journey([mod("a"), mod("b"), mod("c")]));
    expect(rows().map((r) => r.textContent)).toEqual([
      expect.stringContaining("Module a"),
      expect.stringContaining("Module b"),
      expect.stringContaining("Module c"),
    ]);
    expect(rows()[1].textContent).toContain("2");
  });

  it("selects a module on click", () => {
    mount(journey([mod("a"), mod("b")]));
    act(() => rows()[1].click());
    expect(selections).toEqual(["b:details"]);
  });

  it("marks only the selected row pressed", () => {
    mount(journey([mod("a"), mod("b")]), "b");
    expect(rows().map((r) => r.getAttribute("aria-pressed"))).toEqual(["false", "true"]);
  });

  it("counts a module's pages, slides, lab and quiz as items", () => {
    const full = mod("a", {
      pages: [
        { id: "p1", title: "One", content: { type: "doc", content: [] } },
        { id: "p2", title: "Two", content: { type: "doc", content: [] } },
      ] as JourneyModule["pages"],
      slides: [{ id: "s1" }] as JourneyModule["slides"],
      lab: { title: "Lab", intro: "", files: {}, steps: [] },
      quiz: { title: "Quiz", intro: "", passingScore: 70, questions: [] },
    });
    mount(
      journey([
        full,
        mod("b", { pages: [{ id: "p", title: "P", content: { type: "doc", content: [] } }] as JourneyModule["pages"] }),
      ]),
    );
    expect(rows()[0].textContent).toContain("5 items");
    expect(rows()[1].textContent).toContain("1 item");
  });

  it("shows an issue count only on modules with issues", () => {
    mount(journey([mod("a"), mod("b")]), null, { b: 3 });
    expect(rows()[0].textContent).not.toContain("3");
    expect(rows()[1].textContent).toContain("3");
  });

  it("opens the matching tab when a row inside a module is clicked", () => {
    mount(
      journey([
        mod("a", {
          pages: [{ id: "p1", title: "Intro", content: { type: "doc", content: [] } }] as never,
          quiz: { title: "Check", intro: "", passingScore: 70, questions: [] },
        }),
      ]),
    );
    const inner = (label: string) =>
      [...container.querySelectorAll<HTMLButtonElement>("section button")].find((b) => b.textContent?.includes(label))!;
    act(() => inner("Intro").click());
    act(() => inner("Check").click());
    expect(selections).toEqual(["a:pages", "a:quiz"]);
  });

  it("collapses a card without selecting it", () => {
    mount(journey([mod("a", { summary: "About a" })]));
    expect(container.textContent).toContain("About a");
    act(() => (container.querySelector('button[aria-expanded]') as HTMLButtonElement).click());
    expect(container.textContent).not.toContain("About a");
    expect(selections).toEqual([]);
  });

  it("explains when there are no modules", () => {
    mount(journey([]));
    expect(rows()).toHaveLength(0);
    expect(container.textContent).toContain("No modules yet");
  });
});
