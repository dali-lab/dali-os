import { describe, expect, it } from "vitest";
import {
  DEFAULT_ATTENTION_SETTINGS,
  attentionChip,
  attentionReasonText,
  buildCheckInRows,
  epicAttention,
  epicsPhrase,
  quietDays,
  resolveAttentionSettings,
  suggestEpicEnd,
  taskAttention,
  type AttentionSprint,
  type AttentionTask,
  type CheckInTask,
} from "../attention";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 10, 23, 15, 0, 0);
const SETTINGS = DEFAULT_ATTENTION_SETTINGS;
const SPRINT_START = Date.UTC(2026, 10, 23);

const sprints: AttentionSprint[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => ({
  number: n,
  startsOn: Date.UTC(2026, 9, 5) + (n - 1) * 7 * DAY,
  endsOn: Date.UTC(2026, 9, 5) + (n - 1) * 7 * DAY + 6 * DAY,
}));

function task(over: Partial<AttentionTask> = {}): AttentionTask {
  return {
    status: "InProgress",
    activityAt: NOW - DAY,
    attentionAckAt: null,
    carryCount: 0,
    sprintStartsOn: null,
    assigneeCount: 1,
    ...over,
  };
}

const reasons = (t: AttentionTask, current: number | null = SPRINT_START) => taskAttention(t, SETTINGS, NOW, current);

describe("taskAttention quiet in progress", () => {
  it.each([
    ["just under the threshold", 10 * DAY - 1, []],
    ["exactly at the threshold", 10 * DAY, ["quiet-in-progress"]],
    ["past the threshold", 30 * DAY, ["quiet-in-progress"]],
  ])("%s", (_name, idle, expected) => {
    expect(reasons(task({ activityAt: NOW - idle }))).toEqual(expected);
  });

  it("uses an acknowledgement newer than the activity", () => {
    expect(reasons(task({ activityAt: NOW - 20 * DAY, attentionAckAt: NOW - 2 * DAY }))).toEqual([]);
  });

  it("ignores an acknowledgement older than the activity", () => {
    expect(reasons(task({ activityAt: NOW - 12 * DAY, attentionAckAt: NOW - 30 * DAY }))).toEqual(["quiet-in-progress"]);
  });

  it("flags again once the acknowledgement itself goes quiet", () => {
    expect(reasons(task({ activityAt: NOW - 40 * DAY, attentionAckAt: NOW - 10 * DAY }))).toEqual(["quiet-in-progress"]);
  });

  it("reads the thresholds from settings", () => {
    const custom = { ...SETTINGS, inProgressQuietDays: 3 };
    expect(taskAttention(task({ activityAt: NOW - 3 * DAY }), custom, NOW, null)).toEqual(["quiet-in-progress"]);
  });

  it("accepts ISO strings and dates", () => {
    expect(reasons(task({ activityAt: new Date(NOW - 11 * DAY).toISOString() }))).toEqual(["quiet-in-progress"]);
    expect(reasons(task({ activityAt: new Date(NOW - 11 * DAY) }))).toEqual(["quiet-in-progress"]);
  });
});

describe("taskAttention quiet in review", () => {
  it.each([
    [5 * DAY - 1, []],
    [5 * DAY, ["quiet-in-review"]],
  ])("idle %i ms", (idle, expected) => {
    expect(reasons(task({ status: "InReview", activityAt: NOW - idle }))).toEqual(expected);
  });

  it("does not apply the in progress threshold to review", () => {
    expect(reasons(task({ status: "InReview", activityAt: NOW - 4 * DAY }))).toEqual([]);
  });

  it("does not apply the review threshold to in progress", () => {
    expect(reasons(task({ status: "InProgress", activityAt: NOW - 6 * DAY }))).toEqual([]);
  });
});

describe("taskAttention carried", () => {
  it("flags at the carry threshold and above", () => {
    expect(reasons(task({ status: "Todo", carryCount: 2 }))).toEqual([]);
    expect(reasons(task({ status: "Todo", carryCount: 3 }))).toEqual(["carried"]);
    expect(reasons(task({ status: "Todo", carryCount: 5 }))).toEqual(["carried"]);
  });

  it("combines with quiet reasons in priority order", () => {
    expect(reasons(task({ activityAt: NOW - 11 * DAY, carryCount: 3 }))).toEqual(["quiet-in-progress", "carried"]);
  });
});

describe("taskAttention unassigned in sprint", () => {
  it("flags an open task in the current sprint with no assignees", () => {
    expect(reasons(task({ status: "Todo", sprintStartsOn: SPRINT_START, assigneeCount: 0 }))).toEqual(["unassigned-in-sprint"]);
  });

  it("ignores other sprints, assigned tasks and boards without a current sprint", () => {
    expect(reasons(task({ status: "Todo", sprintStartsOn: SPRINT_START - 7 * DAY, assigneeCount: 0 }))).toEqual([]);
    expect(reasons(task({ status: "Todo", sprintStartsOn: SPRINT_START, assigneeCount: 1 }))).toEqual([]);
    expect(reasons(task({ status: "Todo", sprintStartsOn: SPRINT_START, assigneeCount: 0 }), null)).toEqual([]);
  });

  it("never flags Backlog", () => {
    expect(reasons(task({ status: "Backlog", sprintStartsOn: SPRINT_START, assigneeCount: 0 }))).toEqual([]);
  });
});

describe("taskAttention closed and archived", () => {
  it.each(["Done", "Cancelled", "Backlog"])("%s tasks get no reasons", (status) => {
    expect(reasons(task({ status, activityAt: NOW - 90 * DAY, carryCount: 9 }))).toEqual([]);
  });

  it("archived tasks get no reasons", () => {
    expect(reasons(task({ archived: true, activityAt: NOW - 90 * DAY }))).toEqual([]);
  });
});

describe("chips and text", () => {
  it("counts whole quiet days from the later of activity and acknowledgement", () => {
    expect(quietDays({ activityAt: NOW - 10.9 * DAY }, NOW)).toBe(10);
    expect(quietDays({ activityAt: NOW - 20 * DAY, attentionAckAt: NOW - 3 * DAY }, NOW)).toBe(3);
    expect(quietDays({ activityAt: NOW + DAY }, NOW)).toBe(0);
  });

  it("words each reason", () => {
    const t = { activityAt: NOW - 10 * DAY, carryCount: 4 };
    expect(attentionChip("quiet-in-progress", t, NOW)).toBe("10 days");
    expect(attentionChip("quiet-in-review", t, NOW)).toBe("In review 10 days");
    expect(attentionChip("carried", t, NOW)).toBe("Moved 4 sprints running");
    expect(attentionChip("unassigned-in-sprint", t, NOW)).toBe("No one on it");
    expect(attentionReasonText("quiet-in-progress", t, NOW)).toBe("In progress for 10 days with no change");
    expect(attentionReasonText("quiet-in-review", t, NOW)).toBe("In review for 10 days with no change");
    expect(attentionReasonText("carried", t, NOW)).toBe("Moved 4 sprints running");
    expect(attentionReasonText("unassigned-in-sprint", t, NOW)).toBe("In this sprint with nobody on it");
  });

  it("pluralises the epic phrase", () => {
    expect(epicsPhrase(1, "ran past its end")).toBe("1 epic ran past its end");
    expect(epicsPhrase(4, "ran past their end")).toBe("4 epics ran past their end");
  });
});

describe("epicAttention past end", () => {
  const epic = { id: "e", startsAt: NOW - 40 * DAY, endsAt: Date.UTC(2026, 10, 1) };
  const open = { status: "Todo", dueAt: null, sprintStartsOn: sprints[8]!.startsOn };

  it("flags an ended epic with open work and suggests the latest open task's sprint", () => {
    const [hit] = epicAttention(epic, [open, { status: "Done", dueAt: null, sprintStartsOn: sprints[9]!.startsOn }], sprints, NOW);
    expect(hit).toMatchObject({ reason: "past-end", openCount: 1, daysOver: 22 });
    expect(hit).toMatchObject({ suggestedEnd: { number: 9 } });
  });

  it("does not flag an epic ending today", () => {
    expect(epicAttention({ ...epic, endsAt: Date.UTC(2026, 10, 23) }, [open], sprints, NOW)).toEqual([]);
  });

  it("waits for the last day to end in Eastern time, when the UTC day has already turned", () => {
    const evening = Date.UTC(2026, 10, 24, 2);
    expect(epicAttention({ ...epic, endsAt: Date.UTC(2026, 10, 23) }, [open], sprints, evening)).toEqual([]);
    expect(epicAttention({ ...epic, endsAt: Date.UTC(2026, 10, 23) }, [open], sprints, Date.UTC(2026, 10, 24, 5))).toHaveLength(1);
  });

  it("still suggests the running sprint on its last evening in Eastern time", () => {
    expect(suggestEpicEnd([{ status: "Todo", dueAt: null, sprintStartsOn: null }], sprints, sprints[7]!.endsOn + DAY + 2 * 3_600_000)?.number).toBe(8);
  });

  it("flags the day after the end date", () => {
    expect(epicAttention({ ...epic, endsAt: Date.UTC(2026, 10, 22) }, [open], sprints, NOW)).toHaveLength(1);
  });

  it("ignores an epic with only closed work", () => {
    const closed = [{ status: "Done", dueAt: null, sprintStartsOn: null }, { status: "Cancelled", dueAt: null, sprintStartsOn: null }];
    expect(epicAttention(epic, closed, sprints, NOW)).toEqual([]);
  });

  it("counts Backlog tasks as open", () => {
    expect(epicAttention(epic, [{ status: "Backlog", dueAt: null, sprintStartsOn: null }], sprints, NOW)).toHaveLength(1);
  });

  it("ignores archived and closed epics, and epics without an end", () => {
    expect(epicAttention({ ...epic, archived: true }, [open], sprints, NOW)).toEqual([]);
    expect(epicAttention({ ...epic, closed: true }, [open], sprints, NOW)).toEqual([]);
    expect(epicAttention({ ...epic, endsAt: null }, [open], sprints, NOW)).toEqual([]);
  });

  it("falls back to the deadline when a task has no sprint", () => {
    const dated = { status: "Todo", dueAt: new Date(sprints[9]!.startsOn + DAY).toISOString(), sprintStartsOn: null };
    expect(suggestEpicEnd([dated], sprints, NOW)?.number).toBe(10);
  });

  it("never suggests a sprint before the current one", () => {
    const old = { status: "Todo", dueAt: null, sprintStartsOn: sprints[0]!.startsOn };
    expect(suggestEpicEnd([old], sprints, NOW)?.number).toBe(8);
  });

  it("suggests the current sprint when open tasks carry no dates", () => {
    expect(suggestEpicEnd([{ status: "Todo", dueAt: null, sprintStartsOn: null }], sprints, NOW)?.number).toBe(8);
  });

  it("suggests nothing when the board has no sprints", () => {
    expect(suggestEpicEnd([open], [], NOW)).toBeNull();
  });
});

describe("epicAttention no tasks", () => {
  it.each([
    ["exactly a week in", NOW - 7 * DAY, true],
    ["just under a week in", NOW - 7 * DAY + 1, false],
  ])("%s", (_name, startsAt, flagged) => {
    const hit = epicAttention({ id: "e", startsAt, endsAt: NOW + 30 * DAY }, [], sprints, NOW);
    expect(hit.length > 0).toBe(flagged);
  });

  it("flags a running epic with no end", () => {
    expect(epicAttention({ id: "e", startsAt: NOW - 30 * DAY, endsAt: null }, [], sprints, NOW)).toEqual([{ reason: "no-tasks" }]);
  });

  it("ignores epics that already ended, never started, have any task, or are archived", () => {
    expect(epicAttention({ id: "e", startsAt: NOW - 30 * DAY, endsAt: NOW - 2 * DAY }, [], sprints, NOW)).toEqual([]);
    expect(epicAttention({ id: "e", startsAt: null, endsAt: null }, [], sprints, NOW)).toEqual([]);
    expect(epicAttention({ id: "e", startsAt: NOW - 30 * DAY, endsAt: null }, [{ status: "Cancelled", dueAt: null, sprintStartsOn: null }], sprints, NOW)).toEqual([]);
    expect(epicAttention({ id: "e", startsAt: NOW - 30 * DAY, endsAt: null, archived: true }, [], sprints, NOW)).toEqual([]);
  });
});

describe("buildCheckInRows", () => {
  const person = { id: "u1", name: "Ada" };
  const checkInTask = (id: string, over: Partial<CheckInTask> = {}): CheckInTask => ({
    ...task(),
    id,
    title: id,
    assignees: [person],
    ...over,
  });
  const epicRow = (id: string, over: Record<string, unknown> = {}) => ({
    id,
    title: id,
    startsAt: NOW - 40 * DAY,
    endsAt: Date.UTC(2026, 10, 1),
    tasks: [{ status: "Todo", dueAt: null, sprintStartsOn: null }],
    ...over,
  });

  it("groups epic signals into one row per kind and keeps one row per task", () => {
    const rows = buildCheckInRows({
      tasks: [checkInTask("quiet", { activityAt: NOW - 11 * DAY }), checkInTask("fine")],
      epics: [
        epicRow("a"),
        epicRow("b"),
        epicRow("c", { startsAt: NOW - 10 * DAY, endsAt: null, tasks: [] }),
      ],
      sprints,
      settings: SETTINGS,
      nowMs: NOW,
      currentSprintStart: SPRINT_START,
    });
    expect(rows.map((r) => r.kind)).toEqual(["epics-past-end", "epics-no-tasks", "task"]);
    expect(rows[0]).toMatchObject({ epics: [{ id: "a" }, { id: "b" }] });
    expect(rows[1]).toMatchObject({ epics: [{ id: "c" }] });
    expect(rows[2]).toMatchObject({ reason: "quiet-in-progress", task: { id: "quiet" } });
  });

  it("uses the first reason a task has", () => {
    const [row] = buildCheckInRows({
      tasks: [checkInTask("t", { activityAt: NOW - 11 * DAY, carryCount: 4 })],
      epics: [],
      sprints,
      settings: SETTINGS,
      nowMs: NOW,
      currentSprintStart: null,
    });
    expect(row).toMatchObject({ reason: "quiet-in-progress" });
  });

  it("returns nothing when nothing needs a look", () => {
    expect(
      buildCheckInRows({ tasks: [checkInTask("t")], epics: [], sprints, settings: SETTINGS, nowMs: NOW, currentSprintStart: null }),
    ).toEqual([]);
  });
});

describe("resolveAttentionSettings", () => {
  it("falls back to the defaults for a missing or empty row", () => {
    expect(resolveAttentionSettings(undefined)).toEqual({ inProgressQuietDays: 10, inReviewQuietDays: 5, carrySprints: 3 });
    expect(resolveAttentionSettings({})).toEqual(DEFAULT_ATTENTION_SETTINGS);
  });

  it("takes valid stored values and ignores out-of-range, non-numeric and unknown ones", () => {
    expect(
      resolveAttentionSettings({ inProgressQuietDays: 7, inReviewQuietDays: 0, carrySprints: "2", extra: 1 }),
    ).toEqual({ inProgressQuietDays: 7, inReviewQuietDays: 5, carrySprints: 3 });
  });
});
