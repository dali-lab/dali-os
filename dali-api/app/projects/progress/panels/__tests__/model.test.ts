import { describe, expect, it } from "vitest";
import { NO_PARENT, panelCrumbs, parentArchived, parentIds, parentLabel, parentOptions, parentValue } from "../parent";
import { archivedNote, epicSprintLabel, notesToSave, snapEpicSpan, sprintSpan, statusCaption, taskProgress, weekAround } from "../model";

const sprints = [5, 6, 7].map((n, i) => ({
  number: n,
  startsOn: i * 100,
  endsOn: i * 100 + 6,
  dueDefault: i * 100 + 6,
  termId: "t1",
  termCode: "26F",
}));

describe("taskProgress", () => {
  it("counts finished work and ignores cancelled tasks", () => {
    expect(taskProgress([{ status: "Done" }, { status: "Todo" }, { status: "Todo" }, { status: "Todo" }, { status: "Cancelled" }]).label).toBe(
      "1 of 4 tasks done",
    );
    expect(taskProgress([{ status: "Done" }]).label).toBe("1 of 1 task done");
  });
});

describe("sprintSpan", () => {
  it("reads the range from the tasks", () => {
    expect(sprintSpan([{ sprintStartsOn: 0 }, { sprintStartsOn: 200 }, { sprintStartsOn: null }], sprints)).toBe("Sprint 5 to 7");
    expect(sprintSpan([{ sprintStartsOn: 100 }], sprints)).toBe("Sprint 6");
    expect(sprintSpan([{ sprintStartsOn: null }], sprints)).toBeNull();
  });
});

describe("story description", () => {
  it("does not save an empty description over an empty story", () => {
    expect(notesToSave("", null)).toBeUndefined();
    expect(notesToSave("  \n ", null)).toBeUndefined();
  });
  it("saves edits, clears back to null, and skips unchanged text", () => {
    expect(notesToSave("As a pm\nI want to ship", null)).toBe("As a pm\nI want to ship");
    expect(notesToSave("", "old")).toBeNull();
    expect(notesToSave("same", "same")).toBeUndefined();
  });
});

describe("status caption", () => {
  it("says where the status comes from", () => {
    expect(statusCaption({ computed: "Todo", override: null, effective: "Todo" })).toBe("From its tasks.");
    expect(statusCaption({ computed: "Todo", override: "Done", effective: "Done" })).toBe("Set by hand.");
  });
});

describe("parent picker", () => {
  const options = {
    stories: [{ id: "s1", title: "Login", epicId: "e1" }],
    epics: [{ id: "e1", title: "Accounts", termIds: [] }],
  };
  it("offers stories with their epic and epics themselves", () => {
    expect(parentOptions(options)).toEqual([
      { value: NO_PARENT, label: "None" },
      { value: "story:s1", label: "Login", description: "in Accounts" },
      { value: "epic:e1", label: "Accounts", description: "Epic" },
    ]);
  });
  it("leaves archived stories and epics out of the picker but still labels them", () => {
    const withArchived = {
      stories: [...options.stories, { id: "s2", title: "Old login", epicId: "e2", archived: true }],
      epics: [...options.epics, { id: "e2", title: "Legacy", termIds: [], archived: true }],
    };
    expect(parentOptions(withArchived).map((o) => o.value)).toEqual([NO_PARENT, "story:s1", "epic:e1"]);
    expect(parentLabel({ storyId: "s2", epicId: "e2" }, withArchived)).toBe("Old login in Legacy");
  });
  it("says whether the current parent is archived", () => {
    const withArchived = {
      stories: [...options.stories, { id: "s2", title: "Old login", epicId: "e2", archived: true }],
      epics: [...options.epics, { id: "e2", title: "Legacy", termIds: [], archived: true }],
    };
    expect(parentArchived({ storyId: "s2", epicId: "e2" }, withArchived)).toBe(true);
    expect(parentArchived({ storyId: "", epicId: "e2" }, withArchived)).toBe(true);
    expect(parentArchived({ storyId: "s1", epicId: "e1" }, withArchived)).toBe(false);
    expect(parentArchived({ storyId: "", epicId: "" }, withArchived)).toBe(false);
  });
  it("resolves a story to its epic and clears both for no parent", () => {
    expect(parentIds("story:s1", options.stories)).toEqual({ storyId: "s1", epicId: "e1" });
    expect(parentIds("epic:e1", options.stories)).toEqual({ storyId: "", epicId: "e1" });
    expect(parentIds(NO_PARENT, options.stories)).toEqual({ storyId: "", epicId: "" });
  });
  it("round-trips and labels the current parent", () => {
    expect(parentValue({ storyId: "s1", epicId: "e1" })).toBe("story:s1");
    expect(parentValue({ storyId: "", epicId: "e1" })).toBe("epic:e1");
    expect(parentLabel({ storyId: "s1", epicId: "e1" }, options)).toBe("Login in Accounts");
  });
});

describe("panel breadcrumb", () => {
  const options = {
    stories: [{ id: "s1", title: "Login", epicId: "e1" }],
    epics: [{ id: "e1", title: "Accounts", termIds: [] }],
  };
  const tasks = [
    { id: "t1", storyId: "s1", epicId: "e1" },
    { id: "t2", storyId: null, epicId: "e1" },
    { id: "t3", storyId: null, epicId: null },
  ];
  it("leads a task with its story's epic and the story", () => {
    expect(panelCrumbs({ type: "task", id: "t1" }, tasks, options)).toEqual([
      { kind: "epic", id: "e1", title: "Accounts", current: false },
      { kind: "story", id: "s1", title: "Login", current: false },
    ]);
  });
  it("shows only the epic for an epic-only task and nothing for a loose one", () => {
    expect(panelCrumbs({ type: "task", id: "t2" }, tasks, options)).toEqual([{ kind: "epic", id: "e1", title: "Accounts", current: false }]);
    expect(panelCrumbs({ type: "task", id: "t3" }, tasks, options)).toEqual([]);
  });
  it("ends a story or epic trail on itself", () => {
    expect(panelCrumbs({ type: "story", id: "s1" }, tasks, options)).toEqual([
      { kind: "epic", id: "e1", title: "Accounts", current: false },
      { kind: "story", id: "s1", title: "Login", current: true },
    ]);
    expect(panelCrumbs({ type: "epic", id: "e1" }, tasks, options)).toEqual([{ kind: "epic", id: "e1", title: "Accounts", current: true }]);
  });
});

describe("epic weeks", () => {
  const terms = [{ code: "26F", startsAt: "2026-09-14T00:00:00.000Z", endsAt: "2026-12-06T00:00:00.000Z" }];
  const day = (iso: string) => Date.parse(`${iso}T00:00:00.000Z`);
  it("labels a span by the lab weeks it covers", () => {
    expect(epicSprintLabel("2026-09-28T00:00:00.000Z", "2026-10-11T00:00:00.000Z", terms)).toBe("Sprints 3 – 4");
    expect(epicSprintLabel("2026-09-28T00:00:00.000Z", "2026-10-04T00:00:00.000Z", terms)).toBe("Sprint 3");
    expect(epicSprintLabel(null, "2026-10-04T00:00:00.000Z", terms)).toBeNull();
    expect(epicSprintLabel("2027-02-01T00:00:00.000Z", "2027-02-14T00:00:00.000Z", terms)).toBe("Feb 1 – Feb 14");
  });
  it("names both terms when a span crosses them", () => {
    const two = [...terms, { code: "27W", startsAt: "2027-01-04T00:00:00.000Z", endsAt: "2027-03-14T00:00:00.000Z" }];
    expect(epicSprintLabel("2026-11-30T00:00:00.000Z", "2027-01-17T00:00:00.000Z", two)).toBe("26F sprint 12 – 27W sprint 2");
  });
  it("snaps a picked start to its week start and keeps a later end", () => {
    const current = { startMs: day("2026-09-28"), endMs: day("2026-10-11") };
    expect(snapEpicSpan("start", day("2026-09-16"), current, terms)).toEqual({ startMs: day("2026-09-14"), endMs: day("2026-10-11") });
  });
  it("moves the end along when the picked start passes it, and the reverse", () => {
    const current = { startMs: day("2026-09-28"), endMs: day("2026-10-11") };
    expect(snapEpicSpan("start", day("2026-10-21"), current, terms)).toEqual({ startMs: day("2026-10-19"), endMs: day("2026-10-25") });
    expect(snapEpicSpan("end", day("2026-09-16"), current, terms)).toEqual({ startMs: day("2026-09-14"), endMs: day("2026-09-20") });
    expect(snapEpicSpan("end", day("2026-10-21"), null, terms)).toEqual({ startMs: day("2026-10-19"), endMs: day("2026-10-25") });
  });
  it("falls back to Monday weeks outside every term", () => {
    expect(weekAround(day("2027-02-03"), terms)).toEqual({ week: null, termCode: null, startMs: day("2027-02-01"), endMs: day("2027-02-07") });
  });
  it("says when an item was archived", () => {
    expect(archivedNote("2026-12-01T15:00:00.000Z")).toBe("It was archived Dec 1. It's hidden from views until restored.");
  });
  it("names who archived it by first name, and falls back when nobody is recorded", () => {
    expect(archivedNote("2026-11-30T15:00:00.000Z", { id: "u", name: "Grace Hopper" })).toBe(
      "Grace archived it Nov 30. It's hidden from views until restored.",
    );
    expect(archivedNote("2026-11-30T15:00:00.000Z", null)).toBe("It was archived Nov 30. It's hidden from views until restored.");
    expect(archivedNote("2026-11-30T15:00:00.000Z", { id: "u", name: "" })).toBe(
      "It was archived Nov 30. It's hidden from views until restored.",
    );
  });
});
