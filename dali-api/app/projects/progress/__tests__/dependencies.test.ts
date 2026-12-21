import { describe, expect, it } from "vitest";
import { buildDependencyIndex, type DependencyNode } from "~/projects/lib/blocked";
import { progressDependencyIndex } from "../dependencies";
import { filterPlanRowsByDependencies, type PlanEpicRow } from "../list/plan-model";
import {
  NO_FILTERS,
  activeFilterCount,
  applyFilters,
  applyFiltersToParams,
  defaultDisplayPrefs,
  filterFields,
  hasActiveFilters,
  parseFilters,
  sanitizeDisplayPrefs,
} from "../state";
import { filterRowsByDependencies, type TimelineRow } from "../timeline/sources";
import type { ProgressTask } from "../types";

const params = (q: string) => new URLSearchParams(q);
const node = (id: string, status: string, dependsOn: string[] = []): DependencyNode => ({ id, title: id, status, dependsOn });

function task(id: string, status: ProgressTask["status"], dependsOn: string[] = []): ProgressTask {
  return { id, title: id, status, dependsOn, assignees: [], storyId: null, epicId: null, offeringId: null, dueAt: null } as unknown as ProgressTask;
}

describe("dependencies filter params", () => {
  it("parses blocked and blocking on Standard and Core, ignores anything else", () => {
    expect(parseFilters(params("deps=blocked"), "Standard").dependencies).toBe("blocked");
    expect(parseFilters(params("deps=blocking"), "CoreBoard").dependencies).toBe("blocking");
    expect(parseFilters(params("deps=other"), "Standard").dependencies).toBeNull();
    expect(parseFilters(params("deps=blocked"), "EducationBoard").dependencies).toBeNull();
    expect(parseFilters(params("deps=blocked"), "AlumniOutreach").dependencies).toBeNull();
  });

  it("offers the field on Standard and Core only", () => {
    expect(filterFields("Standard")).toContain("dependencies");
    expect(filterFields("CoreBoard")).toContain("dependencies");
    expect(filterFields("EducationBoard")).not.toContain("dependencies");
  });

  it("writes, clears and counts it", () => {
    const p = params("view=list");
    applyFiltersToParams(p, { ...NO_FILTERS, dependencies: "blocked" });
    expect(p.get("deps")).toBe("blocked");
    expect(activeFilterCount({ ...NO_FILTERS, dependencies: "blocked" })).toBe(1);
    expect(hasActiveFilters({ ...NO_FILTERS, dependencies: "blocking" })).toBe(true);
    applyFiltersToParams(p, NO_FILTERS);
    expect(p.get("deps")).toBeNull();
  });
});

describe("applyFilters dependencies", () => {
  const tasks = [task("a", "InProgress"), task("b", "Todo", ["a"]), task("c", "Todo", ["done"]), task("done", "Done"), task("d", "Todo", ["b"])];
  const index = buildDependencyIndex(tasks.map((t) => node(t.id, t.status, t.dependsOn)));
  const ids = (filters: Partial<typeof NO_FILTERS>) => applyFilters(tasks, { ...NO_FILTERS, ...filters }, 0, index).map((t) => t.id);

  it("keeps everything with no dependencies filter", () => {
    expect(ids({})).toHaveLength(5);
  });

  it("blocked keeps tasks waiting on something not done", () => {
    expect(ids({ dependencies: "blocked" })).toEqual(["b", "d"]);
  });

  it("blocking keeps open tasks an open task waits on", () => {
    expect(ids({ dependencies: "blocking" })).toEqual(["a", "b"]);
  });

  it("combines with the other filters", () => {
    expect(ids({ dependencies: "blocked", owners: ["nobody"] })).toEqual([]);
  });
});

describe("Blocked by list column", () => {
  it("exists on Standard and Core and is off by default", () => {
    expect(defaultDisplayPrefs("Standard").columns.blockedBy).toBe(false);
    expect(defaultDisplayPrefs("CoreBoard").columns.blockedBy).toBe(false);
    expect(defaultDisplayPrefs("EducationBoard").columns).not.toHaveProperty("blockedBy");
  });

  it("keeps a stored choice to show it", () => {
    expect(sanitizeDisplayPrefs({ columns: { blockedBy: true } }, "Standard").columns.blockedBy).toBe(true);
  });
});

describe("progressDependencyIndex", () => {
  const index = progressDependencyIndex({
    tasks: [task("t1", "Todo", ["t0"]), task("t0", "Done")],
    options: {
      epics: [
        { id: "e1", title: "Accounts", termIds: [] },
        { id: "e2", title: "Search", termIds: [], archived: true },
      ],
      stories: [{ id: "s1", title: "Login", epicId: "e1" }],
    },
    timeline: {
      epics: [{ id: "e1", title: "Accounts", startsAt: null, endsAt: null, dependsOn: ["e2"], stories: [{ id: "s1", title: "Login", startsAt: null, endsAt: null, tasks: [], dependsOn: [] }], tasks: [] }],
      terms: [],
    },
    rollups: { epics: { e1: { computed: "Todo", override: null, effective: "Todo" } }, stories: {} },
  });

  it("reads task, epic and story nodes with rollup statuses", () => {
    expect(index.get("t1")?.dependsOn).toEqual(["t0"]);
    expect(index.get("e1")).toMatchObject({ status: "Todo", dependsOn: ["e2"] });
    expect(index.get("s1")?.status).toBe("Backlog");
  });

  it("flags archived epics so they never block", () => {
    expect(index.get("e2")?.archived).toBe(true);
  });
});

const planRow = (id: string, stories: string[]): PlanEpicRow =>
  ({
    id,
    title: id,
    status: "Todo",
    sprints: null,
    tasks: { done: 0, total: 0 },
    owner: null,
    archived: false,
    collapsed: false,
    stories: stories.map((s) => ({ id: s, title: s })),
    loose: { done: 0, total: 1, listed: 1 },
  }) as unknown as PlanEpicRow;

describe("filterPlanRowsByDependencies", () => {
  const index = buildDependencyIndex([
    node("e1", "InProgress"),
    node("e2", "Todo", ["e1"]),
    node("e3", "Todo"),
    node("s1", "Todo"),
    node("s2", "Todo", ["s1"]),
  ]);
  const rows = [planRow("e1", []), planRow("e2", ["s9"]), planRow("e3", ["s1", "s2"])];

  it("returns every row with no filter", () => {
    expect(filterPlanRowsByDependencies(rows, null, index)).toHaveLength(3);
  });

  it("blocked keeps a blocked epic with all its stories and a parent of a blocked story with only that story", () => {
    const out = filterPlanRowsByDependencies(rows, "blocked", index);
    expect(out.map((r) => r.id)).toEqual(["e2", "e3"]);
    expect(out[0]!.stories.map((s) => s.id)).toEqual(["s9"]);
    expect(out[1]!.stories.map((s) => s.id)).toEqual(["s2"]);
    expect(out[1]!.loose.listed).toBe(0);
  });

  it("blocking keeps what open work waits on", () => {
    const out = filterPlanRowsByDependencies(rows, "blocking", index);
    expect(out.map((r) => r.id)).toEqual(["e1", "e3"]);
    expect(out[1]!.stories.map((s) => s.id)).toEqual(["s1"]);
  });
});

const timelineRow = (id: string, children: TimelineRow[] = []): TimelineRow => ({ id, kind: children.length ? "epic" : "story", children }) as unknown as TimelineRow;

describe("filterRowsByDependencies", () => {
  const index = buildDependencyIndex([node("e1", "Todo"), node("e2", "Todo", ["e1"]), node("s1", "Todo"), node("s2", "Todo", ["s1"])]);

  it("keeps blocked epics and blocked stories under a plain epic", () => {
    const rows = [timelineRow("e1", [timelineRow("s1"), timelineRow("s2")]), timelineRow("e2")];
    const out = filterRowsByDependencies(rows, "blocked", index);
    expect(out.map((r) => r.id)).toEqual(["e1", "e2"]);
    expect(out[0]!.children.map((c) => c.id)).toEqual(["s2"]);
  });

  it("drops an epic nothing matches in", () => {
    expect(filterRowsByDependencies([timelineRow("e1", [timelineRow("s1")])], "blocked", index)).toEqual([]);
  });
});
