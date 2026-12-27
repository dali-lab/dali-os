import { describe, expect, it } from "vitest";
import { selectBoardTerms } from "../terms";
import { mergeTaskFields, EMPTY_TASK_FIELDS } from "../types";
import type { TaskCardModel } from "~/projects/lib/task-board";

const DAY = 86_400_000;
const terms = Array.from({ length: 12 }, (_, i) => ({
  id: `t${i}`,
  startMs: i * 100 * DAY,
  endMs: i * 100 * DAY + 70 * DAY,
  runs: i % 2 === 0 || i > 8,
}));

describe("selectBoardTerms", () => {
  it("keeps a bounded window of running terms around the current one", () => {
    const today = terms[6]!.startMs + DAY;
    const picked = selectBoardTerms(terms, today, "Standard");
    expect(picked.every((t) => t.runs)).toBe(true);
    expect(picked.map((t) => t.id)).toContain("t6");
    expect(picked.length).toBeLessThanOrEqual(8);
  });

  it("uses a narrower window for Core", () => {
    const today = terms[6]!.startMs + DAY;
    expect(selectBoardTerms(terms, today, "CoreBoard").length).toBeLessThanOrEqual(4);
  });

  it("anchors on the last running term after the board has finished", () => {
    const picked = selectBoardTerms(terms, 10_000 * DAY, "Standard");
    expect(picked[picked.length - 1]!.id).toBe("t11");
  });

  it("returns nothing when no term runs", () => {
    expect(selectBoardTerms(terms.map((t) => ({ ...t, runs: false })), 0, "Standard")).toEqual([]);
  });
});

describe("mergeTaskFields", () => {
  it("adds sprint fields and defaults tasks with none", () => {
    const tasks = [{ id: "a" }, { id: "b" }] as TaskCardModel[];
    const merged = mergeTaskFields(tasks, { a: { ...EMPTY_TASK_FIELDS, carryCount: 2 } });
    expect(merged[0]!.carryCount).toBe(2);
    expect(merged[1]).toMatchObject(EMPTY_TASK_FIELDS);
  });
});
