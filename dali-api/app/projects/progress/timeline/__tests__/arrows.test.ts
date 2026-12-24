import { describe, expect, it } from "vitest";
import { conflictCopy, dependencyArrows, type ArrowLine, type ArrowRow } from "../arrows";
import { columnsForTerm } from "../sources";

const d = (s: string) => Date.parse(`${s}T00:00:00Z`);
const TERM = { code: "26S", startsAt: "2026-03-30T00:00:00.000Z", endsAt: "2026-06-10T00:00:00.000Z" };
const columns = columnsForTerm(TERM, d("2026-04-22"));

const row = (id: string, kind: string, start: string | null, end: string | null, dependsOn: string[] = []): ArrowRow => ({
  id,
  kind,
  title: id,
  startMs: start ? d(start) : null,
  endMs: end ? d(end) : null,
  dependsOn,
  done: 1,
  total: 4,
});

const line = (r: ArrowRow, h = r.kind === "story" ? 30 : 40): ArrowLine => ({ h, row: r });
const gap = (h = 30): ArrowLine => ({ h, row: null });

describe("dependencyArrows", () => {
  const e1 = row("e1", "epic", "2026-04-06", "2026-04-19");
  const e2 = row("e2", "epic", "2026-04-27", "2026-05-10", ["e1"]);

  it("goes from the blocker end to the dependent start, one row down", () => {
    const [arrow] = dependencyArrows([line(e1), line(e2)], columns, 1000);
    expect(arrow).toMatchObject({ blockerId: "e1", dependentId: "e2", state: "ok" });
    expect(arrow!.d.startsWith("M ")).toBe(true);
    expect(arrow!.d).toContain("V 60");
    expect(arrow!.d).toMatch(/M \d+(\.\d+)? 20 /);
  });

  it("starts at the blocker's end and runs 12px out before its first turn", () => {
    const [arrow] = dependencyArrows([line(e1), line(e2)], columns, 1000);
    const [, x, y] = arrow!.d.match(/^M ([\d.]+) ([\d.]+) H ([\d.]+)/)!.map(Number) as [number, number, number];
    expect(arrow!.start).toEqual({ x, y });
    expect(y).toBe(20);
    expect(Number(arrow!.d.match(/^M [\d.]+ [\d.]+ H ([\d.]+)/)![1])).toBe(x + 12);
  });

  it("jogs 12px past the blocker before routing between the rows when they overlap", () => {
    const early = row("e2", "epic", "2026-04-13", "2026-05-10", ["e1"]);
    const [arrow] = dependencyArrows([line(e1), line(early)], columns, 1000);
    expect(Number(arrow!.d.match(/^M [\d.]+ [\d.]+ H ([\d.]+)/)![1])).toBe(arrow!.start.x + 12);
  });

  it("marks a dependent that starts before the blocker ends as a conflict and routes around the row", () => {
    const early = row("e2", "epic", "2026-04-13", "2026-05-10", ["e1"]);
    const [arrow] = dependencyArrows([line(e1), line(early)], columns, 1000);
    expect(arrow!.state).toBe("conflict");
    expect(arrow!.d).toContain("V 40");
  });

  it("draws nothing when either side is unscheduled or outside the grid", () => {
    expect(dependencyArrows([line(e1), line(row("e2", "epic", null, null, ["e1"]))], columns, 1000)).toEqual([]);
    expect(dependencyArrows([line(row("e1", "epic", null, null)), line(e2)], columns, 1000)).toEqual([]);
    expect(dependencyArrows([line(e1), line(row("e2", "epic", "2027-04-27", "2027-05-10", ["e1"]))], columns, 1000)).toEqual([]);
  });

  it("draws nothing before the grid has a width", () => {
    expect(dependencyArrows([line(e1), line(e2)], columns, 0)).toEqual([]);
  });

  it("ignores a blocker that is not in the lines, as a collapsed epic's stories are not", () => {
    const s1 = row("s1", "story", "2026-04-06", "2026-04-12");
    const s2 = row("s2", "story", "2026-04-13", "2026-04-19", ["s1"]);
    expect(dependencyArrows([line(e1)], columns, 1000)).toEqual([]);
    expect(dependencyArrows([line(e1), line(s1), line(s2)], columns, 1000).map((a) => a.key)).toEqual(["s1>s2"]);
    expect(dependencyArrows([line(e1), line(s2)], columns, 1000)).toEqual([]);
  });

  it("does not link an epic to a story", () => {
    const s1 = row("s1", "story", "2026-04-06", "2026-04-12", ["e1"]);
    expect(dependencyArrows([line(e1), line(s1)], columns, 1000)).toEqual([]);
  });

  it("shifts by the height of a picker line above without changing the route", () => {
    const ys = (path: string) => [...path.matchAll(/[MV] (?:[\d.]+ )?([\d.]+)/g)].map((m) => Number(m[1]));
    const plain = dependencyArrows([line(e1), line(e2)], columns, 1000)[0]!;
    const withPicker = dependencyArrows([gap(30), line(e1), line(e2)], columns, 1000)[0]!;
    expect(ys(withPicker.d)).toEqual(ys(plain.d).map((y) => y + 30));
    expect(withPicker.key).toBe(plain.key);
  });
});

describe("conflictCopy", () => {
  it("names both, the weeks and the tasks left", () => {
    const blocker = row("Trail reports", "epic", "2026-04-06", "2026-04-26", []);
    const dependent = row("Map layers", "epic", "2026-04-13", "2026-05-10", ["Trail reports"]);
    const copy = conflictCopy(dependent, blocker, columns);
    expect(copy.title).toBe("Map layers starts before Trail reports ends");
    expect(copy.body).toBe(
      "Map layers starts in week 3. Trail reports ends in week 4 and has 3 tasks left. Move Map layers or shorten Trail reports.",
    );
  });

  it("leaves out the tasks clause when none are left and uses dates when columns are terms", () => {
    const blocker = { ...row("A", "epic", "2026-04-06", "2026-04-19"), done: 4, total: 4 };
    const dependent = row("B", "epic", "2026-04-13", "2026-05-10", ["A"]);
    expect(conflictCopy(dependent, blocker, columns).body).not.toContain("left");
    const termColumns = columns.map((c) => ({ ...c, week: null }));
    expect(conflictCopy(dependent, blocker, termColumns).body).toMatch(/B starts in \w{3} \d+/);
  });
});
