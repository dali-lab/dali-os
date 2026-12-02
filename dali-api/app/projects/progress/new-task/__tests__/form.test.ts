import { describe, expect, it } from "vitest";
import {
  autoDomain,
  canSubmit,
  createBody,
  followUpPatch,
  initialForm,
  keepChips,
  ownerLabel,
  withSprint,
  withStatus,
  type SeedContext,
} from "../form";
import type { ProgressBoardData } from "../../types";

const DAY = 86_400_000;
const start = Date.UTC(2026, 9, 26);
const sprints = [0, 1, 2].map((i) => ({
  number: i + 5,
  startsOn: start + i * 7 * DAY,
  endsOn: start + i * 7 * DAY + 6 * DAY,
  dueDefault: start + i * 7 * DAY + 6 * DAY,
}));

function data(kind: ProgressBoardData["boardKind"] = "Standard"): ProgressBoardData {
  return {
    boardKind: kind,
    projectId: "p1",
    projectName: "Dalimap",
    teamSizes: {},
    anchor: "Monday",
    weekday: null,
    meetingId: null,
    todayMs: start + 8 * DAY,
    terms: [{ id: "t1", code: "26F", startMs: start - 30 * DAY, endMs: start + 40 * DAY, runs: true, sprints }],
    currentTermId: "t1",
    currentSprintStart: sprints[1]!.startsOn,
    canEditSettings: true,
    meetingOptions: [],
    labMilestones: [],
    members: [],
    rollups: { stories: {}, epics: {} },
    taskFields: {},
  };
}

function ctx(over: Partial<SeedContext> = {}, kind: ProgressBoardData["boardKind"] = "Standard"): SeedContext {
  return {
    data: data(kind),
    options: { stories: [{ id: "s1", title: "Login", epicId: "e1" }] },
    currentUserId: "u1",
    selectedSprintStart: sprints[2]!.startsOn,
    panelStoryId: null,
    ...over,
  };
}

describe("initialForm seeding", () => {
  it("starts from the selected sprint, the creator and the sprint default deadline", () => {
    const form = initialForm({}, ctx());
    expect(form.status).toBe("Todo");
    expect(form.sprintStartsOn).toBe(sprints[2]!.startsOn);
    expect(form.assigneeIds).toEqual(["u1"]);
    expect(form.deadline).toEqual({ dueAt: new Date(sprints[2]!.dueDefault).toISOString(), dueAtDefault: true });
  });

  it("takes status and owner from a board column group", () => {
    const form = initialForm({ status: "InProgress", ownerId: "u2" }, ctx());
    expect(form.status).toBe("InProgress");
    expect(form.assigneeIds).toEqual(["u2"]);
  });

  it("leaves the task unassigned for an unassigned group", () => {
    expect(initialForm({ ownerId: null }, ctx()).assigneeIds).toEqual([]);
  });

  it("files the task under a seeded story and its epic", () => {
    const form = initialForm({ storyId: "s1" }, ctx());
    expect(form.storyId).toBe("s1");
    expect(form.epicId).toBe("e1");
  });

  it("uses the story of the open panel when the opener gives none", () => {
    expect(initialForm({}, ctx({ panelStoryId: "s1" })).storyId).toBe("s1");
  });

  it("seeds an epic without a story", () => {
    const form = initialForm({ epicId: "e9" }, ctx());
    expect(form.epicId).toBe("e9");
    expect(form.storyId).toBe("");
  });

  it("honors an explicit sprint seed over the selected sprint", () => {
    expect(initialForm({ sprintStartsOn: sprints[0]!.startsOn }, ctx()).sprintStartsOn).toBe(sprints[0]!.startsOn);
  });

  it("puts a Backlog task in no sprint with no deadline", () => {
    const form = initialForm({ status: "Backlog" }, ctx());
    expect(form.sprintStartsOn).toBeNull();
    expect(form.deadline).toEqual({ dueAt: null, dueAtDefault: false });
  });

  it("has no parent on the Core board", () => {
    const form = initialForm({ storyId: "s1" }, ctx({}, "CoreBoard"));
    expect(form.storyId).toBe("");
    expect(form.epicId).toBe("");
  });

  it("carries an education offering through", () => {
    expect(initialForm({ offeringId: "o1" }, ctx({}, "EducationBoard")).offeringId).toBe("o1");
  });
});

describe("form transitions", () => {
  const c = ctx();
  it("clears the sprint and deadline when moved to Backlog, and restores the default after", () => {
    const todo = initialForm({}, c);
    const backlog = withStatus(todo, "Backlog", c);
    expect(backlog.sprintStartsOn).toBeNull();
    expect(backlog.deadline.dueAt).toBeNull();
    const back = withStatus(backlog, "Todo", c);
    expect(back.sprintStartsOn).toBe(sprints[2]!.startsOn);
    expect(back.deadline.dueAtDefault).toBe(true);
  });

  it("keeps a hand-picked deadline when only the status changes", () => {
    const picked = { ...initialForm({}, c), deadline: { dueAt: "2026-11-30T00:00:00.000Z", dueAtDefault: false } };
    expect(withStatus(picked, "InProgress", c).deadline.dueAt).toBe("2026-11-30T00:00:00.000Z");
  });

  it("moves a default deadline with the sprint but not a hand-picked one", () => {
    const form = initialForm({}, c);
    expect(withSprint(form, sprints[0]!.startsOn, c.data).deadline.dueAt).toBe(new Date(sprints[0]!.dueDefault).toISOString());
    const picked = { ...form, deadline: { dueAt: "2026-11-30T00:00:00.000Z", dueAtDefault: false } };
    expect(withSprint(picked, sprints[0]!.startsOn, c.data).deadline.dueAt).toBe("2026-11-30T00:00:00.000Z");
  });
});

describe("createBody and follow-up", () => {
  const c = ctx();
  it("sends only the title and inherited fields, leaving a default deadline to the server", () => {
    const form = { ...initialForm({ storyId: "s1" }, c), title: "  Wire it  " };
    expect(createBody(form)).toEqual({
      title: "Wire it",
      status: "Todo",
      epicId: "e1",
      storyId: "s1",
      assigneeIds: ["u1"],
      sprintStartsOn: new Date(sprints[2]!.startsOn).toISOString(),
    });
  });

  it("sends a hand-picked deadline, description, start and GitHub repo", () => {
    const form = {
      ...initialForm({}, c),
      title: "T",
      description: " More ",
      startsAt: "2026-11-02T00:00:00.000Z",
      githubRepo: "dali-lab/app",
      deadline: { dueAt: "2026-11-30T00:00:00.000Z", dueAtDefault: false },
    };
    expect(createBody(form)).toMatchObject({
      description: "More",
      startsAt: "2026-11-02T00:00:00.000Z",
      dueAt: "2026-11-30T00:00:00.000Z",
      github: { repo: "dali-lab/app" },
    });
  });

  it("sends a null sprint for Backlog", () => {
    expect(createBody({ ...initialForm({ status: "Backlog" }, c), title: "T" })).toMatchObject({ status: "Backlog", sprintStartsOn: null });
  });

  it("sends assignees in the create body and omits them when empty", () => {
    const form = { ...initialForm({ ownerId: null }, c), title: "T" };
    expect(createBody(form)).not.toHaveProperty("assigneeIds");
    expect(createBody({ ...form, assigneeIds: ["u1", "u2"] })).toMatchObject({ assigneeIds: ["u1", "u2"] });
  });

  it("patches domain and blockers after create, and skips the call when empty", () => {
    const form = { ...initialForm({ ownerId: null }, c), title: "T" };
    expect(followUpPatch(form, { hasDomain: true })).toBeNull();
    const full = { ...form, assigneeIds: ["u1"], domainId: "d1", dependsOn: ["t9"] };
    expect(followUpPatch(full, { hasDomain: true })).toEqual({ domainId: "d1", dependsOn: ["t9"] });
    expect(followUpPatch(full, { hasDomain: false })).toEqual({ dependsOn: ["t9"] });
  });

  it("requires only a title", () => {
    expect(canSubmit({ ...initialForm({}, c), title: "   " })).toBe(false);
    expect(canSubmit({ ...initialForm({}, c), title: "x" })).toBe(true);
  });

  it("keeps the chips and clears the text fields for Create more", () => {
    const form = { ...initialForm({ storyId: "s1" }, c), title: "T", description: "D", dependsOn: ["t1"], githubRepo: "r" };
    const next = keepChips(form);
    expect(next).toMatchObject({ title: "", description: "", dependsOn: [], githubRepo: "", storyId: "s1", status: "Todo" });
    expect(next.deadline).toEqual(form.deadline);
  });
});

describe("assignee helpers", () => {
  const members = [
    { id: "u1", name: "Ada Lovelace", domainId: null },
    { id: "u2", name: "Grace Hopper", domainId: "d2" },
  ];
  it("labels the current user with (you) and counts extras", () => {
    expect(ownerLabel(["u1"], members, "u1")).toBe("Ada (you)");
    expect(ownerLabel(["u2", "u1"], members, "u1")).toBe("Grace +1");
    expect(ownerLabel([], members, "u1")).toBe("Unassigned");
  });
  it("fills the domain from the first assignee who has one", () => {
    expect(autoDomain(["u1", "u2"], members)).toBe("d2");
    expect(autoDomain(["u1"], members)).toBe("");
  });
});
