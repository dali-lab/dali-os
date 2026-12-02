import { describe, expect, it } from "vitest";
import { NO_PARENT, panelCrumbs, parentIds, parentLabel, parentOptions, parentValue } from "../parent";
import { STORY_TEMPLATE, notesToSave, seededNotes, sprintSpan, statusCaption, taskProgress } from "../model";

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

describe("story description template", () => {
  it("seeds an empty story with the template and does not save it untouched", () => {
    expect(seededNotes(null)).toBe(STORY_TEMPLATE);
    expect(seededNotes("As a pm")).toBe("As a pm");
    expect(notesToSave(STORY_TEMPLATE, null)).toBeUndefined();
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
