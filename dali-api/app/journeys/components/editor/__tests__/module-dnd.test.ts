import { describe, expect, it } from "vitest";
import { createQuiz } from "~/journeys/lib/journey-edit";
import { mod } from "~/journeys/lib/__tests__/fixtures";
import type { Journey } from "~/journeys/lib/types";
import { applyDrop, dndId, moduleOf, parseDndId } from "../module-dnd";

const page = (id: string) => ({ id, title: id, content: [] });
function journey(): Journey {
  return {
    id: "j",
    title: "J",
    description: "",
    modules: [
      mod("a", [], { pages: [page("a1"), page("a2")], quiz: createQuiz() }),
      mod("b", [], { pages: [page("b1"), page("b2")] }),
      mod("c", [], { pages: [] }),
    ],
  };
}
const pageIds = (j: Journey, m: string) => j.modules.find((x) => x.id === m)!.pages.map((p) => p.id);

describe("dnd ids", () => {
  it("round trips every kind", () => {
    expect(parseDndId(dndId.module("a"))).toEqual({ kind: "module", moduleId: "a" });
    expect(parseDndId(dndId.page("p"))).toEqual({ kind: "page", pageId: "p" });
    expect(parseDndId(dndId.slot("lab", "a"))).toEqual({ kind: "slot", slot: "lab", moduleId: "a" });
    expect(parseDndId(dndId.zone("assignments", "a"))).toEqual({ kind: "zone", zone: "assignments", moduleId: "a" });
  });

  it("rejects unknown ids", () => {
    expect(parseDndId(null)).toBeNull();
    expect(parseDndId("slot:bogus:a")).toBeNull();
    expect(parseDndId("zone:other:a")).toBeNull();
    expect(parseDndId("whatever")).toBeNull();
  });

  it("finds the module a target belongs to", () => {
    const j = journey();
    expect(moduleOf(j, parseDndId(dndId.page("b2")))).toBe("b");
    expect(moduleOf(j, parseDndId(dndId.zone("content", "c")))).toBe("c");
    expect(moduleOf(j, parseDndId(dndId.module("gone")))).toBeNull();
  });
});

describe("applyDrop", () => {
  it("reorders modules onto another module, whatever part of it the pointer is over", () => {
    expect(applyDrop(journey(), dndId.module("c"), dndId.module("a")).modules.map((m) => m.id)).toEqual(["c", "a", "b"]);
    expect(applyDrop(journey(), dndId.module("a"), dndId.page("b1")).modules.map((m) => m.id)).toEqual(["b", "a", "c"]);
  });

  it("drops a page onto another page's spot", () => {
    const j = applyDrop(journey(), dndId.page("a1"), dndId.page("b2"));
    expect(pageIds(j, "a")).toEqual(["a2"]);
    expect(pageIds(j, "b")).toEqual(["b1", "a1", "b2"]);
    expect(pageIds(applyDrop(journey(), dndId.page("a1"), dndId.page("a2")), "a")).toEqual(["a2", "a1"]);
  });

  it("appends a page dropped on a module, section or slot", () => {
    expect(pageIds(applyDrop(journey(), dndId.page("a1"), dndId.zone("content", "c")), "c")).toEqual(["a1"]);
    expect(pageIds(applyDrop(journey(), dndId.page("a1"), dndId.module("b")), "b")).toEqual(["b1", "b2", "a1"]);
    expect(pageIds(applyDrop(journey(), dndId.page("b1"), dndId.slot("quiz", "a")), "a")).toEqual(["a1", "a2", "b1"]);
  });

  it("moves a quiz to the module it lands in", () => {
    const before = journey();
    const j = applyDrop(before, dndId.slot("quiz", "a"), dndId.zone("assignments", "b"));
    expect(j.modules[0].quiz).toBeUndefined();
    expect(j.modules[1].quiz).toBe(before.modules[0].quiz);
  });

  it("ignores drops with no target, unknown ids or onto a zone as the dragged item", () => {
    const j = journey();
    expect(applyDrop(j, dndId.page("a1"), null)).toBe(j);
    expect(applyDrop(j, "nonsense", dndId.module("a"))).toBe(j);
    expect(applyDrop(j, dndId.zone("content", "a"), dndId.module("b"))).toBe(j);
  });
});
