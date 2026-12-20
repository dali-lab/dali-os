import { describe, expect, it } from "vitest";
import type { BoardEpic, BoardStory } from "~/projects/lib/task-board";
import type { FlatSprint } from "../../sprints";
import type { ProgressRollup } from "../../types";
import {
  buildPlanRows,
  collapsedByDefault,
  countTasks,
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
}) {
  return buildPlanRows({
    epics: over.epics ?? [],
    stories: over.stories ?? [],
    tasks: over.tasks ?? [],
    rollups: over.rollups ?? { stories: {}, epics: {} },
    sprints,
    collapsed: over.collapsed ?? {},
    filtered: over.filtered,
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
    expect(sprintRange([task({ id: "a", sprintStartsOn: 5 * WEEK }), task({ id: "b", sprintStartsOn: 0 })], sprints)).toBe("3 – 8");
  });

  it("shows one number when every task is in the same sprint", () => {
    expect(sprintRange([task({ id: "a", sprintStartsOn: WEEK })], sprints)).toBe("4");
  });

  it("is empty when no task has a sprint", () => {
    expect(sprintRange([task({ id: "a" })], sprints)).toBeNull();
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
    { id: "s1", title: "Sign in", epicId: "e1", priority: "Must" },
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
    expect(accounts!.sprints).toBe("3 – 8");
    expect(accounts!.stories[0]!.tasks).toEqual({ done: 1, total: 2 });
    expect(accounts!.stories[0]!.sprints).toBe("3 – 4");
    expect(accounts!.stories[1]!.tasks).toEqual({ done: 0, total: 0 });
    expect(accounts!.loose).toEqual({ done: 1, total: 2 });
    expect(search!.tasks).toEqual({ done: 0, total: 1 });
    expect(search!.loose).toEqual({ done: 0, total: 0 });
  });

  it("carries priority, status from the rollups and the derived owner", () => {
    const rows = build({
      epics,
      stories,
      tasks: [task({ id: "a", epicId: "e1", storyId: "s2", assignees: [{ id: "u1", name: "Ada Lovelace" }] })],
      rollups: { stories: { s1: rollup("InProgress") }, epics: { e1: rollup("Todo") } },
    });
    const [s1, s2] = rows[0]!.stories;
    expect(s1).toMatchObject({ priority: "Must", status: "InProgress", owner: null });
    expect(s2).toMatchObject({ priority: null, status: null, owner: { label: "Ada L.", derived: true } });
    expect(rows[0]!.status).toBe("Todo");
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
    expect(rows[0]!.loose).toEqual({ done: 0, total: 1 });
  });
});
