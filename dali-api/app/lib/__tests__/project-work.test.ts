import { describe, it, expect } from "vitest";
import { groupByDue, projectWorkMeta, taskDeadline } from "~/lib/project-work";

const now = new Date("2026-09-24T12:00:00.000Z");
const base = { status: "Todo" as const, dueAt: null, activityAt: "2026-09-23T12:00:00.000Z" };

describe("projectWorkMeta", () => {
  it("flags a passed deadline as overdue", () => {
    const m = projectWorkMeta({ ...base, dueAt: "2026-09-21T12:00:00.000Z" }, now);
    expect(m.kind).toBe("overdue");
    expect(m.warn).toBe(true);
    expect(m.text).toMatch(/^Overdue · was due /);
  });

  it("prefers overdue over review", () => {
    const m = projectWorkMeta(
      { ...base, status: "InReview", dueAt: "2026-09-21T12:00:00.000Z" },
      now,
    );
    expect(m.kind).toBe("overdue");
  });

  it("flags in-progress work untouched for the stale window", () => {
    const m = projectWorkMeta(
      { ...base, status: "InProgress", activityAt: "2026-09-01T12:00:00.000Z" },
      now,
    );
    expect(m).toMatchObject({ kind: "stale", warn: true, text: "No updates in 23 days" });
  });

  it("flags in-progress work at exactly 10 days, not at 9", () => {
    const at = (days: number) =>
      projectWorkMeta(
        { ...base, status: "InProgress", activityAt: new Date(now.getTime() - days * 86_400_000).toISOString() },
        now,
      ).kind;
    expect(at(9)).toBe("none");
    expect(at(10)).toBe("stale");
  });

  it("takes the stale threshold from the setting", () => {
    const item = { ...base, status: "InProgress" as const, activityAt: "2026-09-19T12:00:00.000Z" };
    expect(projectWorkMeta(item, now).kind).toBe("none");
    expect(projectWorkMeta(item, now, 5).kind).toBe("stale");
  });

  it("does not call a to-do stale", () => {
    const m = projectWorkMeta({ ...base, activityAt: "2026-09-01T12:00:00.000Z" }, now);
    expect(m.kind).toBe("none");
  });

  it("shows review, then an upcoming deadline, then no date", () => {
    expect(projectWorkMeta({ ...base, status: "InReview" }, now).kind).toBe("review");
    const due = projectWorkMeta({ ...base, dueAt: "2026-09-25T12:00:00.000Z" }, now);
    expect(due).toMatchObject({ kind: "due", warn: false });
    expect(due.text).toMatch(/^Due /);
    expect(projectWorkMeta(base, now)).toMatchObject({ kind: "none", text: "No due date" });
  });
});

describe("a due date is a whole day in Eastern time", () => {
  const dueAt = "2026-12-26T00:00:00.000Z";
  const at = (iso: string) => new Date(iso);
  const meta = (iso: string) => projectWorkMeta({ ...base, dueAt, activityAt: iso }, at(iso));
  const group = (iso: string) => groupByDue([dueAt], (d) => d, at(iso)).map((g) => g.label);

  it.each([
    ["9 PM Eastern the evening before", "2026-12-26T02:00:00Z"],
    ["the afternoon of the day", "2026-12-26T19:00:00Z"],
    ["11 PM Eastern on the day", "2026-12-27T04:00:00Z"],
  ])("is still due at %s", (_when, iso) => {
    expect(meta(iso)).toMatchObject({ kind: "due", text: "Due Sat, Dec 26" });
    expect(group(iso)).toEqual(["Next 7 days"]);
  });

  it("is overdue once the day has ended", () => {
    expect(meta("2026-12-27T05:30:00Z")).toMatchObject({ kind: "overdue", text: "Overdue · was due Sat, Dec 26" });
    expect(group("2026-12-27T05:30:00Z")).toEqual(["Overdue"]);
  });

  it("counts seven days from today", () => {
    expect(group("2026-12-20T15:00:00Z")).toEqual(["Next 7 days"]);
    expect(group("2026-12-19T15:00:00Z")).toEqual(["Later"]);
  });

  it("puts the deadline at the end of the day", () => {
    expect(taskDeadline(at(dueAt)).toISOString()).toBe("2026-12-27T04:59:59.000Z");
  });
});
