import { describe, expect, it } from "vitest";
import { blockedByOptions } from "../dependencies";
import { sprintPickerOptions, type FlatSprint } from "../sprints";

const DAY = 86_400_000;
const start = Date.UTC(2026, 9, 26);
const sprint = (n: number, i: number): FlatSprint => ({
  number: n,
  startsOn: start + i * 7 * DAY,
  endsOn: start + i * 7 * DAY + 6 * DAY,
  dueDefault: start + i * 7 * DAY + 6 * DAY,
  termId: "t1",
  termCode: "26F",
});
const sprints = [sprint(5, 0), sprint(6, 1), sprint(7, 2), sprint(8, 3)];

describe("sprintPickerOptions", () => {
  it("puts this sprint and next sprint first, then none, then the rest in order", () => {
    const out = sprintPickerOptions(sprints, sprints[1]!.startsOn, start + 8 * DAY, "none");
    expect(out.map((o) => [o.label, o.value])).toEqual([
      ["This sprint", String(sprints[1]!.startsOn)],
      ["Next sprint", String(sprints[2]!.startsOn)],
      ["No sprint", "none"],
      ["Sprint 5", String(sprints[0]!.startsOn)],
      ["Sprint 8", String(sprints[3]!.startsOn)],
    ]);
    expect(out[0]!.description).toBe("Sprint 6 · Nov 2 – Nov 8");
  });

  it("skips this sprint when none is running and still offers the next", () => {
    const out = sprintPickerOptions(sprints, null, start - 3 * DAY, "none");
    expect(out.map((o) => o.label)).toEqual(["Next sprint", "No sprint", "Sprint 6", "Sprint 7", "Sprint 8"]);
  });

  it("has no next sprint in the last one", () => {
    const out = sprintPickerOptions(sprints, sprints[3]!.startsOn, start + 22 * DAY, "none");
    expect(out.map((o) => o.label)).toEqual(["This sprint", "No sprint", "Sprint 5", "Sprint 6", "Sprint 7"]);
  });

  it("lists only the no sprint choice when there are no sprints", () => {
    expect(sprintPickerOptions([], null, start, "none")).toEqual([{ value: "none", label: "No sprint" }]);
  });
});

describe("blockedByOptions", () => {
  const stories = [{ id: "s1", epicId: "e1" }, { id: "s2", epicId: "e1" }];
  const t = (id: string, over: Record<string, unknown> = {}) => ({
    id,
    title: id,
    status: "Todo" as const,
    storyId: null as string | null,
    epicId: null as string | null,
    ...over,
  });
  const tasks = [
    t("far"),
    t("sibling", { storyId: "s2", epicId: "e1" }),
    t("peer", { storyId: "s1", epicId: "e1" }),
    t("epic-only", { epicId: "e1" }),
    t("me", { storyId: "s1", epicId: "e1" }),
    t("done", { storyId: "s1", status: "Done" }),
    t("cancelled", { storyId: "s1", status: "Cancelled" }),
  ];

  it("lists the same story, then the same epic, then the rest, without itself or finished tasks", () => {
    const out = blockedByOptions({ tasks, stories, selfId: "me", storyId: "s1", epicId: "e1", selected: [] });
    expect(out.map((o) => [o.value, o.description])).toEqual([
      ["peer", "In this story"],
      ["sibling", "In this epic"],
      ["epic-only", "In this epic"],
      ["far", undefined],
    ]);
  });

  it("keeps a finished task that is already selected", () => {
    const out = blockedByOptions({ tasks, stories, selfId: "me", storyId: "s1", epicId: "e1", selected: ["done"] });
    expect(out.map((o) => o.value)).toContain("done");
    expect(out.map((o) => o.value)).not.toContain("cancelled");
  });

  it("finds the epic through the story when only a story is given", () => {
    const out = blockedByOptions({ tasks, stories, storyId: "s1", epicId: null, selected: [] });
    expect(out.slice(0, 3).map((o) => o.value)).toEqual(["peer", "me", "sibling"]);
  });

  it("keeps the original order when there is no parent", () => {
    const out = blockedByOptions({ tasks, stories, storyId: null, epicId: null, selected: [] });
    expect(out.map((o) => o.value)).toEqual(["far", "sibling", "peer", "epic-only", "me"]);
    expect(out.every((o) => o.description === undefined)).toBe(true);
  });
});
