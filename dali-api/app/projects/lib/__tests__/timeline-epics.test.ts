import { describe, it, expect } from "vitest";
import { buildTimelineEpics, type TimelineEpicRow, type TimelineTaskRow } from "../timeline-epics";

const D = (iso: string) => new Date(iso);

function epicRow(over: Partial<TimelineEpicRow> = {}): TimelineEpicRow {
  return {
    id: "e1",
    title: "Epic 1",
    description: null,
    startsAt: null,
    endsAt: null,
    stories: [],
    ...over,
  };
}

function taskRow(over: Partial<TimelineTaskRow> = {}): TimelineTaskRow {
  return {
    id: "t1",
    epicId: null,
    storyId: null,
    startsAt: null,
    dueAt: null,
    title: "Task",
    status: "Todo",
    assignees: [],
    ...over,
  };
}

describe("buildTimelineEpics", () => {
  it("hangs an epic-linked task with no story directly under the epic", () => {
    const [epic] = buildTimelineEpics({
      epics: [epicRow({ startsAt: D("2026-01-05"), endsAt: D("2026-01-20") })],
      tasks: [
        taskRow({
          id: "direct",
          epicId: "e1",
          storyId: null,
          startsAt: D("2026-01-06"),
          dueAt: D("2026-01-10"),
        }),
      ],
    });
    expect(epic.stories).toHaveLength(0);
    expect(epic.tasks.map((t) => t.id)).toEqual(["direct"]);
  });

  it("widens an otherwise-undated epic to cover its direct tasks", () => {
    const [epic] = buildTimelineEpics({
      epics: [epicRow()], // no explicit dates, no stories
      tasks: [
        taskRow({ id: "d", epicId: "e1", startsAt: D("2026-02-02"), dueAt: D("2026-02-09") }),
      ],
    });
    // Without the direct-task pass the epic would be null-spanned (unscheduled).
    expect(epic.startsAt).toBe(D("2026-02-02").toISOString());
    expect(epic.endsAt).toBe(D("2026-02-09").toISOString());
  });

  it("still nests story-linked tasks under their story, not the epic", () => {
    const [epic] = buildTimelineEpics({
      epics: [
        epicRow({
          stories: [
            {
              id: "s1",
              title: "Story",
              notes: "n",
              startsAt: D("2026-03-01"),
              endsAt: D("2026-03-10"),
            },
          ],
        }),
      ],
      tasks: [taskRow({ id: "st", epicId: "e1", storyId: "s1", dueAt: D("2026-03-05") })],
    });
    expect(epic.tasks).toHaveLength(0);
    expect(epic.stories[0].tasks.map((t) => t.id)).toEqual(["st"]);
  });

  it("drops a task linked to neither an epic nor a story", () => {
    const [epic] = buildTimelineEpics({
      epics: [epicRow({ startsAt: D("2026-01-05"), endsAt: D("2026-01-20") })],
      tasks: [taskRow({ id: "loose", epicId: null, storyId: null, dueAt: D("2026-01-08") })],
    });
    expect(epic.tasks).toHaveLength(0);
    expect(epic.stories).toHaveLength(0);
  });

  it("keeps the epic placeable from direct tasks even when task bars are omitted", () => {
    const [epic] = buildTimelineEpics({
      epics: [epicRow()],
      tasks: [taskRow({ id: "d", epicId: "e1", startsAt: D("2026-04-01"), dueAt: D("2026-04-05") })],
      includeTasks: false,
    });
    // Bars aren't shipped (partner hub), but the span still resolves so the epic
    // draws rather than falling to "unscheduled".
    expect(epic.tasks).toHaveLength(0);
    expect(epic.startsAt).toBe(D("2026-04-01").toISOString());
    expect(epic.endsAt).toBe(D("2026-04-05").toISOString());
  });

  it("leaves out archived epics and archived stories, and does not widen the epic with their tasks", () => {
    const story = (id: string, archivedAt: Date | null) => ({
      id,
      title: id,
      notes: null,
      startsAt: D("2026-01-05"),
      endsAt: D("2026-01-10"),
      archivedAt,
    });
    const epics = buildTimelineEpics({
      epics: [
        epicRow({ id: "e1", stories: [story("live", null), story("gone", D("2026-01-01"))] }),
        epicRow({ id: "e2", archivedAt: D("2026-01-01"), stories: [story("under-archived", null)] }),
      ],
      tasks: [taskRow({ id: "late", epicId: "e1", storyId: "gone", startsAt: D("2026-03-01"), dueAt: D("2026-03-05") })],
    });
    expect(epics.map((e) => e.id)).toEqual(["e1"]);
    expect(epics[0].stories.map((s) => s.id)).toEqual(["live"]);
    expect(epics[0].tasks).toHaveLength(0);
    expect(epics[0].endsAt).toBe(D("2026-01-10").toISOString());
  });

  it("keeps a story with no dates anywhere as a row with no span, and leaves the epic unscheduled", () => {
    const [epic] = buildTimelineEpics({
      epics: [
        epicRow({
          stories: [{ id: "s1", title: "New story", notes: null, startsAt: null, endsAt: null }],
        }),
      ],
      tasks: [taskRow({ id: "undated", epicId: "e1", storyId: "s1" })],
    });
    expect(epic.stories).toEqual([
      { id: "s1", title: "New story", description: null, incomplete: true, startsAt: null, endsAt: null, tasks: [] },
    ]);
    expect(epic.startsAt).toBeNull();
    expect(epic.endsAt).toBeNull();
  });

  it("places an undated story inside a dated epic on the epic's span", () => {
    const [epic] = buildTimelineEpics({
      epics: [
        epicRow({
          startsAt: D("2026-01-05"),
          endsAt: D("2026-01-20"),
          stories: [{ id: "s1", title: "S", notes: "n", startsAt: null, endsAt: null }],
        }),
      ],
      tasks: [],
    });
    expect(epic.stories[0].startsAt).toBe(D("2026-01-05").toISOString());
    expect(epic.stories[0].endsAt).toBe(D("2026-01-20").toISOString());
  });

  it("keeps undated stories next to dated ones without letting them move the epic", () => {
    const [epic] = buildTimelineEpics({
      epics: [
        epicRow({
          stories: [
            { id: "dated", title: "D", notes: null, startsAt: D("2026-02-02"), endsAt: D("2026-02-09") },
            { id: "undated", title: "U", notes: null, startsAt: null, endsAt: null },
          ],
        }),
      ],
      tasks: [],
      includeTasks: false,
    });
    expect(epic.stories.map((s) => [s.id, s.startsAt, s.incomplete])).toEqual([
      ["dated", D("2026-02-02").toISOString(), false],
      ["undated", null, true],
    ]);
    expect(epic.startsAt).toBe(D("2026-02-02").toISOString());
    expect(epic.endsAt).toBe(D("2026-02-09").toISOString());
  });

  it("carries dependsOn on epics and stories when the rows have it", () => {
    const [epic] = buildTimelineEpics({
      epics: [
        epicRow({
          dependsOn: ["e0"],
          stories: [{ id: "s1", title: "S", notes: null, startsAt: D("2026-01-05"), endsAt: D("2026-01-09"), dependsOn: ["s0"] }],
        }),
      ],
      tasks: [],
    });
    expect(epic.dependsOn).toEqual(["e0"]);
    expect(epic.stories[0].dependsOn).toEqual(["s0"]);
  });

  it("leaves dependsOn off rows that do not carry it, so partner payloads keep their shape", () => {
    const [epic] = buildTimelineEpics({
      epics: [epicRow({ stories: [{ id: "s1", title: "S", notes: null, startsAt: null, endsAt: null }] })],
      tasks: [],
    });
    expect(epic).not.toHaveProperty("dependsOn");
    expect(epic.stories[0]).not.toHaveProperty("dependsOn");
  });
});

