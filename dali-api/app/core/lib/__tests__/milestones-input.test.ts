import { describe, expect, it } from "vitest";
import { milestoneIntent, parseMilestoneForm } from "../milestones-input";

function parse(fields: Record<string, string>) {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.set(k, v);
  return milestoneIntent.safeParse(parseMilestoneForm(form));
}

describe("milestone update intent", () => {
  it("reads show on projects as a boolean", () => {
    const on = parse({ intent: "update", id: "m1", showOnProjects: "true" });
    const off = parse({ intent: "update", id: "m1", showOnProjects: "false" });
    expect(on.success && on.data).toMatchObject({ showOnProjects: true });
    expect(off.success && off.data).toMatchObject({ showOnProjects: false });
  });

  it("leaves it unset when absent and rejects other values", () => {
    const none = parse({ intent: "update", id: "m1", title: "x" });
    expect(none.success && "showOnProjects" in none.data && none.data.showOnProjects).toBeFalsy();
    expect(parse({ intent: "update", id: "m1", showOnProjects: "maybe" }).success).toBe(false);
  });
});

describe("milestone deadline input", () => {
  it("accepts a date and an empty value that clears it", () => {
    const set = parse({ intent: "update", id: "m1", dueOn: "2026-12-04" });
    expect(set.success && set.data.intent === "update" && set.data.dueOn).toBe("2026-12-04");
    const cleared = parse({ intent: "update", id: "m1", dueOn: "" });
    expect(cleared.success && cleared.data.intent === "update" && cleared.data.dueOn).toBe("");
  });

  it("rejects a malformed or impossible date", () => {
    expect(parse({ intent: "update", id: "m1", dueOn: "Dec 4" }).success).toBe(false);
    expect(parse({ intent: "update", id: "m1", dueOn: "2026-02-30" }).success).toBe(false);
  });

  it("takes a deadline on create", () => {
    const res = parse({ intent: "create", termId: "t1", week: "2", title: "A", dueOn: "2026-12-04" });
    expect(res.success && res.data.intent === "create" && res.data.dueOn).toBe("2026-12-04");
  });
});

describe("milestone rich notes input", () => {
  it("parses a block list", () => {
    const res = parse({ intent: "update", id: "m1", notesDoc: JSON.stringify([{ type: "paragraph" }]) });
    expect(res.success && res.data.intent === "update" && res.data.notesDoc).toEqual([{ type: "paragraph" }]);
  });

  it("reads null as removing the notes", () => {
    const res = parse({ intent: "update", id: "m1", notesDoc: "null" });
    expect(res.success && res.data.intent === "update" && res.data.notesDoc).toBeNull();
  });

  it("rejects anything that isn't a block list", () => {
    expect(parse({ intent: "update", id: "m1", notesDoc: "{\"type\":\"doc\"}" }).success).toBe(false);
    expect(parse({ intent: "update", id: "m1", notesDoc: "not json" }).success).toBe(false);
    expect(parse({ intent: "update", id: "m1", notesDoc: "\"text\"" }).success).toBe(false);
  });
});

describe("milestone assignment input", () => {
  function parseForm(entries: [string, string][]) {
    const form = new FormData();
    for (const [k, v] of entries) form.append(k, v);
    return milestoneIntent.safeParse(parseMilestoneForm(form));
  }

  it("reads groups and projects as lists", () => {
    const res = parseForm([
      ["intent", "update"],
      ["id", "m1"],
      ["groupIds", "g1"],
      ["groupIds", "g2"],
      ["projectIds", "p1"],
    ]);
    expect(res.success && res.data.intent === "update" && res.data.groupIds).toEqual(["g1", "g2"]);
    expect(res.success && res.data.intent === "update" && res.data.projectIds).toEqual(["p1"]);
  });

  it("clears every list when the assignment was changed to the whole lab", () => {
    const res = parseForm([
      ["intent", "update"],
      ["id", "m1"],
      ["audienceTouched", "1"],
      ["showOnProjects", "false"],
    ]);
    expect(res.success && res.data.intent === "update" && res.data).toMatchObject({
      ownerIds: [],
      groupIds: [],
      projectIds: [],
      showOnProjects: false,
    });
  });

  it("leaves the lists alone when the assignment wasn't touched", () => {
    const res = parseForm([
      ["intent", "update"],
      ["id", "m1"],
      ["title", "New"],
    ]);
    expect(res.success && res.data.intent === "update" && res.data.groupIds).toBeUndefined();
    expect(res.success && res.data.intent === "update" && res.data.projectIds).toBeUndefined();
  });

  it("takes all projects on create", () => {
    const res = parseForm([
      ["intent", "create"],
      ["termId", "t1"],
      ["week", "1"],
      ["title", "A"],
      ["showOnProjects", "true"],
    ]);
    expect(res.success && res.data.intent === "create" && res.data.showOnProjects).toBe(true);
  });
});

describe("milestone checklist input", () => {
  it("reads each checklist intent", () => {
    expect(parse({ intent: "checklist-add", id: "m1", title: "File issues" }).data).toEqual({
      intent: "checklist-add",
      id: "m1",
      title: "File issues",
    });
    expect(parse({ intent: "checklist-rename", itemId: "i1", title: "B" }).success).toBe(true);
    expect(parse({ intent: "checklist-remove", itemId: "i1" }).success).toBe(true);
    expect(parse({ intent: "checklist-clear", id: "m1" }).success).toBe(true);
  });

  it("rejects a checklist intent missing its ids", () => {
    expect(parse({ intent: "checklist-add", title: "A" }).success).toBe(false);
    expect(parse({ intent: "checklist-rename", title: "A" }).success).toBe(false);
    expect(parse({ intent: "checklist-remove" }).success).toBe(false);
    expect(parse({ intent: "checklist-clear" }).success).toBe(false);
  });
});

describe("ticking a checklist item on the Core page", () => {
  it("reads done as a boolean", () => {
    expect(parse({ intent: "checklist-done", itemId: "i1", done: "true" }).data).toEqual({
      intent: "checklist-done",
      itemId: "i1",
      done: true,
    });
    expect(parse({ intent: "checklist-done", itemId: "i1", done: "false" }).data).toMatchObject({ done: false });
  });

  it("rejects a missing item or a done that isn't true or false", () => {
    expect(parse({ intent: "checklist-done", done: "true" }).success).toBe(false);
    expect(parse({ intent: "checklist-done", itemId: "i1", done: "yes" }).success).toBe(false);
  });
});

describe("adding an item to the taskboard", () => {
  it("needs the item id", () => {
    expect(parse({ intent: "to-taskboard", id: "m1" }).data).toEqual({ intent: "to-taskboard", id: "m1" });
    expect(parse({ intent: "to-taskboard" }).success).toBe(false);
  });
});
