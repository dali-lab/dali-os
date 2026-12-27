import { describe, expect, it } from "vitest";
import {
  DEFAULT_LIST_SORT,
  buildListLookups,
  deadlineTone,
  nextListSort,
  scopeListTasks,
  sortListTasks,
  visibleListColumns,
} from "../list-model";
import { defaultDisplayPrefs } from "../../state";
import type { ProgressTask } from "../../types";

const DAY = 86_400_000;
const today = Date.UTC(2026, 10, 10);

function task(over: Partial<ProgressTask> & { id: string }): ProgressTask {
  return {
    title: over.id,
    status: "Todo",
    dueAt: null,
    storyId: null,
    epicId: null,
    assignees: [],
    sprintStartsOn: null,
    carryCount: 0,
    offeringId: null,
    ...over,
  } as unknown as ProgressTask;
}

const lookups = buildListLookups(
  {
    stories: [
      { id: "s1", title: "Beta story", epicId: "e1" },
      { id: "s2", title: "Alpha story", epicId: "e1" },
    ],
    epics: [{ id: "e1", title: "Epic", termIds: [] }],
    offerings: [{ id: "o1", name: "Offering one" }],
  },
  [{ startsOn: today, number: 7 }],
);

const ids = (ts: ProgressTask[]) => ts.map((t) => t.id);

describe("buildListLookups archived sets", () => {
  it("collects archived story and epic ids", () => {
    const out = buildListLookups(
      {
        stories: [
          { id: "s1", title: "Live", epicId: "e1" },
          { id: "s2", title: "Old", epicId: "e2", archived: true },
        ],
        epics: [
          { id: "e1", title: "Live", termIds: [] },
          { id: "e2", title: "Old", termIds: [], archived: true },
        ],
      },
      [],
    );
    expect([...out.archivedStories]).toEqual(["s2"]);
    expect([...out.archivedEpics]).toEqual(["e2"]);
  });
});

describe("list sorting", () => {
  const tasks = [
    task({ id: "a", title: "Charlie", status: "Done", dueAt: new Date(today + 3 * DAY).toISOString(), storyId: "s1", carryCount: 1, assignees: [{ id: "u2", name: "Zed" }], sprintStartsOn: today + 7 * DAY }),
    task({ id: "b", title: "alpha", status: "Todo", dueAt: new Date(today + DAY).toISOString(), storyId: "s2", carryCount: 3, assignees: [{ id: "u1", name: "Ada" }], sprintStartsOn: today }),
    task({ id: "c", title: "Bravo", status: "InProgress", dueAt: null }),
  ];

  it("defaults to deadline ascending with undated tasks last", () => {
    expect(DEFAULT_LIST_SORT).toEqual({ key: "deadline", dir: "asc" });
    expect(ids(sortListTasks(tasks, DEFAULT_LIST_SORT, lookups))).toEqual(["b", "a", "c"]);
  });

  it("keeps undated tasks last when deadline is descending", () => {
    expect(ids(sortListTasks(tasks, { key: "deadline", dir: "desc" }, lookups))).toEqual(["a", "b", "c"]);
  });

  it.each([
    ["task", ["b", "c", "a"]],
    ["story", ["b", "a", "c"]],
    ["status", ["b", "c", "a"]],
    ["sprint", ["b", "a", "c"]],
    ["owner", ["b", "a", "c"]],
    ["moved", ["c", "a", "b"]],
  ] as const)("sorts by %s ascending", (key, expected) => {
    expect(ids(sortListTasks(tasks, { key, dir: "asc" }, lookups))).toEqual(expected);
  });

  it("reverses a column on a second click and starts moved count highest first", () => {
    expect(nextListSort({ key: "deadline", dir: "asc" }, "deadline")).toEqual({ key: "deadline", dir: "desc" });
    expect(nextListSort({ key: "deadline", dir: "asc" }, "owner")).toEqual({ key: "owner", dir: "asc" });
    expect(nextListSort({ key: "deadline", dir: "asc" }, "moved")).toEqual({ key: "moved", dir: "desc" });
  });

  it("sorts epic and offering by name", () => {
    const rows = [task({ id: "x", epicId: "e1", offeringId: "o1" }), task({ id: "y" })];
    expect(ids(sortListTasks(rows, { key: "epic", dir: "asc" }, lookups))).toEqual(["x", "y"]);
    expect(ids(sortListTasks(rows, { key: "offering", dir: "desc" }, lookups))).toEqual(["x", "y"]);
  });
});

describe("list scoping", () => {
  const rows = [
    task({ id: "in", sprintStartsOn: today }),
    task({ id: "other", sprintStartsOn: today + 7 * DAY }),
    task({ id: "done", status: "Done", sprintStartsOn: today }),
    task({ id: "none" }),
  ];

  it("scopes to the selected sprint and hides done when Show done is off", () => {
    expect(ids(scopeListTasks(rows, today, true))).toEqual(["in", "done"]);
    expect(ids(scopeListTasks(rows, today, false))).toEqual(["in"]);
  });

  it("hides only the policy's statuses when the toggle is off", () => {
    const mixed = [task({ id: "ok", status: "Done" }), task({ id: "no", status: "Cancelled" }), task({ id: "todo" })];
    expect(ids(scopeListTasks(mixed, null, false, ["Cancelled"]))).toEqual(["ok", "todo"]);
    expect(ids(scopeListTasks(mixed, null, false))).toEqual(["todo"]);
  });

  it("shows every task when no sprint is selected", () => {
    expect(ids(scopeListTasks(rows, null, true))).toHaveLength(4);
  });
});

describe("list columns", () => {
  it("shows Epic off by default and honors toggles", () => {
    const prefs = defaultDisplayPrefs("Standard");
    expect(visibleListColumns("Standard", prefs)).toEqual(["story", "status", "sprint", "deadline", "owner", "moved"]);
    expect(visibleListColumns("Standard", { columns: { ...prefs.columns, epic: true, owner: false } })).toContain("epic");
    expect(visibleListColumns("Standard", { columns: { ...prefs.columns, owner: false } })).not.toContain("owner");
  });

  it("never lists Task as a toggleable column", () => {
    for (const kind of ["Standard", "CoreBoard", "EducationBoard"] as const) {
      expect(visibleListColumns(kind, defaultDisplayPrefs(kind))).not.toContain("task" as never);
    }
  });

  it("uses Offering instead of Story on the Education board", () => {
    expect(visibleListColumns("EducationBoard", defaultDisplayPrefs("EducationBoard"))).toEqual(["offering", "status", "deadline", "owner"]);
  });
});

describe("deadline tone", () => {
  const due = (days: number, status = "Todo") => ({ dueAt: new Date(today + days * DAY).toISOString(), status }) as never;
  it("marks past deadlines overdue and the next two days soon", () => {
    expect(deadlineTone(due(-1), today)).toBe("overdue");
    expect(deadlineTone(due(0), today)).toBe("soon");
    expect(deadlineTone(due(2), today)).toBe("soon");
    expect(deadlineTone(due(3), today)).toBeNull();
  });
  it("ignores finished and undated tasks", () => {
    expect(deadlineTone(due(-5, "Done"), today)).toBeNull();
    expect(deadlineTone({ dueAt: null, status: "Todo" } as never, today)).toBeNull();
  });
});
