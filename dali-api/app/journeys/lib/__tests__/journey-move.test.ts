import { describe, expect, it } from "vitest";
import { createLab, createQuiz, createSlide, movePage, moveSlot, reorderModule } from "../journey-edit";
import type { Journey } from "../types";
import { mod } from "./fixtures";

const page = (id: string) => ({ id, title: id, content: [] });
function journey(): Journey {
  return {
    id: "j",
    title: "J",
    description: "",
    modules: [
      mod("a", [], { pages: [page("a1"), page("a2"), page("a3")], quiz: createQuiz(), slides: [createSlide("title")] }),
      mod("b", ["a"], { pages: [page("b1")], lab: createLab() }),
      mod("c", ["b"], { pages: [] }),
    ],
  };
}
const ids = (j: Journey) => j.modules.map((m) => m.id);
const pageIds = (j: Journey, m: string) => j.modules.find((x) => x.id === m)!.pages.map((p) => p.id);
const get = (j: Journey, m: string) => j.modules.find((x) => x.id === m)!;

describe("reorderModule", () => {
  it("moves a module to a new index and keeps prerequisites", () => {
    const j = reorderModule(journey(), "c", 0);
    expect(ids(j)).toEqual(["c", "a", "b"]);
    expect(get(j, "c").dependsOn).toEqual(["b"]);
  });

  it("moves down and clamps out of range indexes", () => {
    expect(ids(reorderModule(journey(), "a", 1))).toEqual(["b", "a", "c"]);
    expect(ids(reorderModule(journey(), "a", 99))).toEqual(["b", "c", "a"]);
  });

  it("returns the same journey for unknown modules and no-op moves", () => {
    const j = journey();
    expect(reorderModule(j, "zz", 0)).toBe(j);
    expect(reorderModule(j, "b", 1)).toBe(j);
  });
});

describe("movePage", () => {
  it("reorders pages within a module", () => {
    expect(pageIds(movePage(journey(), "a1", "a", 2), "a")).toEqual(["a2", "a3", "a1"]);
    expect(pageIds(movePage(journey(), "a3", "a", 0), "a")).toEqual(["a3", "a1", "a2"]);
  });

  it("moves a page into another module at the given index", () => {
    const j = movePage(journey(), "a2", "b", 0);
    expect(pageIds(j, "a")).toEqual(["a1", "a3"]);
    expect(pageIds(j, "b")).toEqual(["a2", "b1"]);
  });

  it("appends to an empty module and keeps the page's content", () => {
    const j = movePage(journey(), "a1", "c", 5);
    expect(get(j, "c").pages).toEqual([page("a1")]);
  });

  it("leaves the journey alone for unknown pages or modules", () => {
    const j = journey();
    expect(movePage(j, "nope", "b", 0)).toBe(j);
    expect(movePage(j, "a1", "nope", 0)).toBe(j);
    expect(movePage(j, "a1", "a", 0)).toBe(j);
  });
});

describe("moveSlot", () => {
  it("moves a quiz into a module without one", () => {
    const before = journey();
    const j = moveSlot(before, "quiz", "a", "b");
    expect(get(j, "a").quiz).toBeUndefined();
    expect("quiz" in get(j, "a")).toBe(false);
    expect(get(j, "b").quiz).toBe(get(before, "a").quiz);
  });

  it("swaps when the target already has one", () => {
    const before = journey();
    const withLab = { ...before, modules: before.modules.map((m) => (m.id === "c" ? { ...m, lab: createLab() } : m)) };
    const j = moveSlot(withLab, "lab", "b", "c");
    expect(get(j, "c").lab).toBe(get(withLab, "b").lab);
    expect(get(j, "b").lab).toBe(get(withLab, "c").lab);
  });

  it("moves a studio lab and clears a code lab it displaces into the source", () => {
    const studio = { kind: "doc", title: "Write it", criteria: [] } as never;
    const before = journey();
    const j0 = { ...before, modules: before.modules.map((m) => (m.id === "c" ? { ...m, studio } : m)) };
    const j = moveSlot(j0, "lab", "c", "b");
    expect(get(j, "b").studio).toBe(studio);
    expect(get(j, "b").lab).toBeUndefined();
    expect(get(j, "c").lab).toBe(get(j0, "b").lab);
    expect(get(j, "c").studio).toBeUndefined();
  });

  it("moves slides", () => {
    const before = journey();
    const j = moveSlot(before, "slides", "a", "c");
    expect(get(j, "c").slides).toBe(get(before, "a").slides);
    expect(get(j, "a").slides).toBeUndefined();
  });

  it("does nothing when the source slot is empty, the modules match, or one is unknown", () => {
    const j = journey();
    expect(moveSlot(j, "quiz", "b", "c")).toBe(j);
    expect(moveSlot(j, "quiz", "a", "a")).toBe(j);
    expect(moveSlot(j, "quiz", "a", "nope")).toBe(j);
  });
});

describe("moveSlot with a Drive deck", () => {
  it("moves a linked deck with the slides slot and swaps it with the target's slides", () => {
    const deck = { pageId: "p", title: "Deck" };
    const j: Journey = {
      id: "j",
      title: "J",
      description: "",
      modules: [mod("a", [], { slides: undefined, deck }), mod("b", [], { slides: [createSlide("title")] })],
    };
    const moved = moveSlot(j, "slides", "a", "b");
    const [a, b] = moved.modules;
    expect(b.deck).toEqual(deck);
    expect(b.slides).toBeUndefined();
    expect(a.deck).toBeUndefined();
    expect(a.slides).toHaveLength(1);
  });
});
