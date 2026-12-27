import { describe, expect, it } from "vitest";
import {
  arrowState,
  blockedLabel,
  blockersOf,
  buildDependencyIndex,
  dateConflicts,
  isBlocked,
  isBlocking,
  type DependencyNode,
} from "../blocked";

const node = (id: string, status: string, dependsOn: string[] = [], over: Partial<DependencyNode> = {}): DependencyNode => ({
  id,
  title: `Item ${id}`,
  status,
  dependsOn,
  ...over,
});

describe("blockersOf and isBlocked", () => {
  it("is not blocked with no dependencies", () => {
    const a = node("a", "Todo");
    const index = buildDependencyIndex([a]);
    expect(blockersOf(a, index)).toEqual([]);
    expect(isBlocked(a, index)).toBe(false);
  });

  it("is not blocked when every blocker is Done or Cancelled", () => {
    const a = node("a", "Todo", ["b", "c"]);
    const index = buildDependencyIndex([a, node("b", "Done"), node("c", "Cancelled")]);
    expect(isBlocked(a, index)).toBe(false);
  });

  it("is blocked by one open blocker", () => {
    const a = node("a", "Todo", ["b"]);
    const index = buildDependencyIndex([a, node("b", "InProgress")]);
    expect(blockersOf(a, index).map((b) => b.id)).toEqual(["b"]);
    expect(isBlocked(a, index)).toBe(true);
  });

  it("lists only the open blockers when there are several", () => {
    const a = node("a", "Todo", ["b", "c", "d"]);
    const index = buildDependencyIndex([a, node("b", "Backlog"), node("c", "Done"), node("d", "InReview")]);
    expect(blockersOf(a, index).map((b) => b.id)).toEqual(["b", "d"]);
  });

  it("ignores a blocker that is missing or archived", () => {
    const a = node("a", "Todo", ["gone", "old"]);
    const index = buildDependencyIndex([a, node("old", "Todo", [], { archived: true })]);
    expect(isBlocked(a, index)).toBe(false);
  });

  it("ignores a self link and duplicate ids", () => {
    const a = node("a", "Todo", ["a", "b", "b"]);
    const index = buildDependencyIndex([a, node("b", "Todo")]);
    expect(blockersOf(a, index).map((b) => b.id)).toEqual(["b"]);
  });

  it("terminates on a cycle and blocks both sides", () => {
    const a = node("a", "Todo", ["b"]);
    const b = node("b", "Todo", ["a"]);
    const index = buildDependencyIndex([a, b]);
    expect(isBlocked(a, index)).toBe(true);
    expect(isBlocked(b, index)).toBe(true);
    expect(isBlocking("a", index)).toBe(true);
  });

  it("treats an epic or story status the same as a task status", () => {
    const story = node("s2", "Backlog", ["s1"]);
    const index = buildDependencyIndex([story, node("s1", "InReview")]);
    expect(isBlocked(story, index)).toBe(true);
  });
});

describe("isBlocking", () => {
  it("is true for an open item an open item waits on", () => {
    const index = buildDependencyIndex([node("a", "Todo", ["b"]), node("b", "Todo")]);
    expect(isBlocking("b", index)).toBe(true);
    expect(isBlocking("a", index)).toBe(false);
  });

  it("is false once the blocker is Done or when the dependent is closed", () => {
    expect(isBlocking("b", buildDependencyIndex([node("a", "Todo", ["b"]), node("b", "Done")]))).toBe(false);
    expect(isBlocking("b", buildDependencyIndex([node("a", "Done", ["b"]), node("b", "Todo")]))).toBe(false);
  });

  it("is false for an unknown id", () => {
    expect(isBlocking("nope", buildDependencyIndex([]))).toBe(false);
  });
});

describe("blockedLabel", () => {
  it("names one blocker", () => {
    expect(blockedLabel([{ title: "Map tile caching" }])).toBe("Blocked by Map tile caching");
  });

  it("adds a count for more", () => {
    expect(blockedLabel([{ title: "A" }, { title: "B" }, { title: "C" }])).toBe("Blocked by A +2");
  });

  it("is null with no blockers", () => {
    expect(blockedLabel([])).toBeNull();
  });
});

describe("arrowState", () => {
  const blocker = { startsAt: "2026-10-05T00:00:00.000Z", endsAt: "2026-10-16T00:00:00.000Z" };

  it("is ok when the dependent starts after the blocker ends", () => {
    expect(arrowState(blocker, { startsAt: "2026-10-19T00:00:00.000Z", endsAt: null })).toBe("ok");
  });

  it("is ok when the dependent starts on the day the blocker ends", () => {
    expect(arrowState(blocker, { startsAt: "2026-10-16T09:00:00.000Z", endsAt: null })).toBe("ok");
  });

  it("is a conflict when the dependent starts before the blocker ends", () => {
    expect(arrowState(blocker, { startsAt: "2026-10-12T00:00:00.000Z", endsAt: null })).toBe("conflict");
  });

  it("has no arrow when either side is unscheduled", () => {
    expect(arrowState({ startsAt: null, endsAt: null }, { startsAt: "2026-10-12T00:00:00.000Z", endsAt: null })).toBeNull();
    expect(arrowState(blocker, { startsAt: null, endsAt: null })).toBeNull();
  });
});

describe("dateConflicts", () => {
  it("returns each blocker the item starts before", () => {
    const spans = new Map([
      ["b", { startsAt: "2026-10-05T00:00:00.000Z", endsAt: "2026-10-30T00:00:00.000Z" }],
      ["c", { startsAt: "2026-10-05T00:00:00.000Z", endsAt: "2026-10-09T00:00:00.000Z" }],
    ]);
    const item = { dependsOn: ["b", "c", "missing"], startsAt: "2026-10-12T00:00:00.000Z", endsAt: "2026-11-02T00:00:00.000Z" };
    expect(dateConflicts(item, spans)).toEqual([{ blockerId: "b", startsBeforeBlockerEnds: true }]);
  });
});
