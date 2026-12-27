import { describe, expect, it } from "vitest";
import {
  RAIL_KEY,
  buildGroups,
  carryLabel,
  deadlineChip,
  effectiveGroup,
  overlapsSprint,
  planDrop,
  sprintTasks,
  wrapUpFor,
} from "../model";
import type { FlatSprint } from "../../sprints";
import type { ProgressTask } from "../../types";

const DAY = 86_400_000;
const start = Date.UTC(2026, 9, 26);

function task(over: Partial<ProgressTask> & { id: string }): ProgressTask {
  return {
    title: over.id,
    description: null,
    status: "Todo",
    priority: "Normal",
    position: 0,
    dueAt: null,
    startsAt: null,
    epicId: null,
    storyId: null,
    dependsOn: [],
    checklist: null,
    assignees: [],
    domain: null,
    githubIssueUrl: null,
    githubIssueNumber: null,
    files: [],
    commentCount: 0,
    createdBy: { id: "u1", name: "Ada" },
    createdAt: "",
    activityAt: "",
    hasUnread: false,
    sprintStartsOn: start,
    carryCount: 0,
    carriedAt: null,
    completedAt: null,
    dueAtDefault: true,
    offeringId: null,
    ...over,
  } as ProgressTask;
}

const sprints: FlatSprint[] = [0, 1].map((i) => ({
  number: 5 + i,
  startsOn: start + i * 7 * DAY,
  endsOn: start + i * 7 * DAY + 6 * DAY,
  dueDefault: start + i * 7 * DAY + 6 * DAY,
  termId: "t",
  termCode: "26F",
}));

const ada = { id: "u1", name: "Ada" };
const grace = { id: "u2", name: "Grace" };
const stories = [
  { id: "s1", title: "Login" },
  { id: "s2", title: "Billing" },
];

describe("effectiveGroup", () => {
  it("only offers story and offering grouping on their own boards", () => {
    expect(effectiveGroup("story", "Standard")).toBe("story");
    expect(effectiveGroup("story", "CoreBoard")).toBe("status");
    expect(effectiveGroup("owner", "CoreBoard")).toBe("owner");
    expect(effectiveGroup("offering", "EducationBoard")).toBe("offering");
    expect(effectiveGroup("offering", "Standard")).toBe("status");
  });
});

describe("buildGroups", () => {
  const base = { showEmpty: false, showDone: true, stories, members: [ada, grace] };

  it("groups by status in the four board columns and adds Cancelled only when used", () => {
    const tasks = [task({ id: "a" }), task({ id: "b", status: "Done" })];
    const groups = buildGroups({ ...base, tasks, kind: "status" });
    expect(groups.map((g) => g.label)).toEqual(["To do", "In progress", "In review", "Done"]);
    const withCancelled = buildGroups({ ...base, tasks: [...tasks, task({ id: "c", status: "Cancelled" })], kind: "status" });
    expect(withCancelled.map((g) => g.key)).toContain("Cancelled");
  });

  it("with the outreach hidden set, Show declined hides only Cancelled and Confirmed stays", () => {
    const tasks = [task({ id: "a", status: "Done" }), task({ id: "b", status: "Cancelled" })];
    const off = { ...base, tasks, showDone: false, hiddenWhenOff: ["Cancelled"] as const };
    const groups = buildGroups({ ...off, kind: "status" });
    expect(groups.map((g) => g.key)).toContain("Done");
    expect(groups.flatMap((g) => g.cards.map((c) => c.id))).toEqual(["a"]);
    expect(groups.map((g) => g.key)).not.toContain("Cancelled");
  });

  it("hides Done and Cancelled in every grouping when Show done is off", () => {
    const tasks = [
      task({ id: "a", storyId: "s1", assignees: [ada] }),
      task({ id: "b", status: "Done", storyId: "s2", assignees: [grace] }),
      task({ id: "c", status: "Cancelled", storyId: "s2", assignees: [grace] }),
    ];
    const off = { ...base, tasks, showDone: false };
    expect(buildGroups({ ...off, kind: "status" }).map((g) => g.key)).not.toContain("Done");
    const story = buildGroups({ ...off, kind: "story" });
    expect(story.map((g) => g.label)).toEqual(["Login", "No story"]);
    const owner = buildGroups({ ...off, kind: "owner" });
    expect(owner.map((g) => g.label)).toEqual(["Ada", "Unassigned"]);
    expect(owner.flatMap((g) => g.cards.map((c) => c.id))).toEqual(["a"]);
  });

  it("makes one story column per story with tasks, in story order, plus No story", () => {
    const tasks = [task({ id: "a", storyId: "s2" }), task({ id: "b" })];
    const groups = buildGroups({ ...base, tasks, kind: "story" });
    expect(groups.map((g) => g.label)).toEqual(["Billing", "No story"]);
    const all = buildGroups({ ...base, tasks, kind: "story", showEmpty: true });
    expect(all.map((g) => g.label)).toEqual(["Login", "Billing", "No story"]);
  });

  it("shows an archived story's column only while it still has tasks", () => {
    const withArchived = [...stories, { id: "s9", title: "Old flow", archived: true }];
    const empty = buildGroups({ ...base, stories: withArchived, tasks: [], kind: "story", showEmpty: true });
    expect(empty.map((g) => g.label)).not.toContain("Old flow");
    const used = buildGroups({ ...base, stories: withArchived, tasks: [task({ id: "a", storyId: "s9" })], kind: "story" });
    expect(used.map((g) => [g.label, g.cards.map((c) => c.id)])).toEqual([
      ["Old flow", ["a"]],
      ["No story", []],
    ]);
  });

  it("puts a multi-assignee task in each owner's column and untasked owners only when empty groups show", () => {
    const tasks = [task({ id: "a", assignees: [ada, grace] }), task({ id: "b" })];
    const groups = buildGroups({ ...base, tasks, kind: "owner" });
    expect(groups.map((g) => [g.label, g.cards.map((c) => c.id)])).toEqual([
      ["Ada", ["a"]],
      ["Grace", ["a"]],
      ["Unassigned", ["b"]],
    ]);
    const solo = buildGroups({ ...base, tasks: [task({ id: "a", assignees: [ada] })], kind: "owner" });
    expect(solo.map((g) => g.label)).toEqual(["Ada", "Unassigned"]);
    const empties = buildGroups({ ...base, tasks: [task({ id: "a", assignees: [ada] })], kind: "owner", showEmpty: true });
    expect(empties.map((g) => g.label)).toEqual(["Ada", "Grace", "Unassigned"]);
  });
});

describe("planDrop", () => {
  const t = task({ id: "a", storyId: "s1", assignees: [ada, grace] });

  it("does nothing when dropped where it already is", () => {
    expect(planDrop({ kind: "status", task: t, fromKey: "Todo", toKey: "Todo" })).toBeNull();
    expect(planDrop({ kind: "story", task: t, fromKey: "story:s1", toKey: "story:s1" })).toBeNull();
  });

  it("writes status for status grouping", () => {
    expect(planDrop({ kind: "status", task: t, fromKey: "Todo", toKey: "InReview" })).toEqual({
      type: "status",
      status: "InReview",
    });
  });

  it("writes the story for story grouping and clears it for No story", () => {
    expect(planDrop({ kind: "story", task: t, fromKey: "story:s1", toKey: "story:s2" })).toEqual({ type: "story", storyId: "s2" });
    expect(planDrop({ kind: "story", task: t, fromKey: "story:s1", toKey: "story:none" })).toEqual({ type: "story", storyId: null });
  });

  it("replaces only the source owner with the target owner", () => {
    expect(planDrop({ kind: "owner", task: t, fromKey: "owner:u1", toKey: "owner:u3" })).toEqual({
      type: "owner",
      assigneeIds: ["u2", "u3"],
    });
  });

  it("removes the source owner when dropped on Unassigned and adds the target from Unassigned", () => {
    expect(planDrop({ kind: "owner", task: t, fromKey: "owner:u1", toKey: "owner:none" })).toEqual({
      type: "owner",
      assigneeIds: ["u2"],
    });
    const open = task({ id: "b" });
    expect(planDrop({ kind: "owner", task: open, fromKey: "owner:none", toKey: "owner:u2" })).toEqual({
      type: "owner",
      assigneeIds: ["u2"],
    });
  });

  it("does not duplicate a target who already owns the task", () => {
    expect(planDrop({ kind: "owner", task: t, fromKey: "owner:u1", toKey: "owner:u2" })).toEqual({
      type: "owner",
      assigneeIds: ["u2"],
    });
  });

  it("sends a card dropped on the backlog rail to Backlog in any grouping", () => {
    expect(planDrop({ kind: "owner", task: t, fromKey: "owner:u1", toKey: RAIL_KEY })).toEqual({
      type: "status",
      status: "Backlog",
    });
    expect(planDrop({ kind: "status", task: task({ id: "b", status: "Backlog" }), fromKey: RAIL_KEY, toKey: RAIL_KEY })).toBeNull();
  });
});

describe("deadlineChip", () => {
  const today = start + 8 * DAY;
  const due = (days: number) => new Date(today + days * DAY).toISOString();

  it("hides a default deadline that is not close", () => {
    expect(deadlineChip({ dueAt: due(5), dueAtDefault: true, status: "Todo" }, today)).toBeNull();
  });
  it("shows a hand-picked deadline", () => {
    expect(deadlineChip({ dueAt: due(5), dueAtDefault: false, status: "Todo" }, today)).toMatchObject({ tone: "plain" });
  });
  it("marks overdue and within two days even for defaults", () => {
    expect(deadlineChip({ dueAt: due(-1), dueAtDefault: true, status: "Todo" }, today)).toMatchObject({ tone: "late" });
    expect(deadlineChip({ dueAt: due(2), dueAtDefault: true, status: "Todo" }, today)).toMatchObject({ tone: "soon" });
    expect(deadlineChip({ dueAt: due(3), dueAtDefault: true, status: "Todo" }, today)).toBeNull();
  });
  it("does not flag finished tasks", () => {
    expect(deadlineChip({ dueAt: due(-4), dueAtDefault: true, status: "Done" }, today)).toBeNull();
  });
  it("returns nothing without a deadline", () => {
    expect(deadlineChip({ dueAt: null, dueAtDefault: false, status: "Todo" }, today)).toBeNull();
  });
});

describe("carryLabel", () => {
  const run = [
    ...[8, 9, 10].map((n) => ({ number: n, startsOn: n * 7 * DAY, termCode: "26F" })),
    ...[1, 2, 3, 4, 5, 6, 7].map((n) => ({ number: n, startsOn: (20 + n) * 7 * DAY, termCode: "27W" })),
  ];
  const at = (term: string, n: number) => run.find((s) => s.termCode === term && s.number === n)!.startsOn;
  it("labels one move with the origin sprint only", () => {
    expect(carryLabel({ carryCount: 1 }, at("27W", 6), run)).toEqual({ label: "From sprint 5", heavy: false });
  });
  it("adds the count for repeated moves and flags three", () => {
    expect(carryLabel({ carryCount: 2 }, at("27W", 6), run)).toEqual({ label: "From sprint 4 · 2×", heavy: false });
    expect(carryLabel({ carryCount: 3 }, at("27W", 7), run)?.heavy).toBe(true);
  });
  it("names the earlier term when the move crossed a break", () => {
    expect(carryLabel({ carryCount: 1 }, at("27W", 1), run)).toEqual({ label: "From 26F sprint 10", heavy: false });
    expect(carryLabel({ carryCount: 2 }, at("27W", 1), run)).toEqual({ label: "From 26F sprint 9 · 2×", heavy: false });
  });
  it("stops at the board's first sprint", () => {
    expect(carryLabel({ carryCount: 5 }, at("26F", 9), run)?.label).toBe("From sprint 8 · 5×");
  });
  it("is empty for tasks that never moved or have no sprint", () => {
    expect(carryLabel({ carryCount: 0 }, at("27W", 6), run)).toBeNull();
    expect(carryLabel({ carryCount: 1 }, null, run)).toBeNull();
  });
});

describe("wrapUpFor", () => {
  const current = sprints[1]!;
  const moved = task({ id: "m", sprintStartsOn: current.startsOn, carriedAt: new Date(current.startsOn + 3600_000).toISOString(), carryCount: 3 });
  const done = task({ id: "d", status: "Done", sprintStartsOn: sprints[0]!.startsOn, completedAt: new Date(start + 2 * DAY).toISOString() });
  const input = { tasks: [moved, done, task({ id: "x", sprintStartsOn: current.startsOn })], sprints, selected: current, isCurrent: true, todayMs: current.startsOn + DAY };

  it("counts done, moved and repeat movers", () => {
    const w = wrapUpFor(input)!;
    expect(w.previous.number).toBe(5);
    expect(w.done).toBe(1);
    expect(w.moved.map((t) => t.id)).toEqual(["m"]);
    expect(w.repeat).toBe(1);
  });
  it("only shows in the first days of the current sprint", () => {
    expect(wrapUpFor({ ...input, todayMs: current.startsOn + 3 * DAY })).toBeNull();
    expect(wrapUpFor({ ...input, isCurrent: false })).toBeNull();
  });
  it("needs a previous sprint and at least one moved task", () => {
    expect(wrapUpFor({ ...input, selected: sprints[0]!, todayMs: sprints[0]!.startsOn })).toBeNull();
    expect(wrapUpFor({ ...input, tasks: [done] })).toBeNull();
  });
});

describe("scoping", () => {
  it("keeps only the selected sprint's non-backlog tasks", () => {
    const tasks = [task({ id: "a" }), task({ id: "b", sprintStartsOn: sprints[1]!.startsOn }), task({ id: "c", status: "Backlog", sprintStartsOn: null })];
    expect(sprintTasks(tasks, sprints[0]!).map((t) => t.id)).toEqual(["a"]);
    expect(sprintTasks(tasks, null).map((t) => t.id)).toEqual(["a", "b"]);
  });
  it("matches milestones that overlap the sprint", () => {
    expect(overlapsSprint({ startsOn: start + 5 * DAY, endsOn: start + 9 * DAY }, sprints[0]!)).toBe(true);
    expect(overlapsSprint({ startsOn: start + 14 * DAY, endsOn: start + 15 * DAY }, sprints[0]!)).toBe(false);
  });
});
