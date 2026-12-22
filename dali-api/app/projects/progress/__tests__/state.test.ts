import { describe, expect, it, vi } from "vitest";
import {
  activeFilterCount,
  applyFilters,
  applyFiltersToParams,
  applySideToParams,
  availableViews,
  defaultDisplayPrefs,
  displayStorageKey,
  filterFields,
  NO_FILTERS,
  formatSprintParam,
  groupOptions,
  listColumns,
  parseFilters,
  parseGroup,
  parseSide,
  parseSprintParam,
  parseView,
  readStoredDisplayPrefs,
  resolveDisplayPrefs,
  resolveSelectedSprint,
  allSprintsAvailable,
  isAllSprintsParam,
  sanitizeDisplayPrefs,
  writeStoredDisplayPrefs,
  applyPlanFilters,
  availableSides,
  hasActiveFilters,
  layoutForSide,
  layoutsFor,
  NO_STORY,
  sideOf,
} from "../state";
import type { FlatSprint } from "../sprints";
import type { ProgressTask } from "../types";

const params = (q: string) => new URLSearchParams(q);
const DAY = 86_400_000;

function sprint(n: number, startsOn: number): FlatSprint {
  return { number: n, startsOn, endsOn: startsOn + 6 * DAY, dueDefault: startsOn + 6 * DAY, termId: "t", termCode: "26F" };
}

function task(over: Partial<ProgressTask>): ProgressTask {
  return {
    id: "t1",
    status: "Todo",
    dueAt: null,
    storyId: null,
    assignees: [],
    offeringId: null,
    ...over,
  } as ProgressTask;
}

describe("views", () => {
  it("defaults to board and rejects unknown values", () => {
    expect(parseView(null, "Standard")).toBe("board");
    expect(parseView("nope", "Standard")).toBe("board");
    expect(parseView("timeline", "Standard")).toBe("timeline");
  });

  it("has no timeline on the alumni outreach board", () => {
    expect(availableViews("AlumniOutreach")).toEqual(["board", "list"]);
    expect(parseView("timeline", "AlumniOutreach")).toBe("board");
  });

  it("has no timeline on the Core board", () => {
    expect(availableViews("CoreBoard")).toEqual(["board", "list"]);
    expect(parseView("timeline", "CoreBoard")).toBe("board");
  });
});

describe("sprint param", () => {
  const sprints = [sprint(1, Date.UTC(2026, 9, 5)), sprint(2, Date.UTC(2026, 9, 12)), sprint(3, Date.UTC(2026, 9, 19))];

  it("round-trips a start date", () => {
    const ms = Date.UTC(2026, 9, 12);
    expect(formatSprintParam(ms)).toBe("2026-10-12");
    expect(parseSprintParam("2026-10-12")).toBe(ms);
    expect(parseSprintParam("garbage")).toBeNull();
    expect(parseSprintParam("2026-13-45")).toBeNull();
  });

  it("selects the param sprint, else the current one, else the last", () => {
    expect(resolveSelectedSprint(sprints[0]!.startsOn, sprints, sprints[1]!.startsOn)?.number).toBe(1);
    expect(resolveSelectedSprint(null, sprints, sprints[1]!.startsOn)?.number).toBe(2);
    expect(resolveSelectedSprint(123, sprints, sprints[1]!.startsOn)?.number).toBe(2);
    expect(resolveSelectedSprint(null, sprints, null)?.number).toBe(3);
    expect(resolveSelectedSprint(null, [], null)).toBeNull();
  });
});

describe("all sprints", () => {
  it("recognises the all value and ignores it as a date", () => {
    expect(isAllSprintsParam("all")).toBe(true);
    expect(isAllSprintsParam("2026-11-02")).toBe(false);
    expect(isAllSprintsParam(null)).toBe(false);
    expect(parseSprintParam("all")).toBeNull();
  });

  it("is offered on the list only", () => {
    expect(allSprintsAvailable("list")).toBe(true);
    expect(allSprintsAvailable("board")).toBe(false);
    expect(allSprintsAvailable("timeline")).toBe(false);
  });
});

describe("group by", () => {
  it("offers the options for each board kind", () => {
    expect(groupOptions("Standard")).toEqual(["status", "story", "owner"]);
    expect(groupOptions("CoreBoard")).toEqual(["status", "owner"]);
    expect(groupOptions("EducationBoard")).toEqual(["status", "offering", "owner"]);
  });

  it("ignores a group the board kind does not offer", () => {
    expect(parseGroup("story", "CoreBoard")).toBeNull();
    expect(parseGroup("owner", "CoreBoard")).toBe("owner");
  });
});

describe("filters", () => {
  it("parses owners, story and overdue", () => {
    const f = parseFilters(params("owner=a,b&story=s1&overdue=1"), "Standard");
    expect(f).toEqual({ owners: ["a", "b"], story: "s1", epic: null, offering: null, initiative: null, query: "", overdue: true, dependencies: null });
    expect(activeFilterCount(f)).toBe(3);
  });

  it("drops fields the board kind does not have", () => {
    const f = parseFilters(params("owner=a&story=s1&offering=o1"), "CoreBoard");
    expect(f).toEqual({ owners: ["a"], story: null, epic: null, offering: null, initiative: null, query: "", overdue: false, dependencies: null });
    expect(filterFields("EducationBoard")).toEqual(["owner", "offering", "overdue", "dependencies"]);
  });

  it("parses, writes and counts the epic filter and the No story value on standard boards", () => {
    const f = parseFilters(params("epic=e1&story=none"), "Standard");
    expect(f).toMatchObject({ epic: "e1", story: NO_STORY });
    expect(activeFilterCount(f)).toBe(2);
    expect(parseFilters(params("epic=e1"), "CoreBoard").epic).toBeNull();
    expect(filterFields("Standard")).toEqual(["owner", "epic", "story", "overdue", "dependencies"]);
    const p = params("view=list&epic=e1&story=none");
    applyFiltersToParams(p, NO_FILTERS);
    expect(p.get("epic")).toBeNull();
    expect(p.get("story")).toBeNull();
  });

  it("narrows to an epic's tasks with no story", () => {
    const tasks = [
      task({ id: "a", epicId: "e1", storyId: "s1" }),
      task({ id: "b", epicId: "e1", storyId: null }),
      task({ id: "c", epicId: "e2", storyId: null }),
      task({ id: "d", epicId: null, storyId: null }),
    ];
    const today = Date.UTC(2026, 10, 10);
    expect(applyFilters(tasks, { ...NO_FILTERS, epic: "e1" }, today).map((t) => t.id)).toEqual(["a", "b"]);
    expect(applyFilters(tasks, { ...NO_FILTERS, story: NO_STORY }, today).map((t) => t.id)).toEqual(["b", "c", "d"]);
    expect(applyFilters(tasks, { ...NO_FILTERS, epic: "e1", story: NO_STORY }, today).map((t) => t.id)).toEqual(["b"]);
  });

  it("knows when any filter or search is on", () => {
    expect(hasActiveFilters(NO_FILTERS)).toBe(false);
    expect(hasActiveFilters({ ...NO_FILTERS, owners: ["u1"] })).toBe(true);
    expect(hasActiveFilters({ ...NO_FILTERS, epic: "e1" })).toBe(true);
    expect(hasActiveFilters({ ...NO_FILTERS, query: "x" })).toBe(true);
    expect(hasActiveFilters({ ...NO_FILTERS, initiative: "e1" })).toBe(true);
  });

  it("writes and clears params", () => {
    const p = params("view=list&owner=a");
    applyFiltersToParams(p, { ...NO_FILTERS, story: "s2" });
    expect(p.get("owner")).toBeNull();
    expect(p.get("story")).toBe("s2");
    expect(p.get("view")).toBe("list");
  });

  it("narrows tasks", () => {
    const today = Date.UTC(2026, 10, 10);
    const tasks = [
      task({ id: "a", assignees: [{ id: "u1", name: "Ada" }], storyId: "s1", dueAt: new Date(today - DAY).toISOString() }),
      task({ id: "b", assignees: [{ id: "u2", name: "Bo" }], dueAt: new Date(today - DAY).toISOString(), status: "Done" }),
      task({ id: "c", assignees: [], dueAt: new Date(today + DAY).toISOString() }),
    ];
    const none = NO_FILTERS;
    expect(applyFilters(tasks, none, today)).toHaveLength(3);
    expect(applyFilters(tasks, { ...none, owners: ["u1"] }, today).map((t) => t.id)).toEqual(["a"]);
    expect(applyFilters(tasks, { ...none, story: "s1" }, today).map((t) => t.id)).toEqual(["a"]);
    expect(applyFilters(tasks, { ...none, overdue: true }, today).map((t) => t.id)).toEqual(["a"]);
  });
});

describe("side panel", () => {
  it("parses typed panels", () => {
    expect(parseSide(params("side=task:abc"))).toEqual({ type: "task", id: "abc" });
    expect(parseSide(params("side=story:s_1"))).toEqual({ type: "story", id: "s_1" });
    expect(parseSide(params("side=epic:e1"))).toEqual({ type: "epic", id: "e1" });
  });

  it("rejects unknown types and bad ids", () => {
    expect(parseSide(params("side=doc:abc"))).toBeNull();
    expect(parseSide(params("side=task:"))).toBeNull();
    expect(parseSide(params("side=task:a/b"))).toBeNull();
  });

  it("treats ?task= as an alias for side=task", () => {
    expect(parseSide(params("task=t9"))).toEqual({ type: "task", id: "t9" });
  });

  it("prefers ?side= over the alias", () => {
    expect(parseSide(params("task=t9&side=story:s1"))).toEqual({ type: "story", id: "s1" });
  });

  it("opening replaces the alias and closing clears both", () => {
    const p = params("task=t9&view=list");
    applySideToParams(p, { type: "story", id: "s1" });
    expect(p.get("task")).toBeNull();
    expect(p.get("side")).toBe("story:s1");
    applySideToParams(p, null);
    expect(p.get("side")).toBeNull();
    expect(p.get("view")).toBe("list");
  });
});

describe("views by side", () => {
  const KINDS = ["Standard", "EducationBoard", "CoreBoard", "AlumniOutreach"] as const;

  it("derives the side from the view", () => {
    expect(["board", "list", "timeline", "outline"].map((v) => sideOf(v as never))).toEqual(["tasks", "tasks", "plan", "plan"]);
  });

  it("offers Outline only on Standard boards with the epic flag on", () => {
    expect(availableViews("Standard", true)).toEqual(["board", "list", "timeline", "outline"]);
    expect(availableViews("Standard", false)).toEqual(["board", "list", "timeline"]);
    expect(availableViews("Standard")).toEqual(["board", "list", "timeline"]);
    expect(availableViews("EducationBoard", true)).toEqual(["board", "list", "timeline"]);
    for (const kind of ["CoreBoard", "AlumniOutreach"] as const) expect(availableViews(kind, true)).toEqual(["board", "list"]);
  });

  it("gives Standard and Education both sides and Core and Outreach only Tasks", () => {
    expect(availableSides("Standard", true)).toEqual(["tasks", "plan"]);
    expect(availableSides("EducationBoard", true)).toEqual(["tasks", "plan"]);
    expect(availableSides("CoreBoard", true)).toEqual(["tasks"]);
    expect(availableSides("AlumniOutreach", true)).toEqual(["tasks"]);
  });

  it("lists the layouts of each side per kind", () => {
    expect(layoutsFor("tasks", "Standard", true)).toEqual(["board", "list"]);
    expect(layoutsFor("plan", "Standard", true)).toEqual(["timeline", "outline"]);
    expect(layoutsFor("plan", "Standard", false)).toEqual(["timeline"]);
    expect(layoutsFor("plan", "EducationBoard", true)).toEqual(["timeline"]);
    expect(layoutsFor("plan", "CoreBoard", true)).toEqual([]);
  });

  it("parses old links and new values for every kind", () => {
    expect(parseView("timeline", "Standard", true)).toBe("timeline");
    expect(parseView("list", "Standard", true)).toBe("list");
    expect(parseView("outline", "Standard", true)).toBe("outline");
    expect(parseView("outline", "Standard", false)).toBe("board");
    expect(parseView("outline", "EducationBoard", true)).toBe("board");
    expect(parseView("timeline", "EducationBoard", true)).toBe("timeline");
    for (const kind of ["CoreBoard", "AlumniOutreach"] as const) {
      expect(parseView("timeline", kind, true)).toBe("board");
      expect(parseView("outline", kind, true)).toBe("board");
      expect(parseView("list", kind, true)).toBe("list");
    }
    for (const kind of KINDS) expect(parseView("nope", kind, true)).toBe("board");
  });

  it("returns to the remembered layout of a side, falling back to the first available one", () => {
    expect(layoutForSide("plan", { tasks: "list", plan: "outline" }, "Standard", true)).toBe("outline");
    expect(layoutForSide("tasks", { tasks: "list", plan: "outline" }, "Standard", true)).toBe("list");
    expect(layoutForSide("plan", { tasks: "board", plan: "outline" }, "Standard", false)).toBe("timeline");
    expect(layoutForSide("plan", { tasks: "board", plan: "outline" }, "EducationBoard", true)).toBe("timeline");
  });
});

describe("display prefs layouts", () => {
  it("defaults to Board for Tasks and Timeline for Plan with no collapsed epics", () => {
    const d = defaultDisplayPrefs("Standard");
    expect(d.layouts).toEqual({ tasks: "board", plan: "timeline" });
    expect(d.collapsedEpics).toEqual({});
  });

  it("maps a stored listMode of plan to Outline once and drops the key", () => {
    const migrated = sanitizeDisplayPrefs({ listMode: "plan", showDone: false }, "Standard");
    expect(migrated.layouts.plan).toBe("outline");
    expect(migrated.showDone).toBe(false);
    expect("listMode" in migrated).toBe(false);
    const later = sanitizeDisplayPrefs({ listMode: "plan", layouts: { plan: "timeline", tasks: "list" } }, "Standard");
    expect(later.layouts).toEqual({ tasks: "list", plan: "timeline" });
  });

  it("ignores other listMode values and invalid layouts", () => {
    expect(sanitizeDisplayPrefs({ listMode: "tasks" }, "Standard").layouts).toEqual({ tasks: "board", plan: "timeline" });
    expect(sanitizeDisplayPrefs({ layouts: { tasks: "timeline", plan: "list" } }, "Standard").layouts).toEqual({ tasks: "board", plan: "timeline" });
  });

  it("sanitizes collapsed epics, plan columns and the timeline display options", () => {
    const stored = sanitizeDisplayPrefs(
      { collapsedEpics: { e1: true, e2: false, e3: "yes", "bad id": true }, planColumns: { owner: false, status: "no" }, expandStories: true, showMilestones: "x" },
      "Standard",
    );
    expect(stored.collapsedEpics).toEqual({ e1: true, e2: false });
    expect(stored.planColumns).toEqual({ status: true, sprints: true, done: true, owner: false });
    expect(stored.expandStories).toBe(true);
    expect(stored.showMilestones).toBe(true);
    expect(sanitizeDisplayPrefs({ collapsedEpics: ["e1"] }, "Standard").collapsedEpics).toEqual({});
  });

  it("hides archived epics and stories by default and keeps the stored choice", () => {
    expect(defaultDisplayPrefs("Standard").showArchived).toBe(false);
    expect(sanitizeDisplayPrefs({ showArchived: true }, "Standard").showArchived).toBe(true);
    expect(sanitizeDisplayPrefs({ showArchived: "yes" }, "Standard").showArchived).toBe(false);
  });

  it("keeps collapsed epics per board in storage", () => {
    const data = new Map<string, string>();
    const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
    writeStoredDisplayPrefs("p1", { ...defaultDisplayPrefs("Standard"), collapsedEpics: { e1: true } }, storage);
    expect(readStoredDisplayPrefs("p1", "Standard", storage).collapsedEpics).toEqual({ e1: true });
    expect(readStoredDisplayPrefs("p2", "Standard", storage).collapsedEpics).toEqual({});
  });
});

describe("display prefs", () => {
  it("defaults per spec", () => {
    const d = defaultDisplayPrefs("Standard");
    expect(d.group).toBe("status");
    expect(d.cardFields).toEqual({ parent: true, owner: true, deadline: true, carry: true, status: true, email: true });
    expect(d.showEmptyGroups).toBe(false);
    expect(d.showDone).toBe(true);
    expect(d.columns.epic).toBe(false);
    expect(d.columns.moved).toBe(true);
  });

  it("never lists Task as a hideable column", () => {
    for (const kind of ["Standard", "CoreBoard", "EducationBoard"] as const) {
      expect(listColumns(kind)).not.toContain("task");
    }
    expect(listColumns("CoreBoard")).not.toContain("epic");
    expect(listColumns("EducationBoard")).toContain("offering");
  });

  it("keeps valid stored values and repairs bad ones", () => {
    const stored = sanitizeDisplayPrefs(
      { group: "story", showDone: false, cardFields: { owner: false, parent: "yes" }, columns: { epic: true } },
      "Standard",
    );
    expect(stored.group).toBe("story");
    expect(stored.showDone).toBe(false);
    expect(stored.cardFields.owner).toBe(false);
    expect(stored.cardFields.parent).toBe(true);
    expect(stored.columns.epic).toBe(true);
    expect(sanitizeDisplayPrefs({ group: "story" }, "CoreBoard").group).toBe("status");
    expect(sanitizeDisplayPrefs("junk", "Standard")).toEqual(defaultDisplayPrefs("Standard"));
  });

  it("lets the URL group win over the stored one", () => {
    const stored = { ...defaultDisplayPrefs("Standard"), group: "owner" as const };
    expect(resolveDisplayPrefs(stored, params("group=story"), "Standard").group).toBe("story");
    expect(resolveDisplayPrefs(stored, params(""), "Standard").group).toBe("owner");
    expect(resolveDisplayPrefs(stored, params("group=offering"), "Standard").group).toBe("owner");
  });

  it("round-trips through storage per board", () => {
    const data = new Map<string, string>();
    const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
    const next = { ...defaultDisplayPrefs("Standard"), showDone: false };
    writeStoredDisplayPrefs("p1", next, storage);
    expect(data.has(displayStorageKey("p1"))).toBe(true);
    expect(readStoredDisplayPrefs("p1", "Standard", storage).showDone).toBe(false);
    expect(readStoredDisplayPrefs("p2", "Standard", storage).showDone).toBe(true);
  });

  it("falls back to defaults when storage throws or holds junk", () => {
    const throwing = {
      getItem: vi.fn(() => {
        throw new Error("blocked");
      }),
      setItem: vi.fn(() => {
        throw new Error("blocked");
      }),
    };
    expect(readStoredDisplayPrefs("p1", "Standard", throwing)).toEqual(defaultDisplayPrefs("Standard"));
    expect(() => writeStoredDisplayPrefs("p1", defaultDisplayPrefs("Standard"), throwing)).not.toThrow();
    const junk = { getItem: () => "{not json", setItem: () => undefined };
    expect(readStoredDisplayPrefs("p1", "Standard", junk)).toEqual(defaultDisplayPrefs("Standard"));
    expect(readStoredDisplayPrefs("p1", "Standard", null)).toEqual(defaultDisplayPrefs("Standard"));
  });
});

describe("outreach filters", () => {
  it("reads initiative and search only on the outreach board", () => {
    const p = params("initiative=e1&q=%20ada%20&owner=a");
    expect(parseFilters(p, "AlumniOutreach")).toMatchObject({ initiative: "e1", query: "ada", owners: ["a"] });
    expect(parseFilters(p, "Standard")).toMatchObject({ initiative: null, query: "" });
  });

  it("writes and clears the initiative and search params", () => {
    const p = params("initiative=e1&q=ada");
    applyFiltersToParams(p, { ...NO_FILTERS, initiative: "e2", query: "grace" });
    expect(p.get("initiative")).toBe("e2");
    expect(p.get("q")).toBe("grace");
    applyFiltersToParams(p, NO_FILTERS);
    expect(p.has("initiative")).toBe(false);
    expect(p.has("q")).toBe(false);
  });

  it("narrows tasks to one initiative and to a title search", () => {
    const tasks = [
      task({ id: "a", epicId: "e1", title: "Ada Lovelace · Panelist" }),
      task({ id: "b", epicId: "e2", title: "Grace Hopper · Panelist" }),
    ];
    const today = Date.UTC(2026, 10, 10);
    expect(applyFilters(tasks, { ...NO_FILTERS, initiative: "e2" }, today).map((t) => t.id)).toEqual(["b"]);
    expect(applyFilters(tasks, { ...NO_FILTERS, query: "LOVE" }, today).map((t) => t.id)).toEqual(["a"]);
  });
});


describe("applyPlanFilters", () => {
  const epics = [
    { id: "e1", stories: [{ id: "s1" }, { id: "s2" }] },
    { id: "e2", stories: [{ id: "s3" }] },
    { id: "e3", stories: [] },
  ];
  const tasks = [
    task({ id: "a", storyId: "s1", epicId: "e1", assignees: [{ id: "u1", name: "Ada" }] }),
    task({ id: "b", storyId: "s3", epicId: "e2", assignees: [{ id: "u2", name: "Alan" }] }),
    task({ id: "c", storyId: null, epicId: "e3", assignees: [{ id: "u1", name: "Ada" }] }),
    task({ id: "d", storyId: "s2", epicId: "e1", dueAt: "2020-01-01T00:00:00.000Z" }),
  ];
  const ids = (list: readonly { id: string }[]) => list.map((e) => e.id);
  const NOW = Date.UTC(2026, 9, 26);

  it("returns every epic with no filters", () => {
    expect(ids(applyPlanFilters(epics, tasks, NO_FILTERS, NOW))).toEqual(["e1", "e2", "e3"]);
  });

  it("filters by epic", () => {
    expect(ids(applyPlanFilters(epics, tasks, { ...NO_FILTERS, epic: "e2" }, NOW))).toEqual(["e2"]);
  });

  it("filters by story and keeps only that story under its epic", () => {
    const out = applyPlanFilters(epics, tasks, { ...NO_FILTERS, story: "s2" }, NOW);
    expect(ids(out)).toEqual(["e1"]);
    expect(ids(out[0]!.stories)).toEqual(["s2"]);
  });

  it("leaves rows alone for the No story filter", () => {
    expect(ids(applyPlanFilters(epics, tasks, { ...NO_FILTERS, story: NO_STORY }, NOW))).toEqual(["e1", "e2", "e3"]);
  });

  it("filters by owner, keeping epics with loose owned tasks and dropping empty ones", () => {
    const out = applyPlanFilters(epics, tasks, { ...NO_FILTERS, owners: ["u1"] }, NOW);
    expect(ids(out)).toEqual(["e1", "e3"]);
    expect(ids(out[0]!.stories)).toEqual(["s1"]);
  });

  it("filters to overdue tasks", () => {
    const out = applyPlanFilters(epics, tasks, { ...NO_FILTERS, overdue: true }, NOW);
    expect(ids(out)).toEqual(["e1"]);
    expect(ids(out[0]!.stories)).toEqual(["s2"]);
  });
});
