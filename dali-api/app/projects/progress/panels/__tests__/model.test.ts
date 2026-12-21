import { describe, expect, it } from "vitest";
import { matchesQuery } from "~/components/ui/floating/search";
import { NO_PARENT, epicOptions, panelCrumbs, parentArchived, parentIds, parentLabel, parentOptions, parentValue } from "../parent";
import { archivedNote, notesToSave, sprintSpan, statusCaption, taskProgress } from "../model";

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
  it("groups each epic with its stories under it", () => {
    const grouped = {
      stories: [
        { id: "s1", title: "Login", epicId: "e1" },
        { id: "s2", title: "Reports", epicId: "e2" },
        { id: "s3", title: "Signup", epicId: "e1" },
      ],
      epics: [
        { id: "e1", title: "Accounts", termIds: [] },
        { id: "e2", title: "Billing", termIds: [] },
      ],
    };
    expect(parentOptions(grouped).map((o) => [o.value, o.indent ?? 0])).toEqual([
      [NO_PARENT, 0],
      ["epic:e1", 0],
      ["story:s1", 1],
      ["story:s3", 1],
      ["epic:e2", 0],
      ["story:s2", 1],
    ]);
  });
  it("marks epics and stories with their edges and flattened descriptions", () => {
    const [none, epic, story] = parentOptions(options);
    expect(none).toEqual({ value: NO_PARENT, label: "None" });
    expect(epic).toMatchObject({ value: "epic:e1", edge: "epic", hint: "Epic", context: { text: "Epic" } });
    expect(story).toMatchObject({ value: "story:s1", edge: "story", indent: 1, context: { text: "Story in ", accent: "Accounts" } });
  });
  it("matches a search on either the story title or its epic", () => {
    const found = (q: string) => parentOptions(options).filter((o) => matchesQuery(o, q)).map((o) => o.value);
    expect(found("login")).toEqual(["story:s1"]);
    expect(found("accounts")).toEqual(["epic:e1", "story:s1"]);
  });
  it("leaves archived stories and epics out of the picker but still labels them", () => {
    const withArchived = {
      stories: [...options.stories, { id: "s2", title: "Old login", epicId: "e2", archived: true }],
      epics: [...options.epics, { id: "e2", title: "Legacy", termIds: [], archived: true }],
    };
    expect(parentOptions(withArchived).map((o) => o.value)).toEqual([NO_PARENT, "epic:e1", "story:s1"]);
    expect(parentLabel({ storyId: "s2", epicId: "e2" }, withArchived)).toBe("Old login in Legacy");
  });
  it("lists epics with edges, keeping an archived one that is selected", () => {
    const epics = [{ id: "e1", title: "Accounts" }, { id: "e2", title: "Legacy", archived: true }];
    expect(epicOptions(epics).map((o) => o.value)).toEqual(["e1"]);
    expect(epicOptions(epics, "e2").map((o) => o.value)).toEqual(["e1", "e2"]);
    expect(epicOptions(epics)[0]).toMatchObject({ edge: "epic" });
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

describe("archivedNote", () => {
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
  it("names the lab's day, not the UTC day, for an evening archive", () => {
    expect(archivedNote("2026-12-02T03:30:00.000Z")).toBe("It was archived Dec 1. It's hidden from views until restored.");
  });
});
