import { describe, expect, it } from "vitest";
import { NO_FILTERS, activeFilterCount, applyFilters, applyFiltersToParams, parseFilters } from "../state";
import type { ProgressTask } from "../types";

const task = (id: string) => ({ id, title: id, status: "InProgress", assignees: [], dueAt: null }) as unknown as ProgressTask;

describe("needs attention filter", () => {
  it("reads attn=1 only on a Standard board with the flag on", () => {
    const p = new URLSearchParams("attn=1");
    expect(parseFilters(p, "Standard", true).attention).toBe(true);
    expect(parseFilters(p, "Standard", false).attention).toBeUndefined();
    expect(parseFilters(p, "Standard").attention).toBeUndefined();
    expect(parseFilters(p, "CoreBoard", true).attention).toBeUndefined();
    expect(parseFilters(new URLSearchParams(""), "Standard", true).attention).toBeUndefined();
  });

  it("writes and clears the param", () => {
    const p = new URLSearchParams();
    applyFiltersToParams(p, { ...NO_FILTERS, attention: true });
    expect(p.get("attn")).toBe("1");
    applyFiltersToParams(p, NO_FILTERS);
    expect(p.has("attn")).toBe(false);
  });

  it("counts as an active filter", () => {
    expect(activeFilterCount({ ...NO_FILTERS, attention: true })).toBe(1);
  });

  it("keeps only flagged tasks", () => {
    const tasks = [task("a"), task("b"), task("c")];
    const ids = new Set(["b"]);
    expect(applyFilters(tasks, { ...NO_FILTERS, attention: true }, 0, new Map(), ids).map((t) => t.id)).toEqual(["b"]);
    expect(applyFilters(tasks, NO_FILTERS, 0, new Map(), ids)).toHaveLength(3);
    expect(applyFilters(tasks, { ...NO_FILTERS, attention: true }, 0, new Map(), new Set())).toEqual([]);
  });
});
