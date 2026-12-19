import { describe, expect, it } from "vitest";
import { mergeJourney, resolveConflicts } from "../journey-merge";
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
const find = (j: JourneyContent, id: string) => j.modules.find((m) => m.id === id)!;
const page = (id: string, title: string) => ({ id, title, content: [] });

describe("mergeJourney", () => {
  it("keeps edits to different modules from both sides", () => {
    const base = content();
    const { merged, conflicts } = mergeJourney(base, edit(base, "a", { title: "Mine" }), edit(base, "b", { title: "Theirs" }));
    expect(conflicts).toEqual([]);
    expect(find(merged, "a").title).toBe("Mine");
    expect(find(merged, "b").title).toBe("Theirs");
  });

  it("merges different fields of the same module", () => {
    const base = content();
    const { merged, conflicts } = mergeJourney(base, edit(base, "a", { title: "Mine" }), edit(base, "a", { summary: "Theirs" }));
    expect(conflicts).toEqual([]);
    expect(find(merged, "a")).toMatchObject({ title: "Mine", summary: "Theirs" });
  });

  it("is not a conflict when both sides made the same change", () => {
    const base = content();
    const same = edit(base, "a", { title: "Same" });
    expect(mergeJourney(base, same, same).conflicts).toEqual([]);
  });

  it("reports the same field changed two ways, resolved to theirs", () => {
    const base = content();
    const { merged, conflicts } = mergeJourney(base, edit(base, "a", { title: "Mine" }), edit(base, "a", { title: "Theirs" }));
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]).toMatchObject({ id: "module:a:title", mine: "Mine", theirs: "Theirs", label: expect.stringContaining("title") });
    expect(find(merged, "a").title).toBe("Theirs");
  });

  it("merges journey fields the same way", () => {
    const base = content();
    const out = mergeJourney(base, { ...base, title: "Mine" }, { ...base, description: "Theirs" });
    expect(out.conflicts).toEqual([]);
    expect(out.merged).toMatchObject({ title: "Mine", description: "Theirs" });
    const clash = mergeJourney(base, { ...base, title: "A" }, { ...base, title: "B" });
    expect(clash.conflicts.map((c) => c.id)).toEqual(["journey:title"]);
  });

  it("keeps modules added by either side, and drops one removed when the other left it alone", () => {
    const base = content();
    const mine = { ...base, modules: [...base.modules, mod("e")] };
    const theirs = { ...base, modules: [...base.modules.filter((m) => m.id !== "d"), mod("f")] };
    const { merged, conflicts } = mergeJourney(base, mine, theirs);
    expect(conflicts).toEqual([]);
    expect(merged.modules.map((m) => m.id).sort()).toEqual(["a", "b", "c", "e", "f"]);
  });

  it("flags a module one side deleted and the other edited", () => {
    const base = content();
    const mine = edit(base, "d", { title: "Edited" });
    const theirs = { ...base, modules: base.modules.filter((m) => m.id !== "d") };
    const { merged, conflicts } = mergeJourney(base, mine, theirs);
    expect(conflicts.map((c) => c.id)).toEqual(["presence:d"]);
    expect(merged.modules.find((m) => m.id === "d")).toBeUndefined();
    const kept = resolveConflicts(merged, conflicts, new Set(["presence:d"]));
    expect(find(kept, "d").title).toBe("Edited");
  });

  it("drops prerequisites that point at a removed module", () => {
    const base = content();
    const theirs = { ...base, modules: base.modules.filter((m) => m.id !== "b") };
    const { merged } = mergeJourney(base, base, theirs);
    expect(find(merged, "d").dependsOn).toEqual(["c"]);
  });

  it("merges prerequisite changes as additions and removals", () => {
    const base = content();
    const mine = edit(base, "d", { dependsOn: ["b", "c", "a"] });
    const theirs = edit(base, "d", { dependsOn: ["b"] });
    expect(find(mergeJourney(base, mine, theirs).merged, "d").dependsOn.sort()).toEqual(["a", "b"]);
  });

  it("merges pages by id: additions from both, edits to different pages", () => {
    const base = edit(content(), "a", { pages: [page("p1", "One"), page("p2", "Two")] });
    const mine = edit(base, "a", { pages: [page("p1", "One edited"), page("p2", "Two"), page("p3", "Mine new")] });
    const theirs = edit(base, "a", { pages: [page("p1", "One"), page("p2", "Two edited"), page("p4", "Theirs new")] });
    const { merged, conflicts } = mergeJourney(base, mine, theirs);
    expect(conflicts).toEqual([]);
    expect(find(merged, "a").pages.map((p) => p.title)).toEqual(["One edited", "Two edited", "Theirs new", "Mine new"]);
  });

  it("flags the same page edited by both and lets the viewer keep theirs or mine", () => {
    const base = edit(content(), "a", { pages: [page("p1", "One")] });
    const mine = edit(base, "a", { pages: [page("p1", "Mine")] });
    const theirs = edit(base, "a", { pages: [page("p1", "Theirs")] });
    const { merged, conflicts } = mergeJourney(base, mine, theirs);
    expect(conflicts.map((c) => c.id)).toEqual(["page:a:p1"]);
    expect(find(merged, "a").pages[0].title).toBe("Theirs");
    expect(find(resolveConflicts(merged, conflicts, new Set(["page:a:p1"])), "a").pages[0].title).toBe("Mine");
    expect(find(resolveConflicts(merged, conflicts, new Set()), "a").pages[0].title).toBe("Theirs");
  });

  it("takes a reorder that only one side made", () => {
    const base = content();
    const mine = { ...base, modules: [base.modules[1], base.modules[0], ...base.modules.slice(2)] };
    expect(mergeJourney(base, mine, base).merged.modules.map((m) => m.id)).toEqual(["b", "a", "c", "d"]);
  });

  it("treats a lab, quiz or slides change as one unit", () => {
    const base = content();
    const q = (title: string) => ({ title, intro: "", passingScore: 70, questions: [] });
    const { conflicts } = mergeJourney(base, edit(base, "a", { quiz: q("A") }), edit(base, "a", { quiz: q("B") }));
    expect(conflicts.map((c) => c.id)).toEqual(["module:a:quiz"]);
  });
});

describe("merging Drive decks", () => {
  it("keeps a deck one side linked while the other edited something else", () => {
    const base = content();
    const deck = { pageId: "p", title: "Deck" };
    const { merged, conflicts } = mergeJourney(base, edit(base, "a", { deck }), edit(base, "a", { summary: "Theirs" }));
    expect(conflicts).toEqual([]);
    expect(find(merged, "a")).toMatchObject({ deck, summary: "Theirs" });
  });

  it("reports two different decks as a conflict and can keep mine", () => {
    const base = content();
    const mine = edit(base, "a", { deck: { pageId: "p1", title: "Mine" } });
    const theirs = edit(base, "a", { deck: { pageId: "p2", title: "Theirs" } });
    const { merged, conflicts } = mergeJourney(base, mine, theirs);
    expect(conflicts.map((c) => c.label)).toEqual([expect.stringContaining("Drive deck")]);
    expect(find(merged, "a").deck?.pageId).toBe("p2");
    const kept = resolveConflicts(merged, conflicts, new Set([conflicts[0].id]));
    expect(find(kept, "a").deck?.pageId).toBe("p1");
  });
});
