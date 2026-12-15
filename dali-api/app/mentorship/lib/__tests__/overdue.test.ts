import { describe, expect, it } from "vitest";
import { countOverdueNotes } from "../overdue";
import { weekStartForNumber } from "../week";

const termStart = new Date("2026-09-14");
const pair = (menteeUserId: string, projectId = "p1", domainId = "d1") => ({ menteeUserId, projectId, domainId });
const note = (menteeId: string, week: number, vibe: "Good" | "Ok" | "Bad" | null = "Good", projectId = "p1", domainId = "d1") => ({
  menteeId,
  projectId,
  domainId,
  weekOf: weekStartForNumber(termStart, week),
  vibe,
});
const count = (opts: Partial<Parameters<typeof countOverdueNotes>[0]>) =>
  countOverdueNotes({ pairs: [], notes: [], termStart, weeksCount: 10, currentWeek: 1, ...opts });

describe("countOverdueNotes", () => {
  it("counts only weeks before the current one", () => {
    expect(count({ pairs: [pair("e1")], currentWeek: 4 })).toBe(3);
  });

  it("does not count the current week before it ends", () => {
    expect(count({ pairs: [pair("e1")], currentWeek: 1 })).toBe(0);
    expect(count({ pairs: [pair("e1")], notes: [note("e1", 1)], currentWeek: 2 })).toBe(0);
  });

  it("counts a note with no rating as overdue", () => {
    expect(count({ pairs: [pair("e1")], notes: [note("e1", 1, null), note("e1", 2)], currentWeek: 3 })).toBe(1);
  });

  it("counts each mentee separately", () => {
    expect(count({ pairs: [pair("e1"), pair("e2")], notes: [note("e1", 1)], currentWeek: 2 })).toBe(1);
  });

  it("keys notes by project and domain, not just the mentee", () => {
    const pairs = [pair("e1", "p1"), pair("e1", "p2")];
    expect(count({ pairs, notes: [note("e1", 1, "Good", "p1")], currentWeek: 2 })).toBe(1);
  });

  it("stops at the last week of the term", () => {
    expect(count({ pairs: [pair("e1")], weeksCount: 10, currentWeek: 13 })).toBe(10);
  });

  it("is zero with no mentees or before the term starts", () => {
    expect(count({ currentWeek: 5 })).toBe(0);
    expect(count({ pairs: [pair("e1")], currentWeek: 0 })).toBe(0);
  });
});
