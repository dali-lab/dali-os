import { describe, expect, it } from "vitest";
import type { ComposerOptions, TaskProject } from "./task-api";
import {
  boardKindOf,
  boardSections,
  composerCanSubmit,
  composerFields,
  composerHint,
  defaultDueDate,
  taskBlockConfig,
  taskPlaceLabel,
} from "./task-composer-state";

const projects: TaskProject[] = [
  { id: "core", name: "Core taskboard", kind: "CoreBoard", section: "lab" },
  { id: "edu", name: "Education taskboard", kind: "EducationBoard", section: "lab" },
  { id: "p1", name: "Campus Compost", kind: "Standard", section: "yours" },
  { id: "p2", name: "Dining Hall Map", kind: "Standard", section: "all" },
];

const offering = {
  id: "o1",
  name: "Intro to Web",
  type: "Workshop",
  status: "Active",
  startsOn: null,
  endsOn: null,
  sessions: ["2099-01-10"],
  thisTerm: true,
  defaultDueAt: "2099-01-09T00:00:00.000Z",
};

const options = (over: Partial<ComposerOptions> = {}): ComposerOptions => ({
  members: [],
  viewerId: "u1",
  kind: "Standard",
  sprint: { number: 6, startsOn: "2026-11-30T00:00:00.000Z" },
  defaultDueAt: "2026-12-06T00:00:00.000Z",
  epics: [],
  stories: [],
  offerings: [offering],
  ...over,
});

describe("taskBlockConfig", () => {
  it("fixes the board in a project doc the viewer can add tasks to", () => {
    expect(taskBlockConfig(projects, "p1")).toEqual({ projectId: "p1", defaultProjectId: null, offeringId: null, projects });
  });

  it("hides /task in a project doc the viewer can't add tasks to", () => {
    expect(taskBlockConfig(projects, "nope")).toBeNull();
  });

  it("offers /task elsewhere with no board chosen yet", () => {
    expect(taskBlockConfig(projects, null)).toEqual({ projectId: null, defaultProjectId: null, offeringId: null, projects });
  });

  it("hides /task for someone with no boards", () => {
    expect(taskBlockConfig([], null)).toBeNull();
  });

  it("starts an offering's doc on the Education board with that offering", () => {
    expect(taskBlockConfig(projects, null, "o1")).toMatchObject({ projectId: null, defaultProjectId: "edu", offeringId: "o1" });
  });

  it("ignores the offering when the viewer can't add to the Education board", () => {
    const own = projects.filter((p) => p.kind === "Standard");
    expect(taskBlockConfig(own, null, "o1")).toMatchObject({ defaultProjectId: null, offeringId: null });
  });
});

describe("boardSections", () => {
  it("orders lab boards, your projects, then all projects", () => {
    expect(boardSections(projects, "").map((s) => [s.label, s.boards.map((b) => b.name)])).toEqual([
      ["Lab boards", ["Core taskboard", "Education taskboard"]],
      ["Your projects", ["Campus Compost"]],
      ["All projects", ["Dining Hall Map"]],
    ]);
  });

  it("narrows every section by the search and drops empty ones", () => {
    expect(boardSections(projects, "  EDU").map((s) => s.boards.map((b) => b.name))).toEqual([["Education taskboard"]]);
    expect(boardSections(projects, "map").map((s) => s.label)).toEqual(["All projects"]);
    expect(boardSections(projects, "zzz")).toEqual([]);
  });

  it("treats a board with no section as one of your projects", () => {
    expect(boardSections([{ id: "x", name: "Old" }], "")[0]!.label).toBe("Your projects");
  });
});

describe("composerFields", () => {
  it("gives Standard boards a sprint and a parent", () => {
    expect(composerFields("Standard")).toEqual({ sprint: true, parent: true, offering: false });
  });

  it("gives the Core board a sprint but no parent", () => {
    expect(composerFields("CoreBoard")).toEqual({ sprint: true, parent: false, offering: false });
  });

  it("gives the Education board an offering but no sprint or parent", () => {
    expect(composerFields("EducationBoard")).toEqual({ sprint: false, parent: false, offering: true });
  });

  it("reads a board's kind, defaulting to Standard", () => {
    expect(boardKindOf(projects, "edu")).toBe("EducationBoard");
    expect(boardKindOf(projects, null)).toBe("Standard");
  });
});

describe("defaultDueDate", () => {
  it("is the board's suggested deadline", () => {
    expect(defaultDueDate(options(), null)).toBe("2026-12-06");
  });

  it("is the chosen offering's deadline on the Education board", () => {
    expect(defaultDueDate(options({ kind: "EducationBoard" }), "o1")).toBe("2099-01-09");
  });

  it("falls back to the board's deadline for an unknown offering and before options load", () => {
    expect(defaultDueDate(options(), "gone")).toBe("2026-12-06");
    expect(defaultDueDate(null, null)).toBe("");
  });
});

describe("composerHint", () => {
  const now = new Date("2026-12-02T12:00:00Z");

  it("explains the sprint deadline", () => {
    expect(composerHint(options(), null, false, now)).toBe("Due date is the end of Sprint 6.");
  });

  it("falls back to the week when the board has no sprint", () => {
    expect(composerHint(options({ sprint: null }), null, false, now)).toBe("Due date is the end of this week.");
  });

  it("explains the day before an offering's next session", () => {
    expect(composerHint(options({ kind: "EducationBoard" }), "o1", false, now)).toBe(
      "Due the day before the offering's next session.",
    );
  });

  it("explains the week's end on the Education board with no offering", () => {
    expect(composerHint(options({ kind: "EducationBoard" }), null, false, now)).toBe("Due date is the end of this week.");
  });

  it("goes quiet once the author picks a date", () => {
    expect(composerHint(options(), null, true, now)).toBe("");
    expect(composerHint(null, null, false, now)).toBe("");
  });
});

describe("taskPlaceLabel", () => {
  const base = { projectName: "Campus Compost", projectKind: "Standard", sprintNumber: 6 };

  it("adds the sprint in the task's own project doc only", () => {
    expect(taskPlaceLabel(base, true)).toBe("Sprint 6");
    expect(taskPlaceLabel(base, false)).toBe("Campus Compost · Sprint 6");
    expect(taskPlaceLabel({ ...base, sprintNumber: null }, false)).toBe("Campus Compost");
  });

  it("names the Core taskboard with its sprint", () => {
    expect(taskPlaceLabel({ projectName: "Core", projectKind: "CoreBoard", sprintNumber: 3 }, false)).toBe("Core taskboard · Sprint 3");
    expect(taskPlaceLabel({ projectName: "Core", projectKind: "CoreBoard" }, false)).toBe("Core taskboard");
  });

  it("names the offering on the Education board, or the board itself", () => {
    expect(taskPlaceLabel({ projectName: "Education", projectKind: "EducationBoard", offeringName: "Intro to Web" }, false)).toBe(
      "Intro to Web",
    );
    expect(taskPlaceLabel({ projectName: "Education", projectKind: "EducationBoard" }, false)).toBe("Education taskboard");
  });
});

describe("composerCanSubmit", () => {
  it("accepts a titled draft on a board, dated or not", () => {
    expect(composerCanSubmit({ title: "Send the SOW", projectId: "p1" })).toBe(true);
  });

  it("needs a title with real text", () => {
    expect(composerCanSubmit({ title: "   ", projectId: "p1" })).toBe(false);
  });

  it("needs a board", () => {
    expect(composerCanSubmit({ title: "Send the SOW", projectId: null })).toBe(false);
  });
});
