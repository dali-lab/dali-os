import { describe, expect, it } from "vitest";
import { countChanges, describeChanges, draftChanges, sayChanges } from "../journey-diff";
import type { JourneyContent, JourneyModule } from "../types";
import { diamond, mod } from "./fixtures";

const content = (): JourneyContent => {
  const { id: _id, ...rest } = diamond();
  return rest;
};
const edit = (j: JourneyContent, id: string, patch: Partial<JourneyModule>): JourneyContent => ({
  ...j,
  modules: j.modules.map((m) => (m.id === id ? { ...m, ...patch } : m)),
});

describe("describeChanges", () => {
  it("says what the first version started with", () => {
    expect(describeChanges(null, content())).toEqual(["Started with 4 modules"]);
  });

  it("is empty when nothing changed", () => {
    expect(describeChanges(content(), content())).toEqual([]);
  });

  it("names renames, summary and time edits", () => {
    const next = edit(content(), "a", { title: "Welcome", summary: "New", duration: "5 min" });
    expect(describeChanges(content(), next)).toEqual([
      "Renamed “Module a” to “Welcome”",
      "Edited the summary of “Welcome”",
      "Changed the time for “Welcome”",
    ]);
  });

  it("counts pages added, removed and edited", () => {
    const base = edit(content(), "a", { pages: [{ id: "p1", title: "One", content: [] }, { id: "p2", title: "Two", content: [] }] });
    const next = edit(base, "a", { pages: [{ id: "p1", title: "One v2", content: [] }, { id: "p3", title: "New", content: [] }] });
    expect(describeChanges(base, next)).toEqual([
      "Added 1 page to “Module a”",
      "Removed 1 page from “Module a”",
      "Edited 1 page in “Module a”",
    ]);
  });

  it("names added and removed modules and reordering", () => {
    const base = content();
    const next = { ...base, modules: [base.modules[1], base.modules[0], base.modules[2], mod("e")] };
    expect(describeChanges(base, next)).toEqual(["Added the module “Module e”", "Removed the module “Module d”", "Reordered the modules"]);
  });

  it("notes a lab, slides or quiz that was added or removed", () => {
    const base = content();
    const quiz = { title: "Q", intro: "", passingScore: 70, questions: [] };
    expect(describeChanges(base, edit(base, "a", { quiz }))).toEqual(["Added a quiz to “Module a”"]);
    expect(describeChanges(edit(base, "a", { quiz }), base)).toEqual(["Removed the quiz from “Module a”"]);
  });
});

describe("Drive deck changes", () => {
  const deck = (pageId: string, title: string) => ({ pageId, title });
  const copy = { themeId: "dali-dark", slides: [{ id: "s1", pos: 0, layoutId: "title", elements: [] }] };

  it("describes linking, swapping and unlinking a deck", () => {
    const base = content();
    const linked = edit(base, "a", { deck: deck("p1", "Intro") });
    const swapped = edit(base, "a", { deck: deck("p2", "Setup") });
    const name = base.modules.find((m) => m.id === "a")!.title;
    expect(describeChanges(base, linked)).toEqual([`Linked the Drive deck “Intro” to “${name}”`]);
    expect(describeChanges(linked, swapped)).toEqual([`Linked the Drive deck “Setup” to “${name}” in place of “Intro”`]);
    expect(describeChanges(linked, base)).toEqual([`Unlinked the Drive deck from “${name}”`]);
  });

  it("notes a fresh copy at publish, but not a copy dropped by a later edit", () => {
    const base = content();
    const plain = edit(base, "a", { deck: deck("p1", "Intro") });
    const copied = edit(base, "a", { deck: { ...deck("p1", "Intro"), copy } });
    const recopied = edit(base, "a", { deck: { ...deck("p1", "Intro"), copy: { ...copy, themeId: "light" } } });
    expect(describeChanges(copied, recopied)).toHaveLength(1);
    expect(describeChanges(copied, recopied)[0]).toMatch(/^Updated the copy of the Drive deck in/);
    expect(describeChanges(copied, plain)).toEqual([]);
    expect(describeChanges(plain, copied)).toEqual([]);
  });
});

describe("draftChanges", () => {
  const live = { title: "T", description: "", modules: [mod("a"), mod("b", ["a"]), mod("c", ["b"])] };

  it("sorts modules into added, edited and removed", () => {
    const draft = { ...live, modules: [mod("a", [], { title: "Renamed" }), mod("c"), mod("d")] };
    const changes = draftChanges(live, draft);
    expect(changes.added.map((m) => m.id)).toEqual(["d"]);
    expect(changes.edited.map((m) => m.id)).toEqual(["a"]);
    expect(changes.removed.map((m) => m.id)).toEqual(["b"]);
    expect(countChanges(changes)).toBe(3);
    expect(sayChanges(changes)).toBe("1 module added, 1 edited and 1 removed");
  });

  it("calls a moved module a layout change, not an edit", () => {
    const draft = { ...live, modules: [mod("a", [], { position: { x: 40, y: 0 } }), ...live.modules.slice(1)] };
    expect(draftChanges(live, draft)).toEqual({ added: [], edited: [], removed: [], other: ["Map layout"] });
    expect(sayChanges(draftChanges(live, draft))).toBe("1 change to the journey itself");
  });

  it("counts a module whose Drive deck changed since it was published", () => {
    expect(draftChanges(live, live, ["b"]).edited.map((m) => m.id)).toEqual(["b"]);
    expect(countChanges(draftChanges(live, live))).toBe(0);
  });

  it("names changes to the journey around its modules", () => {
    const draft = { ...live, title: "New", description: "d", recommended: true, modules: [live.modules[1], live.modules[0], live.modules[2]] };
    expect(draftChanges(live, draft).other).toEqual(["Name", "Description", "Now recommended", "Module order"]);
  });
});
