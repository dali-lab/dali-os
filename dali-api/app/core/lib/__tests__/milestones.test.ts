import { describe, expect, it } from "vitest";
import { labWeekNumber } from "~/lib/lab-weeks.shared";
import {
  checklistProgress,
  checklistState,
  goesToProjects,
  projectProgress,
  weekOf,
  ALL_PROJECTS,
  WHOLE_LAB,
  audienceOf,
  audienceSummary,
  audienceValue,
  audienceValues,
  currentTermWeek,
  nextAudience,
  isValidDueOn,
  isValidWeek,
  notesBlocks,
  nextTermLabel,
  renumber,
  reorder,
  stepWeek,
  titleLineClamp,
  previousTerm,
  termLabel,
  weekRange,
  weekStartMs,
  weekSummary,
  type MilestoneItem,
} from "~/core/lib/milestones";

const DAY = 86_400_000;
const start = Date.UTC(2026, 8, 21);
const term = { startMs: start, endMs: start + 10 * 7 * DAY - DAY };
const tuesdayTerm = { startMs: Date.UTC(2027, 0, 5), endMs: Date.UTC(2027, 2, 16) };

describe("week dates", () => {
  it("makes week 0 the 7 days before week 1", () => {
    expect(weekStartMs(term, 0)).toBe(start - 7 * DAY);
    expect(weekRange(term, 0)).toEqual({ startMs: start - 7 * DAY, endMs: start - DAY });
  });

  it("starts week 1 on the first Monday on or after a mid-week term start", () => {
    expect(weekRange(tuesdayTerm, 1).startMs).toBe(Date.UTC(2027, 0, 11));
    expect(weekRange(tuesdayTerm, 0)).toEqual({ startMs: Date.UTC(2027, 0, 4), endMs: Date.UTC(2027, 0, 10) });
  });

  it("matches the lab week grid for weeks 1 to 10", () => {
    for (let w = 1; w <= 10; w++) {
      const { startMs, endMs } = weekRange(term, w);
      expect(labWeekNumber(startMs, term)).toBe(w);
      expect(labWeekNumber(endMs, term)).toBe(w);
    }
  });

  it("stretches the last week over the short final stub", () => {
    const fall = { startMs: Date.UTC(2026, 8, 14), endMs: Date.UTC(2026, 10, 25) };
    expect(weekRange(fall, 10)).toEqual({ startMs: Date.UTC(2026, 10, 16), endMs: Date.UTC(2026, 10, 25) });
  });

  it("finds the current week, including the lead-up, and none outside the plan", () => {
    expect(currentTermWeek(start - 3 * DAY, term)).toBe(0);
    expect(currentTermWeek(start + 8 * DAY, term)).toBe(2);
    expect(currentTermWeek(start - 8 * DAY, term)).toBeNull();
    expect(currentTermWeek(start + 80 * DAY, term)).toBeNull();
  });

  it("accepts only weeks 0 to 10", () => {
    expect([0, 10].every(isValidWeek)).toBe(true);
    expect([-1, 11, 1.5, "3", NaN].some(isValidWeek)).toBe(false);
  });
});

describe("previousTerm", () => {
  const terms = [
    { id: "w", sortKey: 261 },
    { id: "s", sortKey: 262 },
    { id: "f", sortKey: 264 },
  ];

  it("picks the term immediately before by sort key", () => {
    expect(previousTerm({ id: "n", sortKey: 264 }, terms)?.id).toBe("s");
    expect(previousTerm({ id: "n", sortKey: 263 }, terms)?.id).toBe("s");
  });

  it("returns null when nothing is earlier", () => {
    expect(previousTerm({ id: "n", sortKey: 261 }, terms)).toBeNull();
  });
});

describe("ordering helpers", () => {
  const list = [{ id: "a" }, { id: "b" }, { id: "c" }];

  it("renumbers from zero", () => {
    expect(renumber(list)).toEqual([
      { id: "a", position: 0 },
      { id: "b", position: 1 },
      { id: "c", position: 2 },
    ]);
  });

  it("moves an item to an index and clamps", () => {
    expect(reorder(list, "c", 0).map((i) => i.id)).toEqual(["c", "a", "b"]);
    expect(reorder(list, "a", 99).map((i) => i.id)).toEqual(["b", "c", "a"]);
    expect(reorder(list, "zzz", 0)).toBe(list);
  });
});

describe("labels and summaries", () => {
  it("labels terms and the next one", () => {
    expect(termLabel({ season: "F", year: 2026 })).toBe("Fall 26");
    expect(nextTermLabel({ season: "F", year: 2026 })).toBe("Winter 27");
    expect(nextTermLabel({ season: "W", year: 2027 })).toBe("Spring 27");
  });

  it("summarises a week with a +N more count and a planned count", () => {
    const mk = (id: string, kind: "Milestone" | "Plan"): MilestoneItem => ({
      id,
      week: 2,
      kind,
      title: id,
      notes: null,
      position: 0,
      showOnProjects: false,
      owners: [],
      groups: [],
      projects: [],
      dueOn: null,
      notesDoc: null,
      checklist: [],
    });
    const items = [mk("a", "Milestone"), mk("b", "Milestone"), mk("c", "Milestone"), mk("p", "Plan")];
    expect(weekSummary(items, 2)).toEqual({ titles: ["a", "b"], more: 1, planned: 1 });
  });
});

describe("week card helpers", () => {
  it("gives a lone milestone four lines and shared weeks two", () => {
    expect(titleLineClamp(1)).toBe(4);
    expect(titleLineClamp(2)).toBe(2);
    expect(titleLineClamp(0)).toBe(4);
  });

  it("steps weeks with arrow keys", () => {
    expect(stepWeek(5, "ArrowRight")).toBe(6);
    expect(stepWeek(5, "ArrowDown")).toBe(6);
    expect(stepWeek(5, "ArrowLeft")).toBe(4);
    expect(stepWeek(5, "ArrowUp")).toBe(4);
  });

  it("stops at the ends of the term", () => {
    expect(stepWeek(0, "ArrowLeft")).toBeNull();
    expect(stepWeek(10, "ArrowRight")).toBeNull();
  });

  it("jumps to the first and last week with Home and End", () => {
    expect(stepWeek(5, "Home")).toBe(0);
    expect(stepWeek(5, "End")).toBe(10);
    expect(stepWeek(0, "Home")).toBeNull();
    expect(stepWeek(10, "End")).toBeNull();
  });

  it("ignores other keys", () => {
    expect(stepWeek(5, "Enter")).toBeNull();
    expect(stepWeek(5, "a")).toBeNull();
  });
});

describe("deadlines", () => {
  it("accepts real calendar dates", () => {
    expect(isValidDueOn("2026-12-18")).toBe(true);
    expect(isValidDueOn("2028-02-29")).toBe(true);
  });

  it("rejects malformed and impossible dates", () => {
    expect(isValidDueOn("2026-13-01")).toBe(false);
    expect(isValidDueOn("2027-02-29")).toBe(false);
    expect(isValidDueOn("12/18/2026")).toBe(false);
    expect(isValidDueOn("2026-12-18T00:00")).toBe(false);
    expect(isValidDueOn("")).toBe(false);
  });
});

describe("notesBlocks", () => {
  it("prefers the rich notes", () => {
    const doc = [{ type: "paragraph", content: "Rich" }];
    expect(notesBlocks({ notes: "Plain", notesDoc: doc })).toBe(doc);
  });

  it("turns plain notes into one paragraph per line", () => {
    expect(notesBlocks({ notes: "One\nTwo", notesDoc: null })).toEqual([
      { type: "paragraph", content: "One" },
      { type: "paragraph", content: "Two" },
    ]);
  });

  it("falls back to plain notes when the rich notes are empty", () => {
    expect(notesBlocks({ notes: "Plain", notesDoc: [] })).toEqual([{ type: "paragraph", content: "Plain" }]);
  });

  it("is empty with no notes", () => {
    expect(notesBlocks({ notes: null, notesDoc: null })).toEqual([]);
  });
});

describe("assigning items", () => {
  const none = { ownerIds: [], groupIds: [], projectIds: [], allProjects: false };
  const u = audienceValue.owner;
  const g = audienceValue.group;
  const p = audienceValue.project;

  it("reads an item with nothing assigned as the whole lab", () => {
    expect(audienceValues(none)).toEqual([WHOLE_LAB]);
  });

  it("lists every kind of pick", () => {
    expect(audienceValues({ ownerIds: ["a"], groupIds: ["d"], projectIds: ["w"], allProjects: false })).toEqual([p("w"), g("d"), u("a")]);
    expect(audienceValues({ ...none, allProjects: true })).toEqual([ALL_PROJECTS]);
  });

  it("builds the picker state from an item", () => {
    const item = { owners: [{ id: "a", name: "A" }], groups: [{ id: "d", name: "D" }], projects: [], showOnProjects: true };
    expect(audienceOf(item)).toEqual({ ownerIds: ["a"], groupIds: ["d"], projectIds: [], allProjects: true });
  });

  it("drops whole lab once anything else is picked", () => {
    expect(nextAudience([WHOLE_LAB], [WHOLE_LAB, u("a")])).toEqual({ ...none, ownerIds: ["a"] });
  });

  it("clears everything when whole lab is picked", () => {
    const prev = [ALL_PROJECTS, g("d"), u("a")];
    expect(nextAudience(prev, [...prev, WHOLE_LAB])).toEqual(none);
  });

  it("keeps all projects apart from the whole lab", () => {
    expect(nextAudience([WHOLE_LAB], [WHOLE_LAB, ALL_PROJECTS])).toEqual({ ...none, allProjects: true });
  });

  it("replaces single projects with all projects", () => {
    const prev = [p("w"), p("x"), u("a")];
    expect(nextAudience(prev, [...prev, ALL_PROJECTS])).toEqual({ ...none, ownerIds: ["a"], allProjects: true });
  });

  it("turns all projects off when a single project is picked", () => {
    const prev = [ALL_PROJECTS, g("d")];
    expect(nextAudience(prev, [...prev, p("w")])).toEqual({ ...none, groupIds: ["d"], projectIds: ["w"] });
  });

  it("goes back to the whole lab when the last pick is removed", () => {
    expect(nextAudience([u("a")], [])).toEqual(none);
  });

  it("removes one pick and keeps the rest", () => {
    expect(nextAudience([g("d"), u("a")], [u("a")])).toEqual({ ...none, ownerIds: ["a"] });
  });

  it("summarises the assignment", () => {
    const names = { owners: [], groups: [], projects: [] };
    expect(audienceSummary(none, names)).toBe("Whole lab");
    expect(audienceSummary({ ...none, allProjects: true }, names)).toBe("All projects");
    expect(audienceSummary({ ...none, projectIds: ["w"] }, { ...names, projects: ["Wiki"] })).toBe("Wiki");
    expect(
      audienceSummary(
        { ownerIds: ["a", "b"], groupIds: ["d", "e"], projectIds: [], allProjects: true },
        { owners: ["A", "B"], groups: ["Design", "Dev"], projects: [] },
      ),
    ).toBe("All projects · 2 groups · 2 people");
    expect(audienceSummary({ ...none, ownerIds: ["a"] }, { ...names, owners: ["Ada"] })).toBe("Ada");
  });
});

describe("milestone checklists", () => {
  it("has no state without items", () => {
    expect(checklistState([])).toBe("none");
    expect(checklistState(undefined)).toBe("none");
  });

  it("is done only when every item is ticked", () => {
    expect(checklistState([{ done: true }, { done: false }])).toBe("open");
    expect(checklistState([{ done: false }])).toBe("open");
    expect(checklistState([{ done: true }, { done: true }])).toBe("done");
  });

  it("counts ticked items", () => {
    expect(checklistProgress([{ done: true }, { done: false }, { done: false }])).toBe("1 of 3 done");
  });
});

describe("who ticks a checklist", () => {
  it("is project teams when a milestone goes to all or some projects", () => {
    expect(goesToProjects({ showOnProjects: true, projects: [] })).toBe(true);
    expect(goesToProjects({ showOnProjects: false, projects: [{ id: "p1" }] })).toBe(true);
  });

  it("is Core, in place, for people, groups or the whole lab", () => {
    expect(goesToProjects({ showOnProjects: false, projects: [] })).toBe(false);
  });
});

describe("project progress on a checklist", () => {
  const list = [
    { id: "a", title: "File issues", done: false, checkedBy: ["p1", "p2"] },
    { id: "b", title: "Fix one", done: false, checkedBy: ["p2"] },
  ];
  const term = [
    { id: "p2", name: "Wiki" },
    { id: "p1", name: "Map" },
    { id: "p3", name: "Arm" },
  ];

  it("covers every project this term for an all-projects milestone, by name", () => {
    expect(projectProgress({ showOnProjects: true, projects: [], checklist: list }, term)).toEqual([
      { id: "p3", name: "Arm", done: 0, total: 2, missing: ["File issues", "Fix one"] },
      { id: "p1", name: "Map", done: 1, total: 2, missing: ["Fix one"] },
      { id: "p2", name: "Wiki", done: 2, total: 2, missing: [] },
    ]);
  });

  it("covers only the picked projects otherwise", () => {
    const out = projectProgress({ showOnProjects: false, projects: [{ id: "p1", name: "Map" }], checklist: list }, term);
    expect(out.map((p) => p.id)).toEqual(["p1"]);
  });

  it("is empty without a checklist", () => {
    expect(projectProgress({ showOnProjects: true, projects: [], checklist: [] }, term)).toEqual([]);
  });
});

describe("weekOf", () => {
  const term = { startMs: Date.UTC(2026, 10, 9), endMs: Date.UTC(2027, 0, 20) };

  it("finds the lab week a moment falls in, through the last day", () => {
    const w3 = weekRange(term, 3);
    expect(weekOf(term, w3.startMs)).toBe(3);
    expect(weekOf(term, w3.endMs + 23 * 3_600_000)).toBe(3);
    expect(weekOf(term, weekRange(term, 0).startMs)).toBe(0);
  });

  it("is null outside weeks 0 to 10", () => {
    expect(weekOf(term, weekRange(term, 0).startMs - 1)).toBeNull();
    expect(weekOf(term, weekRange(term, 10).endMs + 86_400_000)).toBeNull();
  });
});
