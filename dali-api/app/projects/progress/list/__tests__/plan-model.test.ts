import { describe, expect, it } from "vitest";
import type { BoardEpic, BoardStory } from "~/projects/lib/task-board";
import type { FlatSprint } from "../../sprints";
import type { ProgressRollup } from "../../types";
import {
  buildPlanRows,
  collapsedByDefault,
  countTasks,
  epicOwner,
  plannedSprints,
  sprintRange,
  storyOwner,
  type PlanTask,
} from "../plan-model";

const WEEK = 7 * 86_400_000;
const sprints: FlatSprint[] = [3, 4, 5, 6, 7, 8].map((number, i) => ({
  number,
  startsOn: i * WEEK,
  endsOn: i * WEEK + 6 * 86_400_000,
  dueDefault: i * WEEK + 6 * 86_400_000,
  termId: "t1",
  termCode: "26F",
}));

function task(over: Partial<PlanTask> & { id: string }): PlanTask {
  return { status: "Todo", epicId: null, storyId: null, sprintStartsOn: null, assignees: [], ...over };
}

const rollup = (effective: ProgressRollup["effective"]): ProgressRollup => ({ computed: effective, override: null, effective });

function build(over: {
  epics?: BoardEpic[];
  stories?: BoardStory[];
  tasks?: PlanTask[];
  rollups?: { stories: Record<string, ProgressRollup>; epics: Record<string, ProgressRollup> };
  collapsed?: Record<string, boolean>;
  filtered?: boolean;
  showArchived?: boolean;
}) {
  return buildPlanRows({
    epics: over.epics ?? [],
    stories: over.stories ?? [],
    tasks: over.tasks ?? [],
    rollups: over.rollups ?? { stories: {}, epics: {} },
    sprints,
    collapsed: over.collapsed ?? {},
    filtered: over.filtered,
    showArchived: over.showArchived,
  });
}

describe("countTasks", () => {
  it("counts done over live tasks and leaves cancelled ones out", () => {
    expect(
      countTasks([task({ id: "a", status: "Done" }), task({ id: "b" }), task({ id: "c", status: "Cancelled" })]),
    ).toEqual({ done: 1, total: 2 });
  });
});

describe("sprintRange", () => {
  it("shows the first and last sprint numbers the tasks fall in", () => {
    expect(sprintRange([task({ id: "a", sprintStartsOn: 5 * WEEK }), task({ id: "b", sprintStartsOn: 0 })], sprints)).toBe("Sprints 3 – 8");
  });

  it("shows one number when every task is in the same sprint", () => {
    expect(sprintRange([task({ id: "a", sprintStartsOn: WEEK })], sprints)).toBe("Sprint 4");
  });

  it("adds term codes when the tasks cross terms", () => {
    const twoTerms: FlatSprint[] = [
      ...sprints,
      { number: 1, startsOn: 20 * WEEK, endsOn: 20 * WEEK + 6 * 86_400_000, dueDefault: 0, termId: "t2", termCode: "27W" },
    ];
    expect(sprintRange([task({ id: "a", sprintStartsOn: 4 * WEEK }), task({ id: "b", sprintStartsOn: 20 * WEEK })], twoTerms)).toBe(
      "Sprints 26F 7 – 27W 1",
    );
  });

  it("is empty when no task has a sprint", () => {
    expect(sprintRange([task({ id: "a" })], sprints)).toBeNull();
  });
});

describe("plannedSprints", () => {
  const iso = (ms: number) => new Date(ms).toISOString();

  it("labels the epic's stored dates with the board's sprint numbers", () => {
    expect(plannedSprints({ startsAt: iso(WEEK), endsAt: iso(3 * WEEK + 2 * 86_400_000) }, [], sprints)).toBe("Sprints 4 – 6");
    expect(plannedSprints({ startsAt: null, endsAt: iso(2 * WEEK) }, [], sprints)).toBe("Sprint 5");
  });

  it("prefers stored dates over where its tasks sit", () => {
    expect(plannedSprints({ startsAt: iso(0), endsAt: iso(86_400_000) }, [task({ id: "a", sprintStartsOn: 5 * WEEK })], sprints)).toBe("Sprint 3");
  });

  it("falls back to its tasks' sprints without stored dates", () => {
    expect(plannedSprints({}, [task({ id: "a", sprintStartsOn: 5 * WEEK }), task({ id: "b", sprintStartsOn: 2 * WEEK })], sprints)).toBe(
      "Sprints 5 – 8",
    );
    expect(plannedSprints({ startsAt: null, endsAt: null }, [], sprints)).toBeNull();
  });
});

describe("epicOwner", () => {
  it("shows the stored owner as First L. and nothing otherwise", () => {
    expect(epicOwner({ owner: { id: "u1", name: "Grace Hopper", image: null } })).toEqual({ label: "Grace H.", derived: false });
    expect(epicOwner({ owner: null })).toBeNull();
    expect(epicOwner({})).toBeNull();
  });
});

describe("storyOwner", () => {
  it("uses the stored owner as First L.", () => {
    expect(storyOwner({ owner: { id: "u1", name: "Grace Hopper", image: null } }, [])).toEqual({ label: "Grace H.", derived: false });
  });

  it("prefers the stored owner over task assignees", () => {
    const tasks = [task({ id: "a", assignees: [{ id: "u2", name: "Ada Lovelace" }] })];
    expect(storyOwner({ owner: { id: "u1", name: "Grace Hopper", image: null } }, tasks)?.label).toBe("Grace H.");
  });

  it("derives unique assignee names from the story's tasks when no owner is stored", () => {
    const tasks = [
      task({ id: "a", assignees: [{ id: "u2", name: "Ada Lovelace" }] }),
      task({ id: "b", assignees: [{ id: "u3", name: "Alan Turing" }, { id: "u2", name: "Ada Lovelace" }] }),
    ];
    expect(storyOwner({ owner: null }, tasks)).toEqual({ label: "Ada L., Alan T.", derived: true });
  });

  it("keeps a single-word name as is", () => {
    expect(storyOwner({}, [task({ id: "a", assignees: [{ id: "u2", name: "Cher" }] })])?.label).toBe("Cher");
  });

  it("is empty with no owner and no assignees", () => {
    expect(storyOwner({ owner: null }, [task({ id: "a" })])).toBeNull();
  });
});

describe("collapsedByDefault", () => {
  it("collapses done and backlog epics only", () => {
    expect(collapsedByDefault("Done")).toBe(true);
    expect(collapsedByDefault("Backlog")).toBe(true);
    expect(collapsedByDefault("InProgress")).toBe(false);
    expect(collapsedByDefault("Todo")).toBe(false);
    expect(collapsedByDefault(null)).toBe(false);
  });
});

describe("buildPlanRows", () => {
  const epics: BoardEpic[] = [
    { id: "e1", title: "Accounts", termIds: [] },
    { id: "e2", title: "Search", termIds: [] },
  ];
  const stories: BoardStory[] = [
    { id: "s1", title: "Sign in", epicId: "e1" },
    { id: "s3", title: "Index", epicId: "e2" },
    { id: "s2", title: "Sign out", epicId: "e1" },
  ];

  it("keeps epic and story order as given and groups stories under their epic", () => {
    const rows = build({ epics, stories });
    expect(rows.map((r) => r.id)).toEqual(["e1", "e2"]);
    expect(rows[0]!.stories.map((s) => s.id)).toEqual(["s1", "s2"]);
    expect(rows[1]!.stories.map((s) => s.id)).toEqual(["s3"]);
  });

  it("leaves out archived epics and archived stories", () => {
    const rows = build({
      epics: [...epics, { id: "e3", title: "Old", termIds: [], archived: true }],
      stories: [...stories, { id: "s4", title: "Gone", epicId: "e1", archived: true }],
    });
    expect(rows.map((r) => r.id)).toEqual(["e1", "e2"]);
    expect(rows[0]!.stories.map((s) => s.id)).toEqual(["s1", "s2"]);
  });

  it("rolls up tasks per story and per epic, with the epic's tasks outside a story counted apart", () => {
    const rows = build({
      epics,
      stories,
      tasks: [
        task({ id: "a", epicId: "e1", storyId: "s1", status: "Done", sprintStartsOn: 0 }),
        task({ id: "b", epicId: "e1", storyId: "s1", sprintStartsOn: WEEK }),
        task({ id: "c", epicId: "e1", status: "Done", sprintStartsOn: 5 * WEEK }),
        task({ id: "d", epicId: "e1" }),
        task({ id: "e", epicId: "e1", status: "Cancelled" }),
        task({ id: "f", epicId: "e2", storyId: "s3" }),
        task({ id: "g" }),
      ],
    });
    const [accounts, search] = rows;
    expect(accounts!.tasks).toEqual({ done: 2, total: 4 });
    expect(accounts!.sprints).toBe("Sprints 3 – 8");
    expect(accounts!.stories[0]!.tasks).toEqual({ done: 1, total: 2 });
    expect(accounts!.stories[0]!.sprints).toBe("Sprints 3 – 4");
    expect(accounts!.stories[1]!.tasks).toEqual({ done: 0, total: 0 });
    expect(accounts!.loose).toEqual({ done: 1, total: 2, listed: 3 });
    expect(search!.tasks).toEqual({ done: 0, total: 1 });
    expect(search!.loose).toEqual({ done: 0, total: 0, listed: 0 });
  });

  it("carries status from the rollups and the derived owner", () => {
    const rows = build({
      epics,
      stories,
      tasks: [task({ id: "a", epicId: "e1", storyId: "s2", assignees: [{ id: "u1", name: "Ada Lovelace" }] })],
      rollups: { stories: { s1: rollup("InProgress") }, epics: { e1: rollup("Todo") } },
    });
    const [s1, s2] = rows[0]!.stories;
    expect(s1).toMatchObject({ status: "InProgress", owner: null });
    expect(s2).toMatchObject({ status: null, owner: { label: "Ada L.", derived: true } });
    expect(rows[0]!.status).toBe("Todo");
  });

  it("shows a story's own sprints, and its tasks' sprints only when it has none", () => {
    const iso = (ms: number) => new Date(ms).toISOString();
    const [planned, undated] = build({
      epics,
      stories: [{ ...stories[0]!, startsAt: iso(WEEK), endsAt: iso(3 * WEEK) }, { id: "s2", title: "Reset password", epicId: "e1", startsAt: null, endsAt: null }],
      tasks: [
        task({ id: "a", epicId: "e1", storyId: "s1", sprintStartsOn: 5 * WEEK }),
        task({ id: "b", epicId: "e1", storyId: "s2", sprintStartsOn: 5 * WEEK }),
      ],
    })[0]!.stories;
    expect(planned!.sprints).toBe("Sprints 4 – 6");
    expect(undated!.sprints).toBe("Sprint 8");
  });

  it("starts done and backlog epics collapsed unless the member chose otherwise", () => {
    const rollups = { stories: {}, epics: { e1: rollup("Done"), e2: rollup("Backlog") } };
    expect(build({ epics, rollups }).map((r) => r.collapsed)).toEqual([true, true]);
    expect(build({ epics, rollups, collapsed: { e1: false } }).map((r) => r.collapsed)).toEqual([false, true]);
    expect(build({ epics, collapsed: { e2: true } }).map((r) => r.collapsed)).toEqual([false, true]);
  });

  it("keeps epics and stories with no tasks when nothing is filtered", () => {
    const rows = build({ epics, stories, tasks: [task({ id: "a", epicId: "e1", storyId: "s1" })] });
    expect(rows.map((r) => r.id)).toEqual(["e1", "e2"]);
    expect(rows[0]!.stories.map((s) => s.id)).toEqual(["s1", "s2"]);
  });

  it("hides epics and stories with no matching tasks while a filter is on", () => {
    const rows = build({
      epics,
      stories,
      tasks: [task({ id: "a", epicId: "e1", storyId: "s1", assignees: [{ id: "u1", name: "Ada Lovelace" }] }), task({ id: "b", epicId: "e1" })],
      filtered: true,
    });
    expect(rows.map((r) => r.id)).toEqual(["e1"]);
    expect(rows[0]!.stories.map((s) => s.id)).toEqual(["s1"]);
    expect(rows[0]!.stories[0]!.owner).toEqual({ label: "Ada L.", derived: true });
    expect(rows[0]!.loose).toEqual({ done: 0, total: 1, listed: 1 });
  });

  it("leaves archived stories' tasks out of the epic so its total is its stories plus loose tasks", () => {
    const rows = build({
      epics,
      stories: [...stories, { id: "s4", title: "Gone", epicId: "e1", archived: true }],
      tasks: [
        task({ id: "a", epicId: "e1", storyId: "s1", status: "Done" }),
        task({ id: "b", epicId: "e1", storyId: "s2" }),
        task({ id: "c", epicId: "e1" }),
        task({ id: "d", epicId: "e1", storyId: "s4", status: "Done" }),
        task({ id: "e", epicId: "e1", storyId: "s4" }),
      ],
    });
    const accounts = rows[0]!;
    expect(accounts.tasks).toEqual({ done: 1, total: 3 });
    const sum = accounts.stories.reduce((n, s) => n + s.tasks.total, 0) + accounts.loose.total;
    expect(accounts.tasks.total).toBe(sum);
  });

  it("counts every loose task the task list will show, cancelled included, while the bar counts live ones", () => {
    const rows = build({
      epics,
      stories,
      tasks: [task({ id: "a", epicId: "e1", status: "Done" }), task({ id: "b", epicId: "e1", status: "Cancelled" })],
    });
    expect(rows[0]!.loose).toEqual({ done: 1, total: 1, listed: 2 });
  });

  it("carries the epic owner and its stored dates as sprints", () => {
    const rows = build({
      epics: [
        { id: "e1", title: "Accounts", termIds: [], owner: { id: "u1", name: "Grace Hopper", image: null }, startsAt: new Date(0).toISOString(), endsAt: new Date(WEEK + 86_400_000).toISOString() },
      ],
      stories,
    });
    expect(rows[0]).toMatchObject({ owner: { label: "Grace H.", derived: false }, sprints: "Sprints 3 – 4", archived: false });
  });

  it("shows archived epics and stories, marked archived, when asked", () => {
    const rows = build({
      epics: [...epics, { id: "e3", title: "Old", termIds: [], archived: true }],
      stories: [...stories, { id: "s4", title: "Gone", epicId: "e1", archived: true }, { id: "s5", title: "Old story", epicId: "e3" }],
      tasks: [task({ id: "a", epicId: "e1", storyId: "s4" })],
      showArchived: true,
    });
    expect(rows.map((r) => [r.id, r.archived])).toEqual([["e1", false], ["e2", false], ["e3", true]]);
    expect(rows[0]!.stories.map((s) => [s.id, s.archived])).toEqual([["s1", false], ["s2", false], ["s4", true]]);
    expect(rows[0]!.stories[2]!.tasks).toEqual({ done: 0, total: 1 });
    expect(rows[0]!.tasks).toEqual({ done: 0, total: 0 });
    expect(rows[2]!.stories.map((s) => s.id)).toEqual(["s5"]);
  });

  it("keeps an archived story whose tasks match a filter when archived items are shown", () => {
    const rows = build({
      epics,
      stories: [...stories, { id: "s4", title: "Gone", epicId: "e1", archived: true }],
      tasks: [task({ id: "a", epicId: "e1", storyId: "s4" })],
      filtered: true,
      showArchived: true,
    });
    expect(rows.map((r) => r.id)).toEqual(["e1"]);
    expect(rows[0]!.stories.map((s) => s.id)).toEqual(["s4"]);
  });
});
