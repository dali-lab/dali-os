import { describe, it, expect } from "vitest";
import { isOverdue, jobHealth, lastRunSummary, needsAttention, type JobHealthRow } from "~/jobs/health";

const NOW = new Date("2026-07-15T12:00:00Z");
const ago = (min: number) => new Date(NOW.getTime() - min * 60_000);

function row(overrides: Partial<JobHealthRow> = {}): JobHealthRow {
  return {
    enabled: true,
    intervalMinutes: 5,
    nextRunAt: ago(1),
    lockedUntil: null,
    lastStatus: "Success",
    ...overrides,
  };
}

describe("jobHealth", () => {
  it("is running while the lease is held, whatever the last status", () => {
    expect(jobHealth(row({ lockedUntil: new Date(NOW.getTime() + 60_000), lastStatus: "Error" }), NOW)).toBe("running");
  });

  it("ignores an expired lease", () => {
    expect(jobHealth(row({ lockedUntil: ago(1) }), NOW)).toBe("ok");
  });

  it("is paused when disabled", () => {
    expect(jobHealth(row({ enabled: false, lastStatus: "Error" }), NOW)).toBe("paused");
  });

  it("puts failing ahead of overdue, and overdue ahead of warning", () => {
    expect(jobHealth(row({ lastStatus: "Error", nextRunAt: ago(600) }), NOW)).toBe("failing");
    expect(jobHealth(row({ lastStatus: "Warning", nextRunAt: ago(600) }), NOW)).toBe("overdue");
    expect(jobHealth(row({ lastStatus: "Warning" }), NOW)).toBe("warning");
  });

  it("is never when the job has not run", () => {
    expect(jobHealth(row({ lastStatus: null }), NOW)).toBe("never");
  });
});

describe("isOverdue", () => {
  it("allows at least fifteen minutes past nextRunAt for short intervals", () => {
    expect(isOverdue(row({ intervalMinutes: 1, nextRunAt: ago(14) }), NOW)).toBe(false);
    expect(isOverdue(row({ intervalMinutes: 1, nextRunAt: ago(16) }), NOW)).toBe(true);
  });

  it("allows one full interval for long intervals", () => {
    expect(isOverdue(row({ intervalMinutes: 1440, nextRunAt: ago(1000) }), NOW)).toBe(false);
    expect(isOverdue(row({ intervalMinutes: 1440, nextRunAt: ago(1500) }), NOW)).toBe(true);
  });

  it("is never true for a paused job or one with no schedule", () => {
    expect(isOverdue(row({ enabled: false, nextRunAt: ago(600) }), NOW)).toBe(false);
    expect(isOverdue(row({ nextRunAt: null }), NOW)).toBe(false);
  });
});

describe("needsAttention", () => {
  it("flags failing, warning and overdue only", () => {
    expect(["failing", "warning", "overdue", "ok", "never", "paused", "running"].filter((h) => needsAttention(h as never))).toEqual([
      "failing",
      "warning",
      "overdue",
    ]);
  });
});

describe("lastRunSummary", () => {
  it("joins what the last run did, failed and said", () => {
    expect(lastRunSummary({ lastItems: 3, lastFailed: 1, lastNote: "1 deferred" })).toBe("3 done · 1 failed · 1 deferred");
  });

  it("leaves out a zero failure count and is null before any run", () => {
    expect(lastRunSummary({ lastItems: 0, lastFailed: 0, lastNote: null })).toBe("0 done");
    expect(lastRunSummary({ lastItems: null, lastFailed: null, lastNote: null })).toBeNull();
  });
});
